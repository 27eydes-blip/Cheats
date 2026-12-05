"""Phase 3D item 4: the installers' layout is the update layout.

The installer puts the bundle in <root> (the "base" release). `update apply` unpacks a verified release into
<root>/releases/<version>/ and writes <root>/current; the base executable (started by the launcher, PATH and
the services) hands each run to the release the pointer names. Rollback can return to the base."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from sentinel import update as U
from sentinel.config import Config
from sentinel.db import Database

from tests.test_update_3c import NOW, TAG, URL, Server, tarball

EXE = "sentinel.exe" if sys.platform.startswith("win") else "sentinel"


@pytest.fixture
def bundle(tmp_path, monkeypatch):
    """A fake installed bundle: <root>/sentinel is the running (frozen) executable."""
    root = tmp_path / "opt" / "gleyde-sentinel"
    root.mkdir(parents=True)
    (root / EXE).write_bytes(b"base")
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "executable", str(root / EXE))
    monkeypatch.delenv("GLEYDE_NO_DISPATCH", raising=False)
    cfg = Config(data_dir=tmp_path / "state")
    cfg.ensure_dirs()
    cfg.update.manifest_url = URL
    return cfg, root, Database(cfg.db_path)


def kw(key):
    return {"keys": [key.public_key()], "now": NOW, "current": "0.1.0", "tag": TAG}


def test_bundle_root_needs_no_config(bundle):
    cfg, root, _ = bundle
    assert cfg.update.install_dir == "" and U.bundle_root() == root.resolve()
    assert U._install_dir(cfg) == root.resolve()


def test_apply_dispatch_and_rollback_to_the_base(bundle):
    cfg, root, db = bundle
    key = Ed25519PrivateKey.generate()
    srv = Server(key, artifact=tarball({f"gleyde-sentinel/{EXE}": b"new"}))
    assert U.dispatch_target() is None  # nothing applied yet: the base runs itself
    res = U.apply(cfg, fetch=srv, db=db, **kw(key))
    assert res.previous == "0.1.0"
    new = root.resolve() / "releases" / "0.2.0" / EXE
    assert new.read_bytes() == b"new"
    assert U.dispatch_target() == new and U.release_exe(cfg) == new
    # the release itself never dispatches again
    assert U.dispatch_target(str(new)) is None
    # rollback to the release the installer put there
    assert U.rollback(cfg, db=db) == "0.1.0"
    assert Path((root / "current").read_text().strip()) == root.resolve()
    assert U.dispatch_target() is None and U.release_exe(cfg) == root.resolve() / EXE
    # and forward again (the release folder is still there)
    assert U.rollback(cfg, db=db) == "0.2.0" and U.dispatch_target() == new


def test_dispatch_follows_only_folders_under_releases(bundle, tmp_path):
    cfg, root, _ = bundle
    evil = tmp_path / "evil"
    evil.mkdir()
    (evil / EXE).write_bytes(b"x")
    (root / "current").write_text(str(evil) + "\n")
    assert U.dispatch_target() is None
    (root / "releases" / "9.9.9").mkdir(parents=True)
    (root / "current").write_text(str(root / "releases" / "9.9.9" / ".." / ".." / ".." / "evil"))
    assert U.dispatch_target() is None
    (root / "current").write_text(str(root / "releases" / "9.9.9"))
    assert U.dispatch_target() is None  # no executable in it


def test_no_dispatch_flag_and_unfrozen(bundle, monkeypatch):
    cfg, root, _ = bundle
    (root / "releases" / "0.2.0").mkdir(parents=True)
    (root / "releases" / "0.2.0" / EXE).write_bytes(b"x")
    (root / "current").write_text(str(root / "releases" / "0.2.0"))
    assert U.dispatch_target() is not None
    monkeypatch.setenv("GLEYDE_NO_DISPATCH", "1")
    assert U.dispatch_target() is None
    monkeypatch.delenv("GLEYDE_NO_DISPATCH")
    monkeypatch.setattr(sys, "frozen", False)
    assert U.dispatch_target() is None


def test_service_reinstall_restarts_installed_kinds(cfg, monkeypatch, capsys):
    import argparse

    from sentinel import cli, doctor, service

    calls = []
    monkeypatch.setattr(doctor, "_service_installed", lambda c, k: (k in ("canary", "files"), ""))
    monkeypatch.setattr(service, "uninstall", lambda plan, runner=None: calls.append(("un", plan.kind)))
    monkeypatch.setattr(service, "install", lambda plan, runner=None: calls.append(("in", plan.kind)))
    args = argparse.Namespace(system=False, user=True, configured=False)
    assert cli.cmd_service_reinstall(cfg, args) == 0
    assert calls == [("un", "canary"), ("in", "canary"), ("un", "files"), ("in", "files")]
    calls.clear()
    args.configured = True
    assert cli.cmd_service_reinstall(cfg, args) == 0
    assert [k for op, k in calls if op == "in"] == ["canary", "scheduler", "files"]
