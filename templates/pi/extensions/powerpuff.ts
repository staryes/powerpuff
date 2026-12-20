/** Pi-native Powerpuff: Motoko -> Misato -> workers, plus user-selected Lily. */
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  ROLES, artifact, assertSnapshot, batchDir, canDispatch, fencedList, guard, hash, koto,
  lilyTask, loadSettings, mayWrite, parseContract, readProject, relativePath, safeId, snapshotPlan, taskDir,
  type Identity, type Phase, type Receipt, type Role, type Settings, type Snapshot,
} from "../lib/policy.ts";
import { runChild, type Decision } from "../lib/child.ts";
import { reviewTree } from "../lib/worktree.ts";

const enumOf = <T extends string>(values: readonly T[]) => Type.Union(values.map(v => Type.Literal(v)));
const RO = ["read", "grep", "find", "ls"];
const FILES = [...RO, "write", "edit"];
const WARMUP: Record<Role, string> = {
  motoko: "powerpuff/templates/pi/motoko/warm-up.md",
  misato: "powerpuff/templates/pi/misato/warm-up.md",
  blossom: "powerpuff/templates/base/blossom/warm-up.md",
  bubbles: "powerpuff/templates/base/bubbles/warm-up.md",
  buttercup: "powerpuff/templates/base/buttercup/warm-up.md",
  lily: "powerpuff/templates/lily/warm-up.md",
  holo: "powerpuff/personas/holo.md",
};
function warmup(id: Identity) {
  return id.daily ? `powerpuff/templates/pi/daily/${id.role === "buttercup" ? "review" : "implement"}.md` : WARMUP[id.role];
}
function toolsFor(id: Identity): string[] {
  if (id.daily && id.role === "buttercup") return [...RO, "bash", "powerpuff_finish"];
  if (id.role === "motoko" && id.depth > 0) return [...RO, "powerpuff_decide"];
  if (id.role === "motoko") return [...FILES, "powerpuff_dispatch", "powerpuff_inspect_plan", "powerpuff_decide"];
  if (id.role === "misato") return [...FILES, "powerpuff_dispatch", ...(id.depth === 0 ? ["powerpuff_submit_plan"] : ["powerpuff_finish"])];
  if (id.role === "lily") return [...FILES, ...(id.phase === "execute" ? ["bash"] : []), "powerpuff_finish"];
  return [...FILES, ...(["bubbles", "buttercup"].includes(id.role) ? ["bash"] : []), "powerpuff_finish"];
}
function output(text: string, details: Record<string, unknown> = {}) {
  return { content: [{ type: "text" as const, text: text.slice(0, 24000) }], details };
}
function writeRecord(root: string, rel: string, text: string) {
  relativePath(root, rel);
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o600 });
}
function validateChild(value: any, root: string): Identity {
  if (!value || value.root !== root || !ROLES.includes(value.role) || ![1, 2].includes(value.depth) || !["plan", "execute", "review", "advice"].includes(value.phase) || value.role === "lily") throw new Error("Invalid child identity");
  safeId(value.batch);
  if (value.taskId) safeId(value.taskId);
  if (["blossom", "bubbles", "buttercup"].includes(value.role) && !value.taskId) throw new Error("Worker task id required");
  if (value.daily && (value.role !== "buttercup" || value.depth !== 1 || !value.batch || !value.taskId || !value.lily)) throw new Error("Invalid Daily verifier identity");
  if (value.phase === "execute" && !value.snapshot && !value.daily) throw new Error("Execution requires a reviewed snapshot");
  return value;
}

export default function powerpuffExtension(pi: ExtensionAPI) {
  const child = process.env.PPG_CHILD === "1";
  let identity: Identity | undefined;
  let fatal = "";
  if (child) {
    try { identity = validateChild(JSON.parse(process.env.PPG_CONTEXT || "null"), fs.realpathSync(process.cwd())); }
    catch (error: any) { fatal = error.message; }
  }
  let settings: Settings;
  let previousTools: string[] | undefined;
  let lock: { root: string; token: string } | undefined;
  let busy = false, finished = false, calls = 0, spent = 0;
  let dailyBase: string | undefined;
  let dailyBrief: string | undefined;
  let dailyReady = false;
  const dailyChecks = new Set<string>();
  let headless = false; // --ppg-misato: no user is present for this entry.
  let pending: Snapshot | undefined;
  let goldfish: Decision | undefined;
  let approved: Snapshot | undefined = identity?.snapshot;
  const completed = new Set<string>();
  const implementation = new Set<string>();
  const cycles = new Map<string, number>();
  const controllers = new Set<AbortController>();

  function active(): Identity {
    if (fatal) throw new Error(fatal);
    if (!identity) throw new Error("User must activate /ppg-run, /ppg-misato or /ppg-lily first");
    if (finished) throw new Error("Role finished; start a new user-selected task");
    return identity;
  }
  function idle() { if (busy) throw new Error("One dispatch at a time; wait for the active child"); }
  // Nobody reads a headless root's closing prose, so it reports through a receipt like a delegated Misato.
  function rootTools(id: Identity) { return [...toolsFor(id), ...(headless && id.depth === 0 && id.role === "misato" ? ["powerpuff_finish"] : [])]; }
  function activateTools() { if (identity) pi.setActiveTools(rootTools(identity)); }
  // --ppg-status: a supervisor without a UI (e.g. an editor's agent list) reads this file instead of the transcript.
  function status(state: "working" | "blocked" | "done", note: string, root = identity?.root) {
    const file = child ? undefined : pi.getFlag("ppg-status");
    if (!file || !root) return;
    try {
      const target = path.resolve(root, String(file));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `${state}\n${note.replace(/\s+/g, " ").trim()}\n`);
    } catch { /* A status mirror must never break the run. */ }
  }
  function releaseLock() {
    if (!lock) return;
    const dir = path.join(lock.root, ".pi/powerpuff-owner.lock");
    try {
      if (JSON.parse(fs.readFileSync(path.join(dir, "owner.json"), "utf8")).token === lock.token) {
        fs.unlinkSync(path.join(dir, "owner.json")); fs.rmdirSync(dir);
      }
    } catch { /* Never remove another owner's lock. */ }
    lock = undefined;
  }
  function acquireLock(root: string) {
    if (lock?.root === root) return;
    const dir = path.join(root, ".pi/powerpuff-owner.lock");
    relativePath(root, ".pi/powerpuff-owner.lock");
    fs.mkdirSync(dir); // EEXIST is fail-closed, including stale locks.
    lock = { root, token: randomUUID() };
    fs.writeFileSync(path.join(dir, "owner.json"), JSON.stringify({ pid: process.pid, token: lock.token }), { mode: 0o600 });
  }
  function resetRun() {
    pending = undefined; approved = undefined; calls = 0; spent = 0; finished = false;
    completed.clear(); implementation.clear(); cycles.clear(); dailyBase = undefined; dailyBrief = undefined; dailyReady = false; dailyChecks.clear();
  }
  function validateProfile(ctx: any, role: Role) {
    const reference = settings.roles[role].model;
    const slash = reference.indexOf("/");
    const model = ctx.modelRegistry.find(reference.slice(0, slash), reference.slice(slash + 1));
    if (!model) throw new Error(`Configured model not found: ${reference}; check pi --list-models`);
    if (!ctx.modelRegistry.hasConfiguredAuth(model)) throw new Error(`No configured authentication: ${reference}`);
    return model;
  }
  function dailyStatusFile() { return pi.getFlag("ppg-status") === ".agent/status" ? ".agent/status" : undefined; }
  async function start(role: "motoko" | "misato" | "lily", args: string, ctx: any, restore = false, unattended = false, daily = false) {
    if (child) throw new Error("Children cannot activate entry roles");
    if (!ctx.isIdle()) throw new Error("Stop the current turn before changing owner");
    idle();
    if (identity && !restore) throw new Error("Use /ppg-stop before changing owner or starting another batch");
    const root = fs.realpathSync(ctx.cwd);
    settings = loadSettings(root);
    const model = validateProfile(ctx, role);
    if (!restore && !args.trim()) throw new Error(`Usage: /${role === "motoko" ? "ppg-run" : `ppg-${role}`} <task>`);
    const batch = role === "lily" && !daily ? undefined : restore ? safeId(args) : `run-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
    acquireLock(root);
    resetRun();
    try {
      if (daily) {
        validateProfile(ctx, "buttercup");
        const tree = reviewTree(root, batchDir(batch!), dailyStatusFile());
        if (tree.changed.length) throw new Error("Daily requires a clean Git worktree; use a fresh worktree");
        dailyBase = tree.base;
      }
      identity = { root, role, phase: "plan", depth: 0, batch, ...(daily ? { daily } : {}) };
    } catch (error) {
      releaseLock();
      throw error;
    }
    headless = unattended;
    previousTools ??= pi.getActiveTools();
    activateTools();
    if (!await pi.setModel(model)) {
      if (daily) { releaseLock(); identity = undefined; if (previousTools) pi.setActiveTools(previousTools); previousTools = undefined; }
      throw new Error(`Could not activate ${settings.roles[role].model}`);
    }
    pi.setThinkingLevel(settings.roles[role].thinking);
    if (!restore) {
      pi.appendEntry("powerpuff-owner", daily ? { daily: true, batch } : { role, batch });
      if (batch) {
        writeRecord(root, `${batchDir(batch)}/brief.md`, `# User brief\n\n${args.trim()}\n\n${headless ? "Headless run: nobody can answer questions. A missing decision is a requirement finding, not a guess." : "Clarify decisions and boundaries before planning."}\n`);
      } else {
        writeRecord(root, "kotodute/lily/state.md", "# Lily State\n\n## Status\nPLANNING\n");
      }
    }
    if (daily && !restore) {
      dailyBrief = hash(readProject(root, `${batchDir(batch!)}/brief.md`));
      pi.sendUserMessage(`Powerpuff Daily: plan this small change: ${args.trim()}
Write ${lilyTask(identity)} using the required headings, then finish planning. The user must approve it with /ppg-daily-execute.`);
      ctx.ui.notify(`Daily planning: ${batchDir(batch!)}`, "info");
      status("working", "Daily planning");
      return;
    }
    const kickoff = `Powerpuff ${role} entry selected by the user. Task: ${args.trim()}\n${batch ? `Batch: ${batchDir(batch)}` : "Lightweight contract: kotodute/lily/task.md"}\nRead your role instructions and follow the runtime gates. No product edits during planning.${headless ? "\nThis run is headless: no user is present and nobody can answer a question. If a decision only the user can make is missing, do not guess; end with powerpuff_finish(status=\"blocked\") and a requirement finding. Otherwise submit the plan with powerpuff_submit_plan, execute, and end with powerpuff_finish(status=\"completed\") once every task is approved." : ""}`;
    // The headless prompt becomes this message itself; print mode would exit before a queued one runs.
    if (!restore && !headless) pi.sendUserMessage(kickoff);
    ctx.ui.notify(`${role}: ${settings.roles[role].model}; ${restore ? "restored in planning mode; approvals expired" : batch || "Lily planning"}`, "info");
    status("working", `${role} planning`);
    return kickoff;
  }

  pi.on("session_start", async (_event, ctx) => {
    if (child) {
      if (!fatal && identity) {
        try { settings = loadSettings(identity.root); activateTools(); }
        catch (error: any) { fatal = error.message; }
      }
      return;
    }
    const entries = ctx.sessionManager.getBranch();
    const saved: any = [...entries].reverse().find((e: any) => e.type === "custom" && e.customType === "powerpuff-owner");
    if (saved?.data?.daily) {
      fatal = "Daily authorization expired on reload; /ppg-stop, then start a new run in a clean worktree";
      ctx.ui.notify(fatal, "error");
    } else if (saved?.data?.role) {
      try { await start(saved.data.role, saved.data.batch || "", ctx, true); }
      catch (error: any) { fatal = `Cannot restore Powerpuff safely: ${error.message}`; ctx.ui.notify(fatal, "error"); }
    }
  });
  pi.on("session_shutdown", () => {
    for (const controller of controllers) controller.abort();
    releaseLock(); // Child cleanup also propagates when Pi receives SIGTERM.
  });
  pi.on("before_agent_start", (event) => {
    if (!identity) return;
    return { systemPrompt: `${event.systemPrompt}\n\n${readProject(identity.root, warmup(identity))}\n\nRuntime authority: ${JSON.stringify({ role: identity.role, phase: identity.phase, depth: identity.depth, batch: identity.batch, taskId: identity.taskId })}. Tool receipts, not handoff prose, grant runtime transitions.` };
  });
  pi.on("tool_result", (event) => {
    if (identity?.daily && identity.role === "buttercup" && event.toolName === "bash" && event.isError === false) {
      const command = event.input?.command;
      if (identity.lily?.contract.reviewerCommands.includes(command)) dailyChecks.add(command);
    }
  });
  pi.on("tool_call", (event) => {
    if (fatal) return { block: true, reason: fatal };
    if (!identity) return;
    try {
      active();
      if (busy) return { block: true, reason: "Parent is waiting for a child; no concurrent writes or dispatches" };
      if (event.toolName.startsWith("powerpuff_")) {
        if (!rootTools(identity).includes(event.toolName)) return { block: true, reason: "Tool not available to this role" };
        return; // Custom tools re-check identity at execution, not only preflight.
      }
      const reason = guard(identity, event.toolName, event.input);
      if (reason) return { block: true, reason };
    } catch (error: any) { return { block: true, reason: error.message }; }
  });

  async function launch(id: Identity, task: string, ctx: any, signal?: AbortSignal, onUpdate?: (result: any) => void) {
    idle();
    if (calls >= settings.limits.maxChildCalls || spent >= settings.limits.maxCostUsd) throw new Error("Dispatch budget exhausted; ask the user before a new run");
    validateProfile(ctx, id.role);
    if (id.snapshot) assertSnapshot(id.root, id.snapshot);
    if (JSON.stringify(id).length > 48000) throw new Error("Batch snapshot too large; split the batch");
    calls++; busy = true;
    status("working", `${id.role} ${id.phase}${id.taskId ? ` ${id.taskId}` : ""}${approved ? ` (${completed.size}/${approved.plan.tasks.length} tasks approved)` : ""}`);
    const controller = new AbortController(); controllers.add(controller);
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    try {
      const result = await runChild(id, settings, task, toolsFor(id), warmup(id), controller.signal, text => onUpdate?.(output(text)));
      spent += result.cost;
      if (id.snapshot) assertSnapshot(id.root, id.snapshot);
      return result;
    } finally {
      signal?.removeEventListener("abort", abort); controllers.delete(controller); busy = false;
    }
  }

  // Goldfish: a fresh Motoko context that sees the persisted snapshot, never the conversation.
  async function goldfishReview(id: Identity, snapshot: Snapshot, ctx: any, signal?: AbortSignal, onUpdate?: (result: any) => void) {
    const reviewer: Identity = { root: id.root, role: "motoko", phase: "review", depth: 1, batch: snapshot.batch, snapshot };
    const result = await launch(reviewer, `Review plan and every scope in ${batchDir(snapshot.batch)}. Digest: ${snapshot.digest}. Evaluate dependencies, boundaries, risk, lane and testability, and list every unstated assumption a worker would have to guess. Call powerpuff_decide with that digest. Do not implement.`, ctx, signal, onUpdate);
    if (!result.decision || result.decision.digest !== snapshot.digest) throw new Error("No matching Motoko review receipt");
    assertSnapshot(id.root, snapshot);
    return { decision: result.decision, cost: result.cost };
  }

  pi.registerTool({
    name: "powerpuff_dispatch", label: "Powerpuff Dispatch",
    description: "Dispatch only along Motoko -> Misato -> workers. Planning and execution are separate; execution requires reviewed immutable contracts. Sequential only. Output capped at 24K characters.",
    parameters: Type.Object({ role: enumOf(["misato", "blossom", "bubbles", "buttercup", "holo"]), phase: enumOf(["plan", "execute", "advice"]), taskId: Type.Optional(Type.String()), task: Type.String({ minLength: 1 }) }),
    async execute(_call, params, signal, onUpdate, ctx) {
      const parent = active(); idle();
      const role = params.role as Role, phase = params.phase as Phase;
      if (!canDispatch(parent, role, phase)) throw new Error(`Forbidden dispatch: ${parent.role}/${parent.phase} -> ${role}/${phase}`);
      if (!parent.batch) throw new Error("Batch required");
      if (parent.role === "motoko" && params.taskId) throw new Error("Motoko delegates batches, not worker tasks");
      if (role === "misato" && phase === "plan") { approved = undefined; pending = undefined; }
      let taskId: string | undefined;
      if (["blossom", "bubbles", "buttercup"].includes(role)) {
        taskId = safeId(params.taskId || "");
        const plan = phase === "execute" ? approved?.plan : JSON.parse(readProject(parent.root, `${batchDir(parent.batch)}/plan.json`));
        if (!plan?.tasks?.some((t: any) => t.id === taskId)) throw new Error("Task must exist in the active plan");
      }
      if (phase === "execute") {
        if (!approved || approved.batch !== parent.batch) throw new Error("Motoko must review the current plan before execution");
        assertSnapshot(parent.root, approved);
        if (taskId) {
          const task = approved.plan.tasks.find(t => t.id === taskId)!;
          if (completed.has(taskId)) throw new Error("Task already approved; a new change requires re-planning");
          if (task.dependsOn.some(dep => !completed.has(dep))) throw new Error("Dependencies must pass Buttercup review first");
          if (role === "bubbles" && (cycles.get(taskId) || 0) >= settings.limits.maxReviewCycles) throw new Error("Implementation-review cycle limit reached; escalate");
          if (role === "buttercup" && !implementation.has(taskId)) throw new Error("Bubbles must finish implementation before Buttercup review");
          if (role === "bubbles") { implementation.delete(taskId); cycles.set(taskId, (cycles.get(taskId) || 0) + 1); }
        }
      }
      const id: Identity = { root: parent.root, role, phase, batch: parent.batch, taskId, depth: parent.depth + 1, ...(phase === "execute" ? { snapshot: approved } : {}) };
      const result = await launch(id, params.task, ctx, signal, onUpdate);
      const receipt = result.receipt!;
      if (!receipt) throw new Error("Missing completion receipt");
      if (taskId && role === "bubbles" && receipt.status === "completed") implementation.add(taskId);
      if (taskId && role === "buttercup") {
        if (receipt.status === "approved") completed.add(taskId);
        else implementation.delete(taskId);
        if (receipt.findings.some(f => f.type !== "implementation") || receipt.status === "blocked") {
          approved = undefined;
          if (parent.depth === 0) { parent.phase = "plan"; parent.snapshot = undefined; }
        }
      }
      if (role === "misato" && phase === "execute") approved = undefined; // One execution delegation per review.
      return output(`${role}: ${receipt.status}\n${receipt.summary}\nEvidence: ${receipt.evidence.join("\n")}\nNext: ${receipt.next}`, { receipt, cost: result.cost, artifact: artifact(id) });
    },
  });

  pi.registerTool({
    name: "powerpuff_inspect_plan", label: "Inspect Plan",
    description: "Motoko: capture the assembled plan and Blossom contracts before reviewing. Runs an isolated goldfish reviewer that has not seen the conversation, then returns exact files, digest and its findings. Read every listed contract before deciding.",
    parameters: Type.Object({}),
    async execute(_call, _params, signal, onUpdate, ctx) {
      const id = active(); idle();
      if (id.role !== "motoko" || id.depth !== 0 || !id.batch) throw new Error("Commander only");
      approved = undefined; pending = undefined;
      const snapshot = snapshotPlan(id.root, id.batch);
      const result = await goldfishReview(id, snapshot, ctx, signal, onUpdate);
      pending = snapshot; goldfish = result.decision; // Advisory evidence; the commander still decides.
      return output(JSON.stringify({ plan: pending.plan, files: Object.keys(pending.hashes), digest: pending.digest, goldfish }, null, 2), { digest: pending.digest, goldfish, cost: result.cost });
    },
  });
  pi.registerTool({
    name: "powerpuff_decide", label: "Motoko Plan Review",
    description: "Motoko only: approve or revise the exact inspected snapshot. This is technical plan review, never human-only authorization or test approval.",
    parameters: Type.Object({ verdict: enumOf(["approve", "revise"]), digest: Type.String(), rationale: Type.String({ minLength: 1 }) }),
    async execute(_call, params) {
      const id = active(); idle();
      if (id.role !== "motoko") throw new Error("Only Motoko may review a plan");
      const review = id.depth === 0 ? pending : id.snapshot;
      if (!review || params.digest !== review.digest) throw new Error("Inspect the exact plan snapshot first");
      assertSnapshot(id.root, review);
      const decision: Decision = { verdict: params.verdict, rationale: params.rationale, digest: review.digest };
      if (id.depth === 0) { approved = params.verdict === "approve" ? review : undefined; pending = undefined; }
      else finished = true;
      writeRecord(id.root, `${batchDir(review.batch)}/review.json`, JSON.stringify({ ...decision, reviewer: "motoko", model: settings.roles.motoko.model, ...(id.depth === 0 ? { goldfish } : {}) }, null, 2) + "\n");
      return { ...output(`Plan ${params.verdict}: ${params.rationale}`, { decision }), ...(id.depth > 0 ? { terminate: true } : {}) };
    },
  });
  pi.registerTool({
    name: "powerpuff_submit_plan", label: "Submit Plan to Motoko",
    description: "Direct Misato entry: send the assembled plan and contracts to an isolated GPT Motoko reviewer before executing. Misato cannot self-approve.",
    parameters: Type.Object({}),
    async execute(_call, _params, signal, onUpdate, ctx) {
      const id = active(); idle();
      if (id.role !== "misato" || id.depth !== 0 || !id.batch) throw new Error("Direct Misato entry only");
      approved = undefined;
      const snapshot = snapshotPlan(id.root, id.batch);
      const result = await goldfishReview(id, snapshot, ctx, signal, onUpdate);
      if (result.decision.verdict === "approve") { approved = snapshot; id.phase = "execute"; id.snapshot = snapshot; }
      else { id.phase = "plan"; id.snapshot = undefined; }
      activateTools();
      return output(JSON.stringify(result.decision), { decision: result.decision, cost: result.cost });
    },
  });
  pi.registerTool({
    name: "powerpuff_finish", label: "Finish Role",
    description: "End this role with a structured status and cited evidence. Generates the internal Koto handoff; does not grant new permissions. Lily's completed means self-checked, not independent review.",
    parameters: Type.Object({ status: enumOf(["ready", "completed", "approved", "changes-requested", "blocked"]), summary: Type.String({ minLength: 1 }), evidence: Type.Array(Type.String()), findings: Type.Array(Type.Object({ type: enumOf(["implementation", "contract", "requirement", "architecture-security", "human-only"]), description: Type.String({ minLength: 1 }) })), next: Type.String({ minLength: 1 }) }),
    async execute(_call, params, signal, onUpdate, ctx) {
      const id = active(); idle();
      let receipt = params as Receipt;
      const valid = id.role === "buttercup" ? ["approved", "changes-requested", "blocked"] : id.phase === "plan" ? ["ready", "blocked"] : ["completed", "blocked"];
      if (!valid.includes(receipt.status)) throw new Error(`Invalid completion status for ${id.role}/${id.phase}`);
      if (id.role === "misato" && id.depth === 0 && receipt.status === "ready") throw new Error("Direct entry: send the plan to review with powerpuff_submit_plan");
      if (receipt.status !== "blocked" && !receipt.evidence.length) throw new Error("Completion requires evidence");
      if (receipt.status === "approved" && receipt.findings.length) throw new Error("Unresolved findings cannot be approved");
      if (receipt.status === "changes-requested" && !receipt.findings.length) throw new Error("Changes requested requires typed findings");
      if (id.role === "misato" && id.phase === "execute" && receipt.status === "completed" && id.snapshot?.plan.tasks.some(t => !completed.has(t.id))) throw new Error("All tasks must pass independent review before batch completion");
      if (id.snapshot && id.phase === "execute") assertSnapshot(id.root, id.snapshot);
      if (id.daily) {
        if (id.role === "buttercup" && receipt.status === "approved") {
          const checks = id.lily!.contract.reviewerCommands;
          if (!checks.length || checks.some(command => !dailyChecks.has(command))) throw new Error("Daily verifier must successfully run every approved acceptance command");
          receipt = { ...receipt, evidence: [...receipt.evidence, ...checks.map(c => `Verified command: ${c}`)] };
        }
        if (id.lily && hash(readProject(id.root, lilyTask(id))) !== id.lily.hash) throw new Error("Approved Daily task changed");
        if (id.role === "lily" && receipt.status === "completed") {
          writeRecord(id.root, artifact(id), koto(receipt, id, settings.roles[id.role].model));
          const dir = batchDir(id.batch!);
          const inspect = () => reviewTree(id.root, dir, dailyStatusFile(), p => mayWrite(id, p));
          try {
            const brief = () => hash(readProject(id.root, `${dir}/brief.md`));
            if (brief() !== dailyBrief) throw new Error("Original Daily request changed");
            const before = inspect();
            if (before.base !== dailyBase || !before.changed.length) throw new Error("No scoped changes or the Git base moved");
            const reviewer: Identity = { ...id, role: "buttercup", taskId: "daily", depth: 1 };
            const result = await launch(reviewer, `Independently review ${lilyTask(id)} and ${dir}/brief.md. Git base: ${before.base}. Changed files: ${JSON.stringify(before.changed)}. Run the exact acceptance checks confirmed in the task.`, ctx, signal, onUpdate);
            if (brief() !== dailyBrief || hash(readProject(id.root, lilyTask(id))) !== id.lily!.hash || inspect().digest !== before.digest) throw new Error("Task or product diff changed during independent review");
            const verdict = result.receipt;
            if (verdict?.status !== "approved" || verdict.findings.length || !verdict.evidence.length) throw new Error(`Independent verification did not approve: ${verdict?.summary || "missing receipt"}`);
            writeRecord(id.root, `${dir}/daily-review.json`, JSON.stringify({ ...before, scope: id.lily!.hash, brief: dailyBrief, reviewer: settings.roles.buttercup, receipt: verdict }, null, 2) + "\n");
            finished = true;
            status("done", "Independent verification passed; ready for human review");
            return { ...output("Independent verification passed. Ready for human review; nothing committed.", { receipt: verdict }), terminate: true };
          } catch (error: any) {
            finished = true;
            status("blocked", error.message);
            writeRecord(id.root, `${dir}/daily-blocked.json`, JSON.stringify({ reason: error.message }) + "\n");
            return { ...output(`Daily blocked: ${error.message}`), terminate: true };
          }
        }
        writeRecord(id.root, artifact(id), koto(receipt, id, settings.roles[id.role].model));
        finished = true;
        if (id.depth === 0) dailyReady = receipt.status === "ready";
        if (id.depth === 0) status(receipt.status === "ready" ? "working" : "blocked", receipt.status === "ready" ? "Awaiting scope confirmation" : receipt.summary);
        return { ...output(`Daily: ${receipt.status}`, { receipt }), terminate: true };
      }
      writeRecord(id.root, artifact(id), koto(receipt, id, settings.roles[id.role].model));
      if (id.role === "lily") writeRecord(id.root, "kotodute/lily/state.md", `# Lily State\n\n## Status\n${receipt.status === "blocked" ? "ESCALATION_REQUIRED" : receipt.status === "ready" ? "AWAITING_USER_EXECUTION" : "COMPLETED"}\n`);
      finished = true;
      if (id.depth === 0) status(receipt.status === "blocked" ? "blocked" : "done", `${receipt.summary} Next: ${receipt.next}`);
      return { ...output(`${id.role}: ${receipt.status}`, { receipt }), terminate: true };
    },
  });

  if (child) return; // Never register user entry/approval commands in workers.
  pi.registerFlag("ppg-misato", { description: "Headless direct Misato entry for pi -p: the prompt is the task", type: "boolean", default: false });
  pi.registerFlag("ppg-status", { description: "Mirror the run state to this file: line 1 working|blocked|done, line 2 current step or blocker", type: "string" });
  // A /ppg-misato prompt cannot do this: print mode exits when the command handler returns, before the turn it queued.
  pi.on("input", async (event, ctx) => {
    if (identity || event.source === "extension" || !pi.getFlag("ppg-misato")) return;
    try { return { action: "transform", text: await start("misato", event.text, ctx, false, true) }; }
    catch (error: any) {
      // Fail closed: passing the prompt on would run it as an ordinary Pi turn, outside every role guard.
      fatal = `Headless Powerpuff entry failed: ${error.message}`;
      status("blocked", fatal, ctx.cwd);
      console.error(fatal);
      return { action: "handled" };
    }
  });
  const command = (name: string, description: string, handler: (args: string, ctx: any) => Promise<unknown>) => pi.registerCommand(name, {
    description,
    handler: async (args, ctx) => { try { await handler(args, ctx); } catch (error: any) { ctx.ui.notify(error.message, "error"); } },
  });
  command("ppg-run", "Start with Motoko commander (GPT); delegate planning and execution to Misato", (args, ctx) => start("motoko", args, ctx));
  command("ppg-misato", "Direct Misato entry; Motoko still reviews the assembled plan", (args, ctx) => start("misato", args, ctx));
  command("ppg-lily", "User-selected lightweight planning; no delegation", (args, ctx) => start("lily", args, ctx));
  command("ppg-daily", "Start one bounded change with an independent verifier", (args, ctx) => start("lily", args, ctx, false, false, true));
  command("ppg-daily-execute", "Approve the exact Daily scope and tests", async (_args, ctx) => {
    if (!ctx.isIdle() || !ctx.hasUI) throw new Error("Daily execution requires idle interactive approval");
    idle();
    if (!identity?.daily || identity.phase !== "plan" || !dailyReady) throw new Error("Wait for /ppg-daily to finish planning");
    const id = identity;
    const location = lilyTask(id);
    const text = readProject(id.root, location);
    const contract = parseContract(text, true);
    contract.reviewerCommands = fencedList(text, "Reviewer Commands");
    if (!contract.reviewerCommands.length || contract.reviewerCommands.some(c => !contract.commands.includes(c) || /^git\s/.test(c))) throw new Error("Reviewer Commands must list actual acceptance checks from Allowed Commands");
    if (!await ctx.ui.confirm("Approve the exact Daily scope?", text)) return;
    const tree = reviewTree(id.root, batchDir(id.batch!), dailyStatusFile());
    if (tree.base !== dailyBase || tree.changed.length || identity !== id || hash(readProject(id.root, `${batchDir(id.batch!)}/brief.md`)) !== dailyBrief || hash(readProject(id.root, location)) !== hash(text)) throw new Error("Task or worktree changed before approval");
    id.phase = "execute"; id.lily = { contract, hash: hash(text) }; finished = false;
    activateTools();
    status("working", "Daily implementation");
    pi.sendUserMessage("The user approved your exact Daily task. Implement and self-test within its scope. Your finish receipt will trigger a fresh independent review.");
  });
  command("lily-execute", "User approves Lily's exact task boundary; no Motoko review needed", async (_args, ctx) => {
    if (!ctx.isIdle()) throw new Error("Wait for Lily to stop planning");
    idle();
    if (!identity || identity.daily || identity.role !== "lily" || identity.phase !== "plan") throw new Error("Start /ppg-lily first");
    if (!ctx.hasUI) throw new Error("Lily execution requires interactive user confirmation");
    const text = readProject(identity.root, "kotodute/lily/task.md");
    const contract = parseContract(text, true);
    const accepted = await ctx.ui.confirm("Approve Lily's bounded task?", `${text}\n\nNo delegation, secrets, dependency changes or scope expansion. Approval expires on task change, /reload or owner switch.`);
    if (!accepted) return;
    if (hash(readProject(identity.root, "kotodute/lily/task.md")) !== hash(text)) throw new Error("Task changed during approval; review again");
    identity.phase = "execute"; identity.lily = { contract, hash: hash(text) }; finished = false;
    activateTools();
    writeRecord(identity.root, "kotodute/lily/state.md", "# Lily State\n\n## Status\nEXECUTING\n");
    pi.sendUserMessage("The user approved the displayed Lily task. Execute only inside the immutable boundary, self-check, update shared records, then powerpuff_finish. Stop and report if the task exceeds lightweight risk.");
  });
  command("ppg-stop", "End the active owner, revoke approvals and restore normal Pi tools", async (_args, ctx) => {
    if (!ctx.isIdle() || busy) throw new Error("Press Escape and wait for the child tree to stop first");
    releaseLock(); identity = undefined; fatal = ""; resetRun();
    pi.appendEntry("powerpuff-owner", { role: null });
    if (previousTools) pi.setActiveTools(previousTools);
    previousTools = undefined;
    ctx.ui.notify("Powerpuff stopped; approvals revoked. Normal Pi tools restored.", "info");
  });
  for (const name of ["motoko-takeover", "motoko-execute"]) command(name, "Legacy solo rescue reserved; not enabled in Pi v2", async () => {
    throw new Error("Solo rescue is reserved, not enabled. Preserve Lily evidence, /ppg-stop, then /ppg-run to escalate through the reviewed pipeline.");
  });
}
