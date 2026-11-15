#!/usr/bin/env python3
"""Offline installer/edition/record contracts. Uses disposable Git repositories."""
from __future__ import annotations
import datetime as dt
import json
import pathlib
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]


def run(*args: str, cwd: pathlib.Path | None = None, expected: int = 0):
    result = subprocess.run(args, cwd=cwd, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    assert result.returncode == expected, f"{args}: exit {result.returncode}, expected {expected}\n{result.stdout}"
    return result


def project(raw):
    target = pathlib.Path(raw)
    run("git", "init", "-q", cwd=target)
    (target / "powerpuff").symlink_to(ROOT, target_is_directory=True)
    return target


def attach(target, harness="pi", mode="tracked", update=False):
    args = [str(target / "powerpuff/ppg"), "attach", "--target", str(target), "--harness", harness, "--mode", mode, "--yes"]
    if update:
        args.append("--update")
    return run(*args)


def doctor(target, expected=0):
    return run(str(target / "powerpuff/ppg"), "doctor", "--target", str(target), expected=expected)


def test_records_and_reattach():
    month = dt.datetime.now().astimezone().strftime("%Y-%m")
    with tempfile.TemporaryDirectory(prefix="ppg-records-") as raw:
        target = project(raw)
        attach(target)
        files = ["issues.md", f"journals/{month}.md", "handoff.md", "human-todo.md", "run-log.md", "lily/task.md", "lily/state.md"]
        for rel in files:
            assert (target / "kotodute" / rel).is_file(), rel
        journal = (target / f"kotodute/journals/{month}.md").read_text()
        for kind in ["WORK", "DECISION", "ISSUE", "APPROVAL"]:
            assert f"`{kind}`" in journal
        handoff = (target / "kotodute/handoff.md").read_text()
        for field in ["Current owner:", "Current task:", "Status:", "Source:", "Active blocker / human item:", "Next action:"]:
            assert field in handoff
        for rel in files:
            (target / "kotodute" / rel).write_text(f"sentinel {rel}\n")
        legacy = target / "kotodute/lily/motoko-scope.md"
        legacy.write_text("legacy evidence\n")
        first_manifest = (target / "kotodute/.ppg-manifest").read_text()
        attach(target)
        for rel in files:
            assert (target / "kotodute" / rel).read_text() == f"sentinel {rel}\n"
        assert legacy.read_text() == "legacy evidence\n"
        second_manifest = (target / "kotodute/.ppg-manifest").read_text()
        assert first_manifest == second_manifest, "reattach lost ownership or duplicated entries"
        doctor(target)
        (target / "kotodute/issues.md").unlink()
        assert "issues found" in doctor(target, expected=1).stdout
        run(str(target / "powerpuff/ppg"), "detach", "--target", str(target), "--yes")
        assert not (target / ".pi/extensions/powerpuff.ts").exists(), "orphaned runtime pointer"
        assert not (target / ".pi/skills/ppg-lily/SKILL.md").exists(), "orphaned skill"
        assert (target / "powerpuff").exists()


def test_editions_and_clean_excludes():
    with tempfile.TemporaryDirectory(prefix="ppg-editions-") as raw:
        target = project(raw)
        attach(target, "claude", "clean")
        assert not (target / ".pi").exists()
        assert not (target / ".claude/settings.local.json").exists(), "pending scaffold must not claim enforcement"
        pending = json.loads((target / ".claude/powerpuff.pending.json").read_text())
        assert pending["status"] == "pending-configuration-in-claude-code"
        assert all(role["model"] is None for role in pending["roles"].values())
        doctor(target, expected=2)
        attach(target, "pi", "clean")
        assert (target / "kotodute/.git").is_dir()
        for rel in [".pi/powerpuff.json", ".pi/extensions/powerpuff.ts", ".claude/powerpuff.pending.json"]:
            run("git", "check-ignore", rel, cwd=target)
        manifest = (target / "kotodute/.ppg-manifest").read_text()
        assert "file .claude/powerpuff.pending.json" in manifest
        doctor(target, expected=2)
        # The new extension is a thin pointer; implementation remains vendored.
        assert 'export { default } from "../../powerpuff/templates/pi/extensions/powerpuff.ts"' in (target / ".pi/extensions/powerpuff.ts").read_text()


def test_upgrade_and_unowned_files():
    with tempfile.TemporaryDirectory(prefix="ppg-upgrade-") as raw:
        target = project(raw)
        attach(target)
        old_config = '{"version":1,"roles":{"misato":{"model":"custom/model"}}}'
        (target / ".pi/powerpuff.json").write_text(old_config)
        (target / ".pi/extensions/powerpuff.ts").write_text("// old copied runtime\n")
        state = target / "kotodute/lily/task.md"
        state.write_text("keep my task\n")
        attach(target)
        assert (target / ".pi/powerpuff.json").read_text() == old_config
        doctor(target, expected=1)
        attach(target, update=True)
        assert json.loads((target / ".pi/powerpuff.json").read_text())["version"] == 2
        assert state.read_text() == "keep my task\n"
        backups = list((target / "kotodute/archive").glob("ppg-upgrade-*/.pi/powerpuff.json"))
        assert len(backups) == 1 and backups[0].read_text() == old_config
        doctor(target)
    with tempfile.TemporaryDirectory(prefix="ppg-unowned-") as raw:
        target = project(raw)
        (target / ".claude/commands").mkdir(parents=True)
        custom = target / ".claude/commands/ppg.md"
        custom.write_text("user owned command\n")
        attach(target, "claude", update=True)
        assert custom.read_text() == "user owned command\n"
        assert "file .claude/commands/ppg.md" not in (target / "kotodute/.ppg-manifest").read_text()


def test_validation_and_worktree():
    with tempfile.TemporaryDirectory(prefix="ppg-args-") as raw:
        target = project(raw)
        run(str(target / "powerpuff/ppg"), "attach", "--target", str(target), "--harness", "vibe", "--yes", expected=1)
        assert not (target / "kotodute").exists()
        run(str(target / "powerpuff/ppg"), "attach", "--harness", expected=1)
        attach(target)
        # A tampered manifest cannot make detach delete outside the project.
        with (target / "kotodute/.ppg-manifest").open("a") as mf:
            mf.write("dir ../outside\n")
        run(str(target / "powerpuff/ppg"), "detach", "--target", str(target), "--yes", expected=1)
        assert (target / "kotodute").exists()
    with tempfile.TemporaryDirectory(prefix="ppg-worktree-") as raw:
        base = pathlib.Path(raw)
        main = base / "main"; main.mkdir()
        run("git", "init", "-q", cwd=main)
        run("git", "-c", "user.name=test", "-c", "user.email=test@local", "commit", "--allow-empty", "-qm", "fixture", cwd=main)
        target = base / "worktree"
        run("git", "worktree", "add", "--detach", str(target), cwd=main)
        (target / "powerpuff").symlink_to(ROOT, target_is_directory=True)
        attach(target, mode="clean")
        doctor(target)


if __name__ == "__main__":
    test_records_and_reattach()
    test_editions_and_clean_excludes()
    test_upgrade_and_unowned_files()
    test_validation_and_worktree()
    print("RECORD / INSTALLER CONTRACT: PASS")
