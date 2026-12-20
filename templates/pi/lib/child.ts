import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { Identity, Receipt, Settings } from "./policy.ts";

export interface Decision { verdict: "approve" | "revise"; rationale: string; digest: string }
export interface ChildResult { receipt?: Receipt; decision?: Decision; cost: number; turns: number; text: string }
export function invocation(args: string[]): { command: string; args: string[] } {
  const script = process.argv[1];
  if (script && !script.startsWith("/$bunfs/root/") && fs.existsSync(script)) return { command: process.execPath, args: [script, ...args] };
  if (!/^(node|bun)(\.exe)?$/.test(path.basename(process.execPath))) return { command: process.execPath, args };
  return { command: "pi", args };
}
export function stopProcessGroup(pid: number | undefined, signal: NodeJS.Signals, group = true): void {
  if (!pid) return;
  try { process.kill(process.platform === "win32" || !group ? pid : -pid, signal); } catch (error: any) {
    if (error.code !== "ESRCH") throw error;
  }
}
export async function runChild(
  id: Identity, settings: Settings, task: string, tools: string[], warmup: string,
  signal?: AbortSignal, update?: (text: string) => void,
): Promise<ChildResult> {
  if (signal?.aborted) throw new Error("Dispatch aborted before spawn");
  const profile = settings.roles[id.role];
  const args = ["--mode", "json", "-p", "--no-session", "--approve", "--no-extensions", "-e",
    path.join(id.root, "powerpuff/templates/pi/extensions/powerpuff.ts"),
    "--no-skills", "--no-prompt-templates", "--tools", tools.join(","),
    "--model", profile.model, "--thinking", profile.thinking,
    "--append-system-prompt", path.join(id.root, warmup), "--",
    `Powerpuff identity: ${JSON.stringify({ role: id.role, phase: id.phase, batch: id.batch, taskId: id.taskId })}\nTask: ${task}\n${id.daily ? "Read the approved Daily task and original brief, then finish with powerpuff_finish." : "Read the active batch plan/scopes and obey your role. Finish with powerpuff_finish (Motoko reviewer: powerpuff_decide)."}`,
  ];
  const call = invocation(args);
  // All workers below a delegated Misato share her process group, so a root
  // cancellation kills the whole tree even if a descendant ignores SIGTERM.
  const groupLeader = id.depth === 1;
  return new Promise((resolve, reject) => {
    const child = spawn(call.command, call.args, {
      cwd: id.root, shell: false, detached: groupLeader && process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PPG_CHILD: "1", PPG_CONTEXT: JSON.stringify(id) },
    });
    const result: ChildResult = { cost: 0, turns: 0, text: "" };
    let buffer = "", stderr = "", failure = "", closed = false;
    const decoder = new StringDecoder("utf8");
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const stop = (reason: string) => {
      if (closed || failure) return;
      failure = reason;
      stopProcessGroup(child.pid, "SIGTERM", groupLeader);
      // `child.killed` means signal sent, NOT process exited. Always escalate
      // while waiting for close, including a child ignoring SIGTERM.
      killTimer = setTimeout(() => stopProcessGroup(child.pid, "SIGKILL", groupLeader), 1500);
    };
    const abort = () => stop("Dispatch aborted");
    const timer = setTimeout(() => stop("Child timeout exceeded"), settings.limits.timeoutSeconds * 1000);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const consume = (line: string) => {
      let event: any;
      try { event = JSON.parse(line); } catch { return; }
      if (event.type === "message_end" && event.message?.role === "assistant") {
        const message = event.message;
        result.turns++;
        result.cost += message.usage?.cost?.total || 0;
        if (["error", "aborted"].includes(message.stopReason)) stop(message.errorMessage || `Model ${message.stopReason}`);
        result.text = (typeof message.content === "string" ? message.content : (message.content || []).filter((p: any) => p.type === "text").map((p: any) => p.text).join("\n")).slice(-16000);
        update?.(`${id.role}: ${result.text}`);
      }
      if (event.type === "tool_execution_end" && !event.isError) {
        if (event.toolName === "powerpuff_finish") result.receipt = event.result?.details?.receipt;
        if (event.toolName === "powerpuff_decide") result.decision = event.result?.details?.decision;
        if (event.toolName === "powerpuff_dispatch") result.cost += event.result?.details?.cost || 0;
      }
      if (result.turns >= settings.limits.maxTurns && !result.receipt && !result.decision) stop("Child turn limit exceeded");
      if (result.cost > settings.limits.maxCostUsd) stop("Child cost budget exceeded (reported usage)");
    };
    child.stdout.on("data", chunk => {
      buffer += decoder.write(chunk);
      if (buffer.length > 4 * 1024 * 1024) { stop("Child JSON frame too large"); buffer = ""; return; }
      const lines = buffer.split("\n"); buffer = lines.pop() || "";
      for (const line of lines) consume(line);
    });
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-16000); });
    const cleanup = () => {
      closed = true; clearTimeout(timer); if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener("abort", abort);
    };
    child.on("error", error => { cleanup(); reject(error); });
    child.on("close", code => {
      buffer += decoder.end(); if (buffer.trim()) consume(buffer);
      // Clean descendants even when the Pi leader exited first.
      stopProcessGroup(child.pid, "SIGKILL", groupLeader);
      cleanup();
      if (failure || code !== 0) reject(new Error(failure || stderr || `Child exit ${code}`));
      else if (!result.receipt && !result.decision) reject(new Error("Child exited without a structured completion/review receipt"));
      else resolve(result);
    });
  });
}
