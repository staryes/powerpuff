#!/bin/bash
# powerpuff-guard: blocks bash access to protected paths and human-only commands.
#
# Fail-closed by design: if the guard cannot read the command, it blocks. This
# hook is the only enforcement layer on the Claude Code path (there is no
# per-role exact-command allowlist like Pi has), so it errs toward over-blocking.
# Exit 0 = allow, exit 2 = block with the reason on stderr.
set -uo pipefail

input=$(cat)

deny() { echo "powerpuff-guard: blocked - $1" >&2; exit 2; }

# jq is a hard dependency. Without it the guard cannot parse the command, and a
# guard that silently passes everything is worse than no guard at all.
command -v jq >/dev/null 2>&1 || deny "jq is required for enforcement but is not in PATH"

cmd=$(printf '%s' "$input" | jq -r '.tool_input.command | if . == null then "" elif type == "string" then . else error("command must be a string") end') \
  || deny "could not parse the hook payload"
[ -z "$cmd" ] && exit 0

has() { printf '%s' "$cmd" | grep -qE "$1"; }

# Anything that can put a command name in front of us: separators, substitution
# openers, quotes (`bash -c "git push"`), path prefixes (`/usr/bin/git push`),
# env assignment (`GIT_DIR=x git push`) and escapes.
SEP='(^|[;&|(`{"'"'"'/=\\[:space:]])'
Q="[\"']"

# grep anchors are line-local: never early-allow one line of a larger script.
case "$cmd" in *$'\n'*|*$'\r'*) deny "multiline bash requires a separately reviewed script" ;; esac
# Global secret denial must run before read-only/validator exemptions.
has "(^|[[:space:]/=]|$Q)\\.env([.][^[:space:]]*)?([[:space:]]|$Q|$)" \
  && deny "environment files are human-only"

# Legitimate read-only use of the Kotodute validator is allowed. The argument
# list is whitelisted down to plain path characters, so nothing can smuggle in a
# separator, a redirection, or command substitution - the old exclusion pattern
# let `$(...)` and backticks straight through this early exit.
has '^python3 powerpuff/templates/common/scripts/koto-check\.py [A-Za-z0-9._/ -]+$' && exit 0

# Read-only git history queries are allowed, including on the nested kotodute
# repo: Buttercup's scope-freeze check is `git -C kotodute log --oneline -- scope.md`,
# which the protected-record rules below would otherwise block. These subcommands
# cannot write, and the whitelisted charset excludes redirection and separators.
# `git diff --output=FILE` is the one writing form in this set, so it is excluded.
if has '^git([[:space:]]+-C[[:space:]]+[A-Za-z0-9._/-]+)?[[:space:]]+(log|show|diff|status|blame|rev-parse|rev-list)([[:space:]]+[A-Za-z0-9._/=:^~@%,*-]+)*$' \
  && ! has '(--output|[[:space:]]-o([[:space:]]|=))'; then
  exit 0
fi

# ---------------------------------------------------- human-only commands ---
# git takes options before the subcommand (`git -C . push`, `git -c k=v push`,
# `git --git-dir=x push`), so the option run has to be part of the pattern.
GIT_OPTS='([[:space:]]+-{1,2}[^[:space:]]+([[:space:]]+[^-][^[:space:]]*)?)*'

has "${SEP}git${GIT_OPTS}[[:space:]]+push" \
  && deny "git push is human-only; add a TODO to kotodute/human-todo.md"
has "${SEP}git${GIT_OPTS}[[:space:]]+reset([[:space:]]+[^[:space:]]+)*[[:space:]]+--hard" \
  && deny "git reset --hard is human-only"
has "${SEP}git${GIT_OPTS}[[:space:]]+(clean|filter-branch)" \
  && deny "destructive git is human-only"

# Recursive forced deletion, flags in either order, joined or split.
RM_FLAGS="${SEP}rm([[:space:]]+-{1,2}[^[:space:]]+)*[[:space:]]+-{1,2}"
if has "${RM_FLAGS}[^[:space:]]*[rR]" && has "${RM_FLAGS}[^[:space:]]*f"; then
  deny "recursive forced deletion is human-only"
fi

# Secrets never travel through bash; the permission rules only cover the tools.
has "(^|[[:space:]/=]|$Q)\.env([.][^[:space:]]*)?([[:space:]]|$Q|$)" \
  && deny "environment files are human-only"

# ------------------------------------------------------- protected paths ---
# No bash access at all: file changes must go through the Edit/Write tools,
# which the permission rules govern and the transcript records.
for p in 'kotodute/scope\.md' 'kotodute/human-todo\.md' 'kotodute/lily/human-todo\.md' \
         'kotodute/run-log\.md' 'kotodute/lily/(task|state|motoko-scope)\.md' \
         'powerpuff/' '\.claude/' '\.opencode/' '\.vibe/' '\.pi/'; do
  has "$p" && deny "bash access to protected path; use the Edit tool"
done

# Relative-path escapes: `cd kotodute && cat scope.md` matches none of the
# patterns above, so also block the bare record names and cd into protected dirs.
for p in 'scope\.md' 'human-todo\.md' 'motoko-scope\.md' 'run-log\.md'; do
  has "(^|[[:space:]/]|$Q)$p" && deny "bash access to a protected record; use the Edit tool"
done
has "${SEP}(cd|pushd)[[:space:]]+[^;&|]*(kotodute|powerpuff|\.claude|\.opencode|\.vibe|\.pi)" \
  && deny "cd into a protected path hides it from this guard; work from the project root"

# A glob hides the literal record name (`sed -i s/a/b/ kotodute/sco*e.md`), so a
# mutating command may not aim a glob at a protected directory. Read-only globbing
# (`ls kotodute/handoff/*.koto`) stays allowed.
PROTECTED_DIRS='(kotodute|powerpuff|\.claude|\.opencode|\.vibe|\.pi)'
MUTATORS="(>|${SEP}(sed[[:space:]]+-[^[:space:]]*i|tee|cp|mv|rm|ln|install|truncate|dd|chmod|python3?[[:space:]]+-c|perl[[:space:]]+-[^[:space:]]*i))"
if has "$MUTATORS" && has '[*?]' && has "$PROTECTED_DIRS"; then
  deny "a mutating command may not use a glob against a protected path; name the file via the Edit tool"
fi

exit 0
