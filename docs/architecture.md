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

User and Motoko agree direction (grill) -> Misato drafts a coarse plan -> Blossom creates each task contract and may challenge the split -> Misato incorporates that feedback -> a goldfish reads the assembled plan without the conversation -> Motoko reviews the whole assembled plan and every contract -> Misato executes Bubbles/Buttercup cycles autonomously.

Blossom is not a documentation clerk: she can return `contract` findings when decomposition hides dependencies or prevents a consistent testable contract. Misato fixes the split, Blossom fixes the contracts. Requirement decisions return to the user; architecture/security decisions return to Motoko and the user when required.

Motoko is the normal user-facing owner but not a relay for every tool result. Children report bounded summaries and durable evidence. Ordinary implementation retries do not need repeated commander approval. Material boundaries, dependencies, contracts or risks require a new plan review.

## Grill and goldfish

Two failure modes share one cause: a decision that exists only in someone's head. Before planning it is in the user's head; after planning it is in the commander's context.

**Grill** (`templates/common/grill.md`) empties the first. Commander Motoko interviews the user in rounds: every open decision that would change the plan and is the user's to make, each with a recommended answer. Facts she looks up herself. The result is `brief.md` (Decisions / Non-goals / Assumptions / Open questions), confirmed by the user. Stopping early turns open decisions into written assumptions, never silent ones.

**Elephant and goldfish** empties the second. The commander is the elephant: she remembers the conversation, so her memory fills whatever the page leaves out and she cannot review the plan as its readers will meet it. Every child is a fresh process that reads files, so workers are goldfish by construction; a guess they must make is a finding for its owner, not a gap to fill. The plan review adds a dedicated one: `powerpuff_inspect_plan` launches an isolated Motoko reviewer with the snapshot and no conversation, and returns its verdict to the commander. It is the same leaf that gates direct Misato entry.

In commander entry the goldfish verdict is evidence, not authority: the commander decides, and may approve over a `revise` only by answering each finding from the artifacts. An answer that exists only in the conversation confirms the finding; it goes into `brief.md`, which changes the digest and requires a new inspect. Dispatch `task` strings are routing notes for the same reason: downstream roles never see them.

A goldfish shares Motoko's model, so it removes context blind spots, not model blind spots. It does not replace Buttercup or tests. Lily has no goldfish; the user reads her whole task in `/lily-execute`.

## Runtime topology

```text
Motoko root -> Misato child -> Blossom / Bubbles / Buttercup leaf
            -> Motoko goldfish leaf (inside every plan inspect)
            -> Holo advisory leaf (optional)

Direct Misato root -> Blossom / Bubbles / Buttercup leaf
                   -> Motoko reviewer leaf (before execution)

User-selected Lily root -> no children
```

Identity is runtime-owned, not a caller-supplied `requester` parameter. Maximum depth is 2, leaves cannot register user commands or delegate. Children explicitly load only the framework extension and role tool allowlist. Provider/model configuration is separate from authority.

The initial Pi implementation is intentionally serial in one checkout. A single per-project owner lock prevents two Powerpuff entry sessions from sharing authority. It cannot lock out normal editors, plain Pi sessions or Claude Code. Worktree fan-out is deferred until filesystem and cross-process state isolation are implemented.

## Plan contract and gate

Each batch lives at `kotodute/plans/<batch>/`:

- `brief.md`: user/Motoko direction, seeded by the runtime; Motoko may refine while planning.
- `plan.json`: Misato's topologically ordered tasks (id, outcome goal, lane, dependsOn).
- `tasks/<task>/scope.md`: Blossom's detailed contract.
- `review.json`: runtime-generated Motoko decision audit, including the goldfish verdict in commander entry; never restored as a permission token.
- Role `*-handoff.koto`: runtime-generated structured completion records.

Scopes require goal, I/O, verification items, bounded allowed paths, reviewer paths/commands. Machine-readable lists occupy fenced blocks; prose stays outside. Direct/fast/full remain verification-depth choices, not permission bypasses. This edition validates reused direct contracts through Blossom and always requires Buttercup before marking the task complete.

`powerpuff_inspect_plan` snapshots the brief, plan and every scope, then runs the goldfish reviewer on that snapshot; without its receipt there is nothing to decide on. `powerpuff_decide` binds approval to that digest. Execution checks the same hashes before dispatch and during guarded tools. Each commander approval allows one Misato execution delegation. Restart/reload loses grants and returns to planning. Any old approval file or state text is evidence only.

Direct Misato cannot call decide. `powerpuff_submit_plan` snapshots first, launches an isolated Motoko reviewer, verifies its structured decision and checks unchanged hashes before enabling execution.

Dependency tasks must have approved Buttercup receipts. Bubbles completion does not count. Reviewer findings other than implementation invalidate the execution grant. A `completed` batch requires all tasks reviewed; process exit 0 or a confident final chat message is insufficient.

## Lily

The user explicitly chooses `/ppg-lily`. Planning can read non-secret files and write the lightweight task/state/shared records but cannot execute bash or edit product files. `/lily-execute` displays the exact task in an interactive confirmation and stores the approved contract in runtime memory. Lily cannot modify that contract while executing or authorize expansion through an edit to her own task file.

This is a lightweight human boundary confirmation, not a Motoko review. Lily can plan, implement and self-check because the task is low-risk. A one-line auth/migration change is not automatically lightweight.

Escalation: stop, preserve evidence/current edits/unknowns, update handoff -> user switches to Motoko -> formal reviewed pipeline. Misato may not route to Lily, and Lily cannot launch any role. Previous solo Motoko rescue commands remain reserved/disabled, with legacy artifacts preserved but no inherited authority.

## Shared records

Only the depth-0 serialized entry owner writes shared `issues.md`, monthly journal, six-field `handoff.md`, human TODO and run-log. Delegated Misato aggregates task receipts into its Koto; Motoko performs final shared-record fan-in. Direct Misato and Lily own their own shared-record updates. Journals mark important decisions DECISION; append-only behavior is a convention, not cryptographic audit storage.

## Editions

The framework is one checkout per machine, loaded as a Pi package. A project holds its records in `kotodute/`, which are committed so any agent or machine can continue, and machine-local settings in `.pi/powerpuff.json`, which are not. Koto receipts, Lily's scratch files and archives are ignored too. `ppg init` creates all of it, never overwrites, and restores the local part after a clone. Commands exist in every Pi session but start only in an initialized project, and role tools stay inactive until then.

No model is shipped. `ROLE_TIER` in `policy.ts` names the grade each role needs (strong/worker); bindings resolve project role, project tier, machine role, machine tier, then the model the user had selected when starting the entry. That session model travels to children as `inherit` in the runtime identity and is saved for reload, so an unbound worker never picks up its parent's bound model. The entry announces the resolved roster. A bound model that is missing or unauthenticated is an error; unknown role or tier names are errors too.

Claude Code edition shares these responsibilities but must use Claude Code and Claude products for every role. It currently contains only a design scaffold, which `ppg init` does not install. Models, native subagents, guards and review/owner gates will be configured and tested in Claude Code. No claim of parity until then.

Vibe/OpenCode and v0.5 Claude hook/command templates are preserved historical references, no longer active installation targets.
