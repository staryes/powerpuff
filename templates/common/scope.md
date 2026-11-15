# Task Scope

<!-- Blossom owns kotodute/plans/<batch>/tasks/<task-id>/scope.md. Misato owns the coarse plan; Motoko reviews the assembled plan and contracts before execution. -->

## OpenSpec Change

<!-- e.g. openspec/changes/add-dark-mode/ -->

## Lane

<!--
direct | fast | full - set by Misato's routing, recorded here by Blossom.
fast = compact contract; Buttercup does a diff review (no independent test
implementation). full = complete contract + independent verification.
Frozen with the rest of this file.
-->

## Goal

## I/O Contract

<!--
For each capability in this task, define the contract precisely enough to test from:
- Input: what goes in (shape, preconditions)
- Expected output / behaviour: what must come out, including error/edge behaviour
-->

## Verification Items

<!--
Required checks, written as mechanically executable tests wherever possible, so pass/fail
is decided by the test rather than by judgement. Buttercup implements these independently.

- [ ] <criterion> - how it is verified (command / assertion)
-->

## Allowed Paths

```text
# Files and directories Bubbles may modify
```

## Reviewer Test Paths

```text
# Test-only files or isolated review artifacts Buttercup may create or modify.
# Keep these separate from implementation paths whenever practical.
```

## Denied Paths

```text
.env
secrets/**
.github/workflows/**
```

## Allowed Commands

```text
git status
git diff
# Exact, single commands Bubbles may run; add others as needed.
```

## Reviewer Commands

```text
git status
git diff
# Exact, single commands Buttercup may run independently.
```

## Operation Tiers

Pi enforces role/contract whitelists and global protected paths. This section cannot weaken runtime restrictions or grant human-only capabilities.

### Human decision required (Pi does not provide implicit ask prompts)

- dependency/lockfile changes and local database migrations: stop and request human handling; do not add a command here and treat that as approval
<!-- add task-specific items -->

### Human-only (deny - agents never execute these; they go through human-todo.md and a human runs them personally)

- git push, git reset --hard, destructive git
- production deploys
- modify secrets or environment files
- modify CI/CD
- network access for project-changing work
- delete many files
- change public API

## Notes

<!-- ASSUMPTION: <anything assumed that the brief and plan do not state> - one per line, so the plan reviewer can challenge it. -->
