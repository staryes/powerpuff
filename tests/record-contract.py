#!/usr/bin/env python3
"""Offline ppg init/models/doctor/detach contracts. Uses disposable Git repositories."""
from __future__ import annotations
import datetime as dt
import json
import os
import pathlib
import shutil
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
MONTH = dt.datetime.now().astimezone().strftime("%Y-%m")
LEVELS = {
    "records": ["issues.md", "handoff.md"],
    "light": ["human-todo.md", f"journals/{MONTH}.md", "lily/task.md", "lily/state.md"],
    "full": ["run-log.md"],
}


class Project:
    """A Git repository plus a home with ppg on PATH and a fake pi that lists the framework."""

    def __init__(self, raw: str):
        base = pathlib.Path(raw).resolve()
        self.root, self.home = base / "project", base / "home"
        self.root.mkdir()
        (self.home / "bin").mkdir(parents=True)
        # A copy: models.json is written next to the framework and must not land in this repository.
        shutil.copytree(ROOT, self.home / ".config/powerpuff", ignore=shutil.ignore_patterns(".git", "models.json"))
        (self.home / "bin/ppg").symlink_to("../.config/powerpuff/ppg")
        self.pi(self.home / ".config/powerpuff")
        self.env = dict(os.environ, HOME=str(self.home), PATH=f"{self.home / 'bin'}:{os.environ['PATH']}")
        self.env.pop("XDG_CONFIG_HOME", None)
        self.run("git", "init", "-q")

    def pi(self, listed):
        fake = self.home / "bin/pi"
        fake.write_text(f"#!/bin/sh\necho '    {listed}'\n")
        fake.chmod(0o755)

    def run(self, *args: str, expected: int = 0) -> str:
        result = subprocess.run(args, cwd=self.root, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        assert result.returncode == expected, f"{args}: exit {result.returncode}, expected {expected}\n{result.stdout}"
        return result.stdout

    def ppg(self, *args: str, expected: int = 0) -> str:
        return self.run("ppg", *args, expected=expected)

    def read(self, rel: str) -> str:
        return (self.root / rel).read_text()

    def files(self) -> set[str]:
        return set(self.run("git", "status", "--porcelain", "-uall").replace("?? ", "").split())


def test_levels_add_without_overwriting(p: Project):
    p.ppg("init")
    assert p.files() == {"AGENTS.md", "CLAUDE.md", "kotodute/.gitignore", "kotodute/.ppg-manifest", "kotodute/issues.md", "kotodute/handoff.md"}
    assert "journals" not in p.read("kotodute/issues.md"), "the records level must not cite files it does not create"
    p.ppg("doctor")
    seen = {f"kotodute/{f}" for f in LEVELS["records"]} | {"AGENTS.md"}
    for level in ["light", "full"]:
        for rel in seen:
            (p.root / rel).write_text(f"mine {rel} kotodute\n")
        p.ppg("init", level)
        for rel in seen:
            assert p.read(rel) == f"mine {rel} kotodute\n", f"{level} overwrote {rel}"
        for rel in LEVELS[level]:
            assert (p.root / "kotodute" / rel).is_file(), rel
        assert ("run-log.md" in os.listdir(p.root / "kotodute")) == (level == "full")
        p.ppg("doctor")
    assert not (p.root / "powerpuff").exists() and not (p.root / ".pi/extensions").exists() and not (p.root / ".pi/skills").exists()
    first = p.read("kotodute/.ppg-manifest")
    p.ppg("init")
    assert p.read("kotodute/.ppg-manifest") == first, "a plain re-run keeps the level and ownership"
    p.ppg("init", "light", expected=1)
    (p.root / ".pi/powerpuff-owner.lock").mkdir()
    (p.root / ".pi/powerpuff-owner.lock/owner.json").write_text("{}")
    (p.root / "kotodute/plans/b").mkdir(parents=True)
    for rel in ["plan.json", "misato-handoff.koto"]:
        (p.root / "kotodute/plans/b" / rel).write_text("x\n")
    assert p.files() == {"AGENTS.md", "CLAUDE.md", "kotodute/plans/b/plan.json"} | {
        f"kotodute/{f}" for f in [".gitignore", ".ppg-manifest", "issues.md", "handoff.md", "human-todo.md", "run-log.md", f"journals/{MONTH}.md"]
    }, "records are shared; settings, the lock, Koto and Lily scratch files are not"


def test_doctor_and_detach(p: Project):
    p.ppg("init", "full")
    (p.root / f"kotodute/journals/{MONTH}.md").unlink()
    p.ppg("doctor")  # A new month has no journal until a role writes one.
    p.pi("/somewhere/else")
    assert "pi install" in p.ppg("doctor", expected=2)
    (p.root / "kotodute/issues.md").unlink()
    assert "issues found" in p.ppg("doctor", expected=1)
    (p.root / "src.txt").write_text("keep\n")
    p.ppg("detach", "--yes")
    assert p.files() == {"AGENTS.md", "CLAUDE.md", "src.txt"}
    p.ppg("doctor", expected=1)


def commit(p: Project):
    p.run("git", "add", "-A")
    p.run("git", "-c", "user.name=t", "-c", "user.email=t@local", "commit", "-qm", "fixture")


def test_clone_and_worktree_restore_local_files(p: Project):
    p.ppg("init", "full")
    p.ppg("models", "--project", "--worker", "p/local")
    commit(p)
    tree, clone = p.root.parent / "tree", p.root.parent / "clone"
    p.run("git", "worktree", "add", "-q", "--detach", str(tree))
    p.run("git", "clone", "-q", str(p.root), str(clone))
    for target, worker in [(tree, "p/local"), (clone, "unbound")]:
        assert "ppg init" in p.ppg("doctor", "--target", str(target), expected=1)
        p.ppg("init", "--target", str(target))
        assert f"bubbles (worker): {worker}" in p.ppg("doctor", "--target", str(target))
        assert p.run("git", "-C", str(target), "status", "--porcelain") == "", "restoring local files changes nothing shared"


def test_existing_guides_and_refusals(p: Project):
    (p.root / "CLAUDE.md").write_text("my rules\n")
    assert "left unchanged" in p.ppg("init")
    assert p.read("CLAUDE.md") == "my rules\n" and not (p.root / "AGENTS.md").exists()
    (p.root / "ISSUES.md").write_text("old list\n")
    assert "ISSUES.md at the project root" in p.ppg("init")
    p.ppg("init", "everything", expected=1)
    assert "ppg init" in p.ppg("attach", expected=1)
    p.ppg("init", "--target", str(p.home), expected=1)
    manifest = p.root / "kotodute/.ppg-manifest"
    good = manifest.read_text()
    for bad in ["dir ../outside", "file .pi/../../outside", "file .pi/", "dir .pi", "file /etc/hosts"]:
        manifest.write_text(f"{good}{bad}\n")
        for command in [["detach", "--yes"], ["init"], ["doctor"]]:
            p.ppg(*command, expected=1)
        assert (p.root / "kotodute/issues.md").exists(), bad


def test_models(p: Project):
    p.ppg("init", "light")
    p.ppg("models", "--strong", "a/big:high", "--worker", "b/small:free")
    shared = json.loads((p.home / ".config/powerpuff/models.json").read_text())
    assert shared["tiers"] == {"strong": {"model": "a/big", "thinking": "high"}, "worker": {"model": "b/small:free"}}
    assert "lily (worker): b/small:free" in p.ppg("doctor")
    p.ppg("models", "--project", "--worker", "c/local", "--role", "lily=d/own")
    config = json.loads(p.read(".pi/powerpuff.json"))
    assert config["limits"]["maxChildCalls"] == 24 and config["tiers"]["worker"]["model"] == "c/local"
    assert "lily (worker): d/own" in p.ppg("doctor")
    p.ppg("models", "--project", "--unset", "lily")
    assert "lily (worker): c/local" in p.ppg("doctor")
    before = p.read(".pi/powerpuff.json")
    for bad in [["--strong", "nope"], ["--role", "lilly=a/b"], ["--unset", "x"], ["--strong"], ["--what", "a/b"]]:
        p.ppg("models", "--project", *bad, expected=1)
    assert p.read(".pi/powerpuff.json") == before
    p.ppg("init", "full")
    assert p.read(".pi/powerpuff.json") == before, "init keeps the project's models"


def test_migrates_v06_projects(p: Project):
    old = {"version": 2, "roles": {"lily": {"model": "x/y", "thinking": "low"}}, "limits": json.loads((ROOT / "templates/pi/powerpuff.json").read_text())["limits"]}
    manifest = "meta version 0.6.0\nmeta mode clean\nmeta harness pi\nmeta girls motoko\ndir kotodute\n"
    for rel, text in {
        ".pi/extensions/powerpuff.ts": "old pointer\n", ".pi/skills/ppg-lily/SKILL.md": "old skill\n", ".pi/powerpuff.json": json.dumps(old),
        "kotodute/lily/task.md": "my task\n", "kotodute/issues.md": "my issues\n", "kotodute/.git/HEAD": "private history\n", "powerpuff/ppg": "old framework\n",
    }.items():
        (p.root / rel).parent.mkdir(parents=True, exist_ok=True)
        (p.root / rel).write_text(text)
        if rel.startswith(".pi"):
            manifest += f"file {rel}\n"
    (p.root / "kotodute/.ppg-manifest").write_text(manifest)
    assert "ppg init" in p.ppg("doctor", expected=1)
    (p.root / ".git/info/exclude").write_text("mine\n# >>> ppg (managed)\n/kotodute/\n# <<< ppg\n")
    p.run("git", "add", "-f", ".pi/powerpuff.json")
    out = p.ppg("init")
    assert "no longer used" in out and "review it before you commit" in out and "git rm --cached" in out
    assert p.read(".git/info/exclude").startswith("mine\n") and "/kotodute/" not in p.read(".git/info/exclude")
    assert not (p.root / "kotodute/.git").exists() and len(list((p.root / "kotodute/archive").glob("ppg-upgrade-*/kotodute/.git/HEAD"))) == 1
    assert not any("archive" in f or f.startswith("powerpuff/") for f in p.files())
    commit(p)
    tree = p.root.parent / "tree"
    p.run("git", "worktree", "add", "-q", "--detach", str(tree))
    p.ppg("init", "--target", str(tree))
    assert p.files() == set(), "worktrees share info/exclude; init there must keep the main checkout's old clone hidden"
    assert not (p.root / ".pi/extensions/powerpuff.ts").exists() and not (p.root / ".pi/skills/ppg-lily/SKILL.md").exists()
    assert len(list((p.root / "kotodute/archive").glob("ppg-upgrade-*/.pi/**/*.*"))) == 2
    assert p.read("kotodute/lily/task.md") == "my task\n" and p.read("kotodute/issues.md") == "my issues\n"
    assert "lily (worker): x/y:low" in p.ppg("doctor"), "chosen models survive; missing full-level files are added"
    (p.root / ".pi/powerpuff.json").write_text('{"version":1,"roles":{"misato":{"model":"custom/model"}}}')
    p.ppg("init")
    assert "roles" not in json.loads(p.read(".pi/powerpuff.json"))
    p.ppg("doctor")


if __name__ == "__main__":
    for name, test in list(globals().items()):
        if name.startswith("test_"):
            with tempfile.TemporaryDirectory(prefix="ppg-test-") as raw:
                test(Project(raw))
    print("RECORD / INIT CONTRACT: PASS")
