import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

// Identity for review, not a security sandbox. No Git attributes, external
// diff drivers, index updates, or staging are needed to hash worktree bytes.
export function reviewTree(root: string, recordDir: string, statusFile?: string, allow?: (file: string) => boolean) {
  const git = (...args: string[]) => execFileSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", root, ...args], { maxBuffer: 8 * 1024 * 1024, timeout: 10000, encoding: "utf8" });
  if (fs.realpathSync(git("rev-parse", "--show-toplevel").trim()) !== root) throw new Error("Daily requires the Git worktree root");
  const base = git("rev-parse", "HEAD").trim();
  const entries = git("status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignore-submodules=none").split("\0").filter(Boolean).sort();
  const changed: string[] = [];
  const digest = createHash("sha256").update(base);
  for (const entry of entries) {
    const rel = entry.slice(3);
    if (rel.startsWith(recordDir + "/") || rel === ".pi/powerpuff-owner.lock/owner.json" || rel === statusFile) continue;
    if (allow && !allow(rel)) throw new Error("Changed file exceeds the approved boundary");
    if (entry[0] !== " " && !entry.startsWith("?? ")) throw new Error("Daily requires an unstaged worktree");
    if (rel.includes("\ufffd")) throw new Error("Unsupported Git path encoding");
    const file = path.join(root, rel);
    if (!file.startsWith(root + path.sep)) throw new Error("Invalid Git path");
    if (entry.startsWith(" D ")) { digest.update(JSON.stringify([entry, "deleted"])); changed.push(rel); continue; }
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || fs.realpathSync(file) !== file || stat.size > 32 * 1024 * 1024) throw new Error("Daily only supports regular project files up to 32 MiB");
    const content = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    digest.update(JSON.stringify([entry, stat.mode, content]));
    changed.push(rel);
  }
  if (git("rev-parse", "HEAD").trim() !== base) throw new Error("Git base changed during capture");
  return { base, digest: digest.digest("hex"), changed };
}
