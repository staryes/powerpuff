# Architecture — Pi primary / Claude Code pending

## Responsibility, not a chain of ceremonial approvals

| Role | Owns | Does not own |
|---|---|---|
| Motoko | User discussion, direction, tradeoffs, assembled-plan review | Product implementation, human-only authorization, independent test verdict |
| Misato | Coarse task decomposition, dependency order, lanes, execution/retry orchestration | Detailed contracts, architecture decisions, self-approval |
| Blossom | Per-task I/O, edge cases, exact paths/commands, executable verification | Product code or silently changing requirements |
| Bubbles | Contract-bounded implementation and self-check | Contract expansion or final independent acceptance |
| Buttercup | Independent tests/review and typed findings | Silently repairing product code |
| Lily | User-selected low-risk task, plan/execute/self-check | Delegation, self-expansion or independent-review claims |
| Holo | Optional business decision evidence | Execution or authorization |

## Main flow

User and Motoko agree direction -> Misato drafts a coarse plan -> Blossom creates each task contract and may challenge the split -> Misato incorporates that feedback -> Motoko reviews the whole assembled plan and every contract -> Misato executes Bubbles/Buttercup cycles autonomously.

Blossom is not a documentation clerk: she can return `contract` findings when decomposition hides dependencies or prevents a consistent testable contract. Misato fixes the split, Blossom fixes the contracts. Requirement decisions return to the user; architecture/security decisions return to Motoko and the user when required.

Motoko is the normal user-facing owner but not a relay for every tool result. Children report bounded summaries and durable evidence. Ordinary implementation retries do not need repeated commander approval. Material boundaries, dependencies, contracts or risks require a new plan review.

## Runtime topology

```text
Motoko root (GPT) -> Misato child (Mistral) -> Blossom / Bubbles / Buttercup leaf (Mistral)
                 -> Holo advisory leaf (GPT, optional)

Direct Misato root (Mistral) -> Blossom / Bubbles / Buttercup leaf
                            -> Motoko reviewer leaf (GPT, before execution)

User-selected Lily root (Mistral) -> no children
```

Identity is runtime-owned, not a caller-supplied `requester` parameter. Maximum depth is 2, leaves cannot register user commands or delegate. Children explicitly load only the framework extension and role tool allowlist. Provider/model configuration is separate from authority.

The initial Pi implementation is intentionally serial in one checkout. A single per-project owner lock prevents two Powerpuff entry sessions from sharing authority. It cannot lock out normal editors, plain Pi sessions or Claude Code. Worktree fan-out is deferred until filesystem and cross-process state isolation are implemented.

## Plan contract and gate

Each batch lives at `kotodute/plans/<batch>/`:

- `brief.md`: user/Motoko direction, seeded by the runtime; Motoko may refine while planning.
- `plan.json`: Misato's topologically ordered tasks (id, outcome goal, lane, dependsOn).
- `tasks/<task>/scope.md`: Blossom's detailed contract.
- `review.json`: runtime-generated Motoko decision audit, never restored as a permission token.
- Role `*-handoff.koto`: runtime-generated structured completion records.

Scopes require goal, I/O, verification items, bounded allowed paths, reviewer paths/commands. Machine-readable lists occupy fenced blocks; prose stays outside. Direct/fast/full remain verification-depth choices, not permission bypasses. This edition validates reused direct contracts through Blossom and always requires Buttercup before marking the task complete.

`powerpuff_inspect_plan` snapshots the brief, plan and every scope. `powerpuff_decide` binds approval to that digest. Execution checks the same hashes before dispatch and during guarded tools. Each commander approval allows one Misato execution delegation. Restart/reload loses grants and returns to planning. Any old approval file or state text is evidence only.

Direct Misato cannot call decide. `powerpuff_submit_plan` snapshots first, launches an isolated Motoko reviewer, verifies its structured decision and checks unchanged hashes before enabling execution.

Dependency tasks must have approved Buttercup receipts. Bubbles completion does not count. Reviewer findings other than implementation invalidate the execution grant. A `completed` batch requires all tasks reviewed; process exit 0 or a confident final chat message is insufficient.

## Lily

The user explicitly chooses `/ppg-lily`. Planning can read non-secret files and write the lightweight task/state/shared records but cannot execute bash or edit product files. `/lily-execute` displays the exact task in an interactive confirmation and stores the approved contract in runtime memory. Lily cannot modify that contract while executing or authorize expansion through an edit to her own task file.

This is a lightweight human boundary confirmation, not a Motoko review. Lily can plan, implement and self-check because the task is low-risk. A one-line auth/migration change is not automatically lightweight.

Escalation: stop, preserve evidence/current edits/unknowns, update handoff -> user switches to Motoko -> formal reviewed pipeline. Misato may not route to Lily, and Lily cannot launch any role. Previous solo Motoko rescue commands remain reserved/disabled, with legacy artifacts preserved but no inherited authority.

## Shared records

Only the depth-0 serialized entry owner writes shared `issues.md`, monthly journal, six-field `handoff.md`, human TODO and run-log. Delegated Misato aggregates task receipts into its Koto; Motoko performs final shared-record fan-in. Direct Misato and Lily own their own shared-record updates. Journals mark important decisions DECISION; append-only behavior is a convention, not cryptographic audit storage.

## Editions

Pi profiles: GPT-6 Astra for Motoko/Holo, Mistral Medium 3.5 for Misato/trio/Lily. Model availability/auth are checked at activation/dispatch; no hidden fallback. Role skills are explanations, not runtime activation.

Claude Code edition shares these responsibilities but must use Claude Code and Claude products for every role. It currently contains only a pending configuration scaffold. Models, native subagents, guards and review/owner gates will be configured and tested in Claude Code. No claim of parity until then.

Vibe/OpenCode and v0.5 Claude hook/command templates are preserved historical references, no longer active installation targets.
