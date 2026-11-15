#!/usr/bin/env python3
"""Offline regression checks for the Powerpuff enforcement layer.

Every case here is a hole that was once open: the guard let it through, or the
Pi child guard did. They stay as executable cases so a regex "cleanup" cannot
quietly reopen them.
"""

from __future__ import annotations

import json
import os
import pathlib
import shutil
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
GUARD = ROOT / "templates/enforcement/powerpuff-guard.sh"
SETTINGS = ROOT / "templates/enforcement/settings.json"
EXTENSION = ROOT / "templates/pi/extensions/powerpuff.ts"

BLOCK = 2
ALLOW = 0

# Commands the guard must block. The comment marks the bypass each one closes.
BLOCKED = [
    "git push",
    "git -C . push origin main",           # options before the subcommand
    "git -c user.name=x push",
    "git --git-dir=.git push",
    "echo hi; git push",
    "git reset --hard HEAD~1",
    "git -C . reset --hard HEAD~1",
    "git -C . clean -fd",
    "git filter-branch --all",
    "python3 powerpuff/templates/common/scripts/koto-check.py $(git push)",  # substitution
    "python3 powerpuff/templates/common/scripts/koto-check.py `git push`",
    "python3 powerpuff/templates/common/scripts/koto-check.py x; git push",
    "cd kotodute && cat scope.md",         # relative-path escape
    "pushd kotodute",
    "cat ../kotodute/scope.md",
    "sed -i s/a/b/ kotodute/scope.md",
    "echo x > kotodute/run-log.md",
    "cat powerpuff/templates/enforcement/settings.json",
    "rm -rf src",
    "rm -fr src",                          # flags in either order
    "rm -f -r src",
    "rm --recursive --force src",
    "cat .env",
    "cat .env.production",                 # the .env family, not just .env
    "cat config/.env",
    'bash -c "git push"',                  # a quote in front of the command name
    "eval 'git push'",
    "/usr/bin/git push",                   # an absolute path in front of it
    "/bin/rm -rf src",
    'bash -c "cat .env"',
    "git diff --output=kotodute/scope.md",  # the one writing form of read-only git
    "sed -i s/a/b/ kotodute/sco*e.md",     # a glob hiding the literal record name
    "tee kotodute/*.md",
]

# Ordinary development work the guard must not touch.
ALLOWED = [
    "npm test",
    "pytest tests/ -q",
    "git status",
    "git log --oneline -5",
    "git commit -am wip",
    "cat src/main.py",
    "rm build/output.txt",
    "ls kotodute/handoff/",
    "grep -rn TODO src/",
    "python3 powerpuff/templates/common/scripts/koto-check.py kotodute/handoff/bubbles.koto",
    # Buttercup's scope-freeze check: read-only history, protected record path.
    "git -C kotodute log --oneline -- scope.md",
    "git -C kotodute log -1 --format=%ct -- scope.md",
    "git -C kotodute diff --stat",
    # Read-only globbing over the workspace, and mutation outside it.
    "ls kotodute/handoff/*.koto",
    "grep -l TODO kotodute/*.md",
    "sed -i s/a/b/ src/main.py",
    "cp src/a.py src/b.py",
    "bash scripts/build.sh",
    'python3 -c "print(1)"',
]


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def guard(command: str, env: dict[str, str] | None = None) -> int:
    payload = json.dumps({"tool_input": {"command": command}})
    return subprocess.run(
        ["bash", str(GUARD)],
        input=payload,
        text=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        env=env,
    ).returncode


def test_guard_cases() -> None:
    for command in BLOCKED:
        require(guard(command) == BLOCK, f"guard let a denied command through: {command}")
    for command in ALLOWED:
        require(guard(command) == ALLOW, f"guard blocked ordinary work: {command}")


def test_guard_fails_closed() -> None:
    # No command to inspect is not a bypass, but it is also not an error.
    payload = json.dumps({"tool_input": {"file_path": "a.txt"}})
    empty = subprocess.run(
        ["bash", str(GUARD)], input=payload, text=True,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    ).returncode
    require(empty == ALLOW, "guard blocked a payload with no command")

    malformed = subprocess.run(
        ["bash", str(GUARD)], input="not json", text=True,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    ).returncode
    require(malformed == BLOCK, "guard did not fail closed on a malformed payload")

    # Without jq the guard cannot read the command, so it must block, not pass.
    with tempfile.TemporaryDirectory(prefix="ppg-nojq-") as raw:
        binary = pathlib.Path(raw)
        for tool in ["bash", "grep", "printf", "cat", "command"]:
            found = shutil.which(tool)
            if found:
                (binary / tool).symlink_to(found)
        env = dict(os.environ, PATH=str(binary))
        require(guard("npm test", env=env) == BLOCK, "guard failed open when jq was unavailable")


def test_settings_contract() -> None:
    settings = json.loads(SETTINGS.read_text())
    deny = settings["permissions"]["deny"]
    for rule in [
        "Bash(git push:*)",
        "Bash(git reset --hard:*)",
        "Bash(rm -rf:*)",
        "Read(**/.env)",
        "Read(**/.env.*)",
        "Write(./powerpuff/**)",
        "Write(./.claude/settings.local.json)",
        "Write(./.claude/settings.ppg.json)",
    ]:
        require(rule in deny, f"settings deny is missing {rule}")
    hook = settings["hooks"]["PreToolUse"][0]
    require(hook["matcher"] == "Bash", "the guard hook is no longer wired to Bash")
    require("powerpuff-guard.sh" in hook["hooks"][0]["command"], "the guard hook lost its command")


def test_extension_contract() -> None:
    source = EXTENSION.read_text()
    require("const GIT_OPTS" in source, "child guard lost option-tolerant git matching")
    require(
        "[A-Za-z0-9._/ -]+$/" in source,
        "koto-check allowlist is no longer a whitelist and may pass command substitution",
    )
    require("RM_RECURSIVE.test(command) && RM_FORCE.test(command)" in source,
            "child guard no longer catches rm flags in either order")
    require("const readOnlyGit" in source, "child guard lost the read-only git exemption")
    require("!GIT_WRITES_OUTPUT.test(command)" in source,
            "read-only git exemption again covers the writing --output form")
    require("MUTATORS.test(command) && GLOB.test(command)" in source,
            "child guard lost the mutating-glob rule")
    require('const SEP = String.raw`(^|[;&|(\\`{"\'/=\\\\\\s])`' in source,
            "child guard separator class no longer covers quotes, paths and escapes")
    require("if (!readOnlyGit) {" in source, "the read-only exemption is not scoped to path rules")
    require('relative.startsWith(".env.")' in source, "child write guard covers only bare .env")
    # The exemption must never skip a role's exact-command allowlist.
    allowlist = source.index('may run only exact commands listed under')
    exemption = source.index("const readOnlyGit")
    require(exemption < allowlist, "read-only exemption moved past the role allowlist")


def main() -> None:
    test_guard_cases()
    test_guard_fails_closed()
    test_settings_contract()
    test_extension_contract()
    print("ENFORCEMENT CONTRACT: PASS")


if __name__ == "__main__":
    main()
