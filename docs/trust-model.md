# Trust Model — Pi v2

## Trust boundaries

1. **Prompt conventions** define responsibilities, escalation and evidence quality. They do not enforce permissions.
2. **Pi runtime** owns role identity, the fixed dispatch tree, plan-review grants, exact contract snapshots, tool allowlists and owner serialization. Model-filled `requester`, Markdown statuses and review files never grant authority.
3. **OS/container** is the real execution boundary. A reviewed test/build script can execute arbitrary code as the OS user. String filters, exact command allowlists, path checks and a Pi extension are not a hostile-code sandbox.
4. **External anchors**: isolate credentials, use read-only mounts/separate users, remote branch protection and human-controlled deploy/push authorization. Do not give agents production credentials.

## Pi activation and authority

`/ppg-advisor`, `/ppg-misato`, `/ppg-lily` are user entry commands. Reading a role file does not activate the runtime. Entry locks `.pi/powerpuff-owner.lock`, selects its bound model (or keeps the session model) and limits tools; root and child `tool_call` guards enforce the selected identity. The runtime blocks unrelated custom/MCP tools in an active role. Other installed extensions are trusted code and can themselves bypass/modify runtime behavior: review them.

`pi -p --approve --ppg-misato` is the same direct Misato entry without a user: the prompt is the task, the role guard is in place before the first turn, and a failed entry blocks every tool instead of falling through to an ordinary Pi turn. The only added authority is `powerpuff_finish` on the root (it cannot return `ready`; the plan still goes through `powerpuff_submit_plan`). `--ppg-status <file>` is a write-only mirror for a supervisor and grants nothing. `--approve` trusts the checkout's `.pi` resources for that process, so only use it on a checkout whose `.pi/` you set up yourself. `.pi/powerpuff.json` can choose models and limits: if a repository you did not write commits one, review it.

Children use `--no-extensions -e <framework-extension>` plus explicit role tools; no recursive extension discovery. Only Misato can dispatch workers, only in the appropriate phase; leaves and Lily cannot dispatch. The reviewer leaf can only read and return a review decision.

Ordinary Pi outside these commands, human `!` commands/editors and the pending Claude edition are outside this lock/guard. `/ppg-stop` restores ordinary tools, and must be explicitly invoked by the user. Do not run another harness concurrently in the same checkout.

## Plan review vs human approval

Motoko's review approves technical decomposition/contracts, not human-only operations or final test results. Inspected brief/plan/scopes are SHA-256 bound. Changes require review again. Approval is in memory, consumed for the execution delegation; `review.json` is an audit record only. Reload/new session/fork restores an entry only in planning mode, with no executable grant.

Commander inspect runs the same isolated Motoko reviewer (goldfish) on the snapshot before the commander can decide. There its verdict is advisory evidence recorded in `review.json`, not a grant or a veto: the runtime enforces that it ran on the exact digest, not that the commander followed it. It is a fresh context on the same model, so it does not count as an independent model or an independent test.

Direct Misato must receive an isolated Motoko decision on the same snapshot. Reviewer `approved` receipts complete individual tasks; Misato cannot forge an independent review by editing a handoff. A receipt is still a model claim: humans and objective tests must assess the cited evidence.

Lily has no authority to approve her own scope. The user sees the whole task in `/lily-execute`, confirms it, and the runtime stores its exact hash and parsed whitelist. Task changes/reload/owner switch invalidate it. Lily may not dispatch, edit the frozen task, alter protected files, or silently expand the grant. `lily/state.md` is continuation only.

## Tool/path policy

- The `read` tool may also open the framework's own `templates/`, `personas/` and `docs/`; nothing there is writable through role tools.
- Other read/search paths must stay in the project and exclude `.env*`, standard secrets/credential directories and credential/key files. Secret names are not exhaustive: secrets with arbitrary names must be excluded by the environment.
- Symbolic links, including intermediate and dangling links, are rejected for guarded file operations. Existing parents of new files are checked. Concurrent filesystem replacement races still require OS isolation.
- Built-in recursive grep can expose secrets under a safe-looking directory, so guarded grep accepts only explicit non-secret files; use find/ls to discover paths first. Filenames returned by discovery are not secret-content protection.
- Product writes require the immutable role whitelist; workflow/enforcement dirs, OpenSpec, CI, dependency manifests and lockfiles are globally protected. Task-local role artifacts are separate from shared records.
- Only Bubbles, Buttercup and approved Lily can use bash. Commands must match approved entries exactly, without multiline/composition/substitution. High-risk git, secrets, indirect shells and dependency operations are additionally denied.
- Exact commands authorize their transitive behavior: `npm test` or a Python test file can write anywhere the OS user can. Changes to scripts/build config and external tools must be reviewed. This edition does NOT claim to contain a malicious command/script.

Pi has no automatic permissions popup for arbitrary commands. Unsupported/dependency/human-only work stops and goes to the human; do not interpret a prompt convention as a real ask gate.

## Ownership and resource limits

One root owner, one active dispatch per process, depth <=2. Execution is serial; dependency tasks require prior independent approval. Implementation retries are capped; other findings stop for re-planning. A fresh user-selected run may reset budgets, agents cannot activate it themselves.

Child stdout framing and summaries are bounded. Time/turn/call limits abort dispatch; reported cost is a soft post-response limit and can overshoot by one request. It excludes the user's root interactive session and depends on provider usage metadata. Cancellation terminates the child process group and escalates to SIGKILL; nested workers share the delegate's group. Windows needs separate process-tree hardening before unattended use.

Normal shutdown releases the lock. After SIGKILL inspect the stored PID and stop residual processes before removing a stale lock manually. Human edits to reviewed files invalidate grants; the lock does not block external editors.

## Claude Code and legacy

The Claude-only edition is **pending**: no native dispatch, role-model mapping or new permissions are claimed. Existing `templates/enforcement/` and `templates/commands/claude/` are v0.5 reference material, not v2 authority. The legacy Bash hook needs jq and fails closed when absent; its regression tests remain useful but do not certify a Claude runtime.

## Verification

`npm test` runs behavioral policy/runtime/installer tests without model calls. It is not a live provider integration test or a proof against arbitrary shell code. Follow `docs/pi-smoke-test.md` before unattended runs. Keep enforcement outside agent-writable locations in stronger deployments.
