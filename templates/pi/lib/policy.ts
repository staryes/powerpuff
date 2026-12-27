import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// The framework is installed once per machine, outside the project it works on.
export const FRAMEWORK = fs.realpathSync(fileURLToPath(new URL("../../../", import.meta.url)));

export const ROLES = ["motoko", "misato", "blossom", "bubbles", "buttercup", "lily", "holo"] as const;
export type Role = typeof ROLES[number];
export type Phase = "plan" | "execute" | "review" | "advice";
export const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Thinking = typeof THINKING[number];
export interface Profile { model: string; thinking?: Thinking }
// The framework names the grade each role needs; which model that is belongs to the machine.
export const TIERS = ["strong", "worker"] as const;
export type Tier = typeof TIERS[number];
export const ROLE_TIER: Record<Role, Tier> = {
  motoko: "strong", misato: "strong", blossom: "strong", buttercup: "strong", holo: "strong", bubbles: "worker", lily: "worker",
};
export interface Settings {
  version: 2;
  roles: Partial<Record<Role, Profile>>; // Resolved bindings; an absent role inherits the session model.
  limits: { maxChildCalls: number; maxReviewCycles: number; timeoutSeconds: number; maxTurns: number; maxCostUsd: number };
}
export interface Task { id: string; goal: string; lane: "direct" | "fast" | "full"; dependsOn: string[] }
export interface Plan { version: 1; goal: string; tasks: Task[] }
export interface Contract { allowed: string[]; denied: string[]; commands: string[]; reviewerPaths: string[]; reviewerCommands: string[] }
export interface Snapshot { batch: string; plan: Plan; contracts: Record<string, Contract>; hashes: Record<string, string>; digest: string }
export interface Identity {
  root: string; role: Role; phase: Phase; depth: number; batch?: string; taskId?: string;
  snapshot?: Snapshot; inherit?: Profile; lily?: { contract: Contract; hash: string };
}
export type FindingType = "implementation" | "contract" | "requirement" | "architecture-security" | "human-only";
export interface Receipt {
  status: "ready" | "completed" | "approved" | "changes-requested" | "blocked";
  summary: string; evidence: string[]; findings: { type: FindingType; description: string }[]; next: string;
}
export const hash = (text: string) => createHash("sha256").update(text).digest("hex");
export function safeId(value: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value)) throw new Error(`Invalid id: ${value}`);
  return value;
}
export const batchDir = (batch: string) => `kotodute/plans/${safeId(batch)}`;
export const taskDir = (batch: string, task: string) => `${batchDir(batch)}/tasks/${safeId(task)}`;
export const scopePath = (batch: string, task: string) => `${taskDir(batch, task)}/scope.md`;

// Reject symlinks (including intermediate components) rather than authorizing a
// lexical alias. This also covers dangling links and new files under linked dirs.
// The OS/container remains responsible for concurrent filesystem races.
export function relativePath(root: string, input: unknown, allowRoot = false): string {
  if (typeof input !== "string" || !input.trim() || input.includes("\0")) throw new Error("A project path is required");
  const candidate = input.replace(/^@/, "");
  const rel = path.relative(root, path.resolve(root, candidate)).split(path.sep).join("/");
  if ((!rel && !allowRoot) || rel === ".." || rel.startsWith("../") || path.isAbsolute(rel)) throw new Error("Path must stay inside the project");
  let current = root;
  for (const part of rel.split("/").filter(Boolean)) {
    current = path.join(current, part);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error(`Symlink access is not allowed: ${rel}`);
    } catch (error: any) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return rel;
}
export function secretPath(rel: string): boolean {
  return rel.split("/").some(p => p === ".env" || p.startsWith(".env.") || ["secrets", ".ssh", ".aws", ".gnupg", ".git"].includes(p)) || /(^|\/)(auth\.json|credentials(?:\.json)?|.*\.(pem|key))$/.test(rel);
}
export function protectedPath(rel: string): boolean {
  return secretPath(rel) || /(^|\/)(\.pi|\.claude|\.vibe|\.opencode|powerpuff)(\/|$)/.test(rel) || /^(openspec\/|\.github\/workflows\/)/.test(rel) || /(^|\/)(package(?:-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|uv\.lock|Cargo\.(toml|lock)|go\.(mod|sum))$/.test(rel);
}
export function readProject(root: string, rel: string): string {
  relativePath(root, rel);
  if (secretPath(rel)) throw new Error(`Secret path: ${rel}`);
  const filename = path.join(root, rel);
  if (fs.statSync(filename).size > 256 * 1024) throw new Error(`Contract/artifact too large: ${rel}`);
  return fs.readFileSync(filename, "utf8");
}
export function section(markdown: string, heading: string): string {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = markdown.match(new RegExp(`(?:^|\\n)##[ \\t]+${escaped}[ \\t]*\\r?\\n([\\s\\S]*?)(?=\\r?\\n##[ \\t]+|$)`, "i"));
  return (match?.[1] || "").replace(/<!--[\s\S]*?-->/g, "").trim();
}
export function fencedList(markdown: string, heading: string): string[] {
  const block = section(markdown, heading).match(/```(?:text)?[ \t]*\r?\n([\s\S]*?)```/);
  return (block?.[1] || "").split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith("#"));
}
export function validatePattern(pattern: string): void {
  if (!/^[A-Za-z0-9_.*/-]+$/.test(pattern) || pattern.startsWith("/") || pattern.split("/").includes("..") || [".", "./", "*", "**", "**/*"].includes(pattern)) throw new Error(`Use a bounded project path pattern: ${pattern}`);
}
export function pathMatches(pattern: string, rel: string): boolean {
  const normalized = pattern.replace(/^\.\//, "");
  if (normalized.endsWith("/")) return rel.startsWith(normalized);
  let expression = "^";
  for (let i = 0; i < normalized.length; i++) {
    if (normalized[i] === "*" && normalized[i + 1] === "*") { expression += ".*"; i++; }
    else if (normalized[i] === "*") expression += "[^/]*";
    else expression += normalized[i].replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
  }
  return new RegExp(expression + "$", "u").test(rel);
}
export function commandDenied(command: string): string | undefined {
  // Exact allowlists do not make a shell sandbox. Restrict composition and
  // high-risk commands as defense in depth; reviewed scripts still run as user.
  if (!command.trim() || /[\r\n;&|<>`\\]|\$|[{}]/.test(command)) return "Only single commands without shell composition are allowed";
  if (/(^|[\s/'"])(git)(\s+-\S+(\s+[^-]\S*)?)*\s+(push|reset|clean|filter-branch|config|checkout|restore|commit|add|merge|rebase|worktree)\b/.test(command)) return "Human-only git operation";
  if (/(^|[\s/'"])(rm|sudo|curl|wget|ssh|scp|eval|env|bash|sh|zsh)\b/.test(command)) return "Human-only or indirect shell operation";
  if (/\b(npm|pnpm|yarn|bun)\s+(i|install|add|remove|uninstall|update|upgrade|exec|dlx)\b|\b(npx|pip|pip3|uv)\b/.test(command)) return "Dependency changes/implicit installs are human-only";
  if (/\.env|secrets|\.ssh|\.aws|\.gnupg|auth\.json|credentials|--output|\s-o(?:\s|=)/.test(command)) return "Secrets/output redirection are not allowed";
  const gitQuery = /^git (status|diff|log|show|blame|rev-parse|rev-list)( [A-Za-z0-9._/=:^~@%,*-]+)*$/.test(command);
  if (!gitQuery && /kotodute|powerpuff|\.pi|\.claude|\.vibe|\.opencode|\.git|openspec/.test(command)) return "Use structured tools for workflow/protected paths";
  return undefined;
}
export function parseContract(markdown: string, lily = false): Contract {
  for (const heading of lily ? ["Goal", "Acceptance Criteria", "Check Plan"] : ["Goal", "I/O Contract", "Verification Items"]) {
    const content = section(markdown, heading);
    if (!content || /^-\s*\[ \]\s*$/.test(content)) throw new Error(`Contract missing ${heading}`);
  }
  const result: Contract = {
    allowed: fencedList(markdown, lily ? "Allowed Files / Areas" : "Allowed Paths"),
    denied: fencedList(markdown, lily ? "Denied Files / Areas" : "Denied Paths"),
    commands: fencedList(markdown, "Allowed Commands"),
    reviewerPaths: lily ? [] : fencedList(markdown, "Reviewer Test Paths"),
    reviewerCommands: lily ? [] : fencedList(markdown, "Reviewer Commands"),
  };
  if (!result.allowed.length || (!lily && (!result.reviewerPaths.length || !result.reviewerCommands.length))) throw new Error("Contract requires bounded allowed paths and reviewer paths/commands");
  for (const p of [...result.allowed, ...result.denied, ...result.reviewerPaths]) validatePattern(p);
  for (const c of [...result.commands, ...result.reviewerCommands]) {
    const reason = commandDenied(c);
    if (reason) throw new Error(`${reason}: ${c}`);
  }
  return result;
}
export function validatePlan(value: unknown): Plan {
  const plan = value as Plan;
  if (!plan || plan.version !== 1 || typeof plan.goal !== "string" || !plan.goal.trim() || !Array.isArray(plan.tasks) || !plan.tasks.length || plan.tasks.length > 12) throw new Error("Plan requires version 1, goal and 1–12 tasks");
  const seen = new Set<string>();
  for (const t of plan.tasks) {
    safeId(t.id);
    if (seen.has(t.id) || !t.goal?.trim() || !["direct", "fast", "full"].includes(t.lane) || !Array.isArray(t.dependsOn)) throw new Error(`Invalid/duplicate task: ${t.id}`);
    // Explicit topological order; serial execution is intentional in v0.6.
    for (const dep of t.dependsOn) if (!seen.has(dep)) throw new Error(`Dependency must precede ${t.id}: ${dep}`);
    seen.add(t.id);
  }
  return plan;
}
export function snapshotPlan(root: string, batch: string): Snapshot {
  const planFile = `${batchDir(batch)}/plan.json`;
  const text = readProject(root, planFile);
  const plan = validatePlan(JSON.parse(text));
  const briefFile = `${batchDir(batch)}/brief.md`;
  const hashes: Record<string, string> = { [briefFile]: hash(readProject(root, briefFile)), [planFile]: hash(text) };
  const contracts: Record<string, Contract> = {};
  for (const task of plan.tasks) {
    const rel = scopePath(batch, task.id);
    const scope = readProject(root, rel);
    if (section(scope, "Lane") !== task.lane) throw new Error(`Lane mismatch for ${task.id}`);
    contracts[task.id] = parseContract(scope);
    hashes[rel] = hash(scope);
  }
  return { batch, plan, contracts, hashes, digest: hash(JSON.stringify(hashes)) };
}
export function assertSnapshot(root: string, snapshot: Snapshot): void {
  for (const [rel, digest] of Object.entries(snapshot.hashes)) if (hash(readProject(root, rel)) !== digest) throw new Error(`Reviewed plan changed; re-plan and re-review: ${rel}`);
}
export function checkProfile(value: any, label: string): Profile {
  if (!value || typeof value.model !== "string" || !/^[^/\s]+\/[^\s]+$/.test(value.model) || (value.thinking !== undefined && !THINKING.includes(value.thinking))) throw new Error(`Invalid model profile: ${label}; expected {"model": "provider/id", "thinking"?: "${THINKING.join("|")}"}`);
  return { model: value.model, ...(value.thinking ? { thinking: value.thinking } : {}) };
}
// Unknown names are errors: a typo must not silently fall through to the session model.
function profiles<T extends string>(value: any, names: readonly T[], label: string): Partial<Record<T, Profile>> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Expected an object: ${label}`);
  const result: Partial<Record<T, Profile>> = {};
  for (const [name, profile] of Object.entries(value)) {
    if (!names.includes(name as T)) throw new Error(`Unknown name in ${label}: ${name}`);
    result[name as T] = checkProfile(profile, `${label}.${name}`);
  }
  return result;
}
export const modelsFile = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "powerpuff/models.json");
export function loadModels(file = modelsFile()): { tiers: Partial<Record<Tier, Profile>>; roles: Partial<Record<Role, Profile>> } {
  let text: string;
  try { text = fs.readFileSync(file, "utf8"); } catch (error: any) { if (error.code === "ENOENT") return { tiers: {}, roles: {} }; throw error; }
  let value: any;
  try { value = JSON.parse(text); } catch (error: any) { throw new Error(`Invalid JSON in ${file}: ${error.message}`); }
  if (value?.version !== 1) throw new Error(`Expected version 1 in ${file}`);
  return { tiers: profiles(value.tiers, TIERS, `${file} tiers`), roles: profiles(value.roles, ROLES, `${file} roles`) };
}
export function profileFor(settings: Settings, role: Role, inherit?: Profile): Profile {
  const profile = settings.roles[role] || inherit;
  if (!profile) throw new Error(`No model for ${role}: choose one with /model or bind it with ppg models`);
  return profile;
}
// Installs older than v0.7 have no level and always had every role.
export function installedLevel(root: string): string {
  try { return /^meta level (\S+)$/m.exec(readProject(root, "kotodute/.ppg-manifest"))?.[1] || "full"; } catch { return "full"; }
}
// Binding order: project role, project tier, machine role, machine tier, then the session model (absent here).
export function loadSettings(root: string, models = loadModels()): Settings {
  const value = JSON.parse(readProject(root, ".pi/powerpuff.json"));
  if (value?.version !== 2) throw new Error("Expected Powerpuff config version 2; run ppg init to migrate .pi/powerpuff.json");
  const pinned = profiles(value.roles, ROLES, ".pi/powerpuff.json roles");
  const tiers = profiles(value.tiers, TIERS, ".pi/powerpuff.json tiers");
  const roles: Settings["roles"] = {};
  for (const role of ROLES) {
    const profile = pinned[role] || tiers[ROLE_TIER[role]] || models.roles[role] || models.tiers[ROLE_TIER[role]];
    if (profile) roles[role] = profile;
  }
  for (const key of ["maxChildCalls", "maxReviewCycles", "timeoutSeconds", "maxTurns", "maxCostUsd"] as const) {
    if (!Number.isFinite(value.limits?.[key]) || value.limits[key] <= 0) throw new Error(`Invalid limit: ${key}`);
    if (key !== "maxCostUsd" && !Number.isInteger(value.limits[key])) throw new Error(`Integer limit required: ${key}`);
  }
  return { version: 2, roles, limits: value.limits };
}
export function sharedRecord(rel: string): boolean {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  return ["kotodute/issues.md", "kotodute/handoff.md", "kotodute/human-todo.md", "kotodute/run-log.md", `kotodute/journals/${month}.md`].includes(rel);
}
export function artifact(id: Identity): string {
  if (id.role === "lily") return "kotodute/lily/handoff.koto";
  if (!id.batch) throw new Error("Batch required");
  return id.taskId ? `${taskDir(id.batch, id.taskId)}/${id.role}-handoff.koto` : `${batchDir(id.batch)}/${id.role}-handoff.koto`;
}
export function mayWrite(id: Identity, rel: string): boolean {
  if (protectedPath(rel)) return false;
  if (rel === artifact(id)) return true;
  if (id.depth === 0 && sharedRecord(rel)) return true;
  if (id.role === "lily") {
    if (rel === "kotodute/lily/state.md") return true;
    if (id.phase === "plan") return rel === "kotodute/lily/task.md";
    if (rel.startsWith("kotodute/") || !id.lily) return false;
    return contractWrite(id.lily.contract, rel);
  }
  if (!id.batch) return false;
  if (id.role === "motoko") return rel === `${batchDir(id.batch)}/brief.md` && id.phase === "plan";
  if (id.role === "misato") return id.phase === "plan" && rel === `${batchDir(id.batch)}/plan.json`;
  if (id.role === "holo") return rel === `${batchDir(id.batch)}/holo-advice.md`;
  if (!id.taskId) return false;
  if (id.role === "blossom") return id.phase === "plan" && rel === scopePath(id.batch, id.taskId);
  if (rel.startsWith("kotodute/")) return false;
  const contract = id.snapshot?.contracts[id.taskId];
  return !!contract && contractWrite(contract, rel, id.role === "buttercup");
}
function contractWrite(contract: Contract, rel: string, reviewer = false): boolean {
  if (contract.denied.some(p => pathMatches(p, rel))) return false;
  return (reviewer ? contract.reviewerPaths : contract.allowed).some(p => pathMatches(p, rel));
}
// Role instructions cite shared templates. Read-only, and only the framework's own documents.
function frameworkDoc(input: unknown): boolean {
  if (typeof input !== "string" || !path.isAbsolute(input)) return false;
  let real: string;
  try { real = fs.realpathSync(input); } catch { return false; }
  return ["templates", "personas", "docs"].some(dir => real.startsWith(path.join(FRAMEWORK, dir) + path.sep));
}
export function guard(id: Identity, tool: string, input: Record<string, any>): string | undefined {
  if (id.snapshot && id.phase === "execute") assertSnapshot(id.root, id.snapshot);
  if (id.lily && hash(readProject(id.root, "kotodute/lily/task.md")) !== id.lily.hash) return "Lily's approved task changed; user must approve again";
  if (tool === "bash") {
    if (id.phase !== "execute" || !["bubbles", "buttercup", "lily"].includes(id.role)) return "This role has no bash authority";
    const command = String(input.command || "");
    const denied = commandDenied(command);
    if (denied) return denied;
    const contract = id.role === "lily" ? id.lily?.contract : id.snapshot?.contracts[id.taskId || ""];
    const commands = id.role === "buttercup" ? contract?.reviewerCommands : contract?.commands;
    if (!commands?.includes(command)) return "Command is not in the immutable exact-command allowlist";
    return;
  }
  if (tool === "read" && frameworkDoc(input.path ?? input.file_path)) return;
  if (["read", "grep", "find", "ls", "write", "edit"].includes(tool)) {
    const rel = relativePath(id.root, input.path ?? input.file_path ?? ".", ["find", "ls", "grep"].includes(tool));
    if (secretPath(rel)) return `Secret path: ${rel}`;
    if (tool === "grep" && !fs.statSync(path.join(id.root, rel)).isFile()) return "Search explicit non-secret files only; use find/ls then read (recursive grep can expose secrets)";
    if (["write", "edit"].includes(tool) && !mayWrite(id, rel)) return `${id.role} cannot write ${rel}`;
    return;
  }
  return `Tool unavailable in this role: ${tool}`;
}
export function canDispatch(id: Identity, role: Role, phase: Phase): boolean {
  if (id.depth >= 2 || id.role === "lily") return false;
  if (id.role === "motoko" && id.depth === 0) return role === "misato" && ["plan", "execute"].includes(phase) || role === "holo" && phase === "advice";
  if (id.role === "misato") return id.phase === "plan" ? role === "blossom" && phase === "plan" : ["bubbles", "buttercup"].includes(role) && phase === "execute";
  return false;
}
export function koto(receipt: Receipt, id: Identity, model: string): string {
  const q = JSON.stringify;
  return `(kotodute\n  (v 0.1)\n  (goal ${q(receipt.summary)})\n  (state (status ${receipt.status}) (role ${id.role}) (model ${q(model)}))\n  (facts ${receipt.evidence.map(e => `(fact (evidence ${q(e)}))`).join(" ")})\n  (open ${receipt.findings.map(f => `(finding (type ${f.type}) (description ${q(f.description)}))`).join(" ")})\n  (next ${q(receipt.next)})\n)\n`;
}
