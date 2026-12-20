from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

from sentinel.canary import CanaryWatcher, deploy
from sentinel.canary.attribution import IgnoreList, ProcInfo, ProcessSnapshot, trusted_executable
from sentinel.config import Config

LINUX = sys.platform.startswith("linux")
CAT = shutil.which("cat")
CP = shutil.which("cp")


def fanotify_ok() -> bool:
    if not LINUX:
        return False
    try:
        from sentinel.canary.fanotify import FanotifySource
        FanotifySource(lambda *a: None, lambda p: None, permission=True).stop()
        return True
    except Exception:
        return False


needs_fanotify = pytest.mark.skipif(not fanotify_ok(), reason="fanotify needs Linux + root/CAP_SYS_ADMIN")


def wait_rows(db, sql, params=(), n=1, timeout=6.0):
    end = time.time() + timeout
    rows = []
    while time.time() < end:
        rows = db.query(sql, params)
        if len(rows) >= n:
            return rows
        time.sleep(0.05)
    return rows


@pytest.fixture
def wallet(cfg: Config, db, tmp_path: Path) -> str:
    canaries = deploy(cfg, db, tmp_path / "share", ["passwords.xlsx", "wallet_backup.txt", "client_list.docx"])
    return next(c.path for c in canaries if c.path.endswith("wallet_backup.txt"))


def run_watcher(cfg, db, mode):
    w = CanaryWatcher(cfg, db, fanotify_mode=mode)
    w.start()
    time.sleep(0.3)
    return w


# ---- fanotify: quick commands are attributed ------------------------------------
@needs_fanotify
@pytest.mark.skipif(CAT is None, reason="needs cat")
def test_cat_is_attributed_in_permission_mode(cfg: Config, db, wallet: str):
    w = run_watcher(cfg, db, "permission")
    try:
        assert w.mode == "fanotify-permission"
        pids = []
        for _ in range(5):  # every quick read, not just a lucky one
            p = subprocess.run([CAT, wallet], capture_output=True)
            assert p.returncode == 0 and b"WALLET BACKUP" in p.stdout  # access never denied
            time.sleep(0.05)
        rows = wait_rows(db, "SELECT * FROM canary_events WHERE event_type='opened'", n=5)
    finally:
        w.stop()
    assert len(rows) == 5
    for r in rows:
        assert r["process"] == "cat" and r["pid"] and r["username"]
        assert r["exe"] and r["exe"].endswith("cat")
        assert r["attribution"] == "fanotify-permission"
        assert wallet in (r["cmdline"] or "")
    assert len({r["pid"] for r in rows}) == 5  # per-pid debounce keeps each process


@needs_fanotify
@pytest.mark.skipif(CP is None, reason="needs cp")
def test_cp_is_attributed_and_copy_detected(cfg: Config, db, wallet: str, tmp_path: Path):
    w = run_watcher(cfg, db, "permission")
    try:
        subprocess.run([CP, wallet, str(Path(wallet).parent / "loot.txt")], check=True)
        opened = wait_rows(db, "SELECT * FROM canary_events WHERE event_type='opened'")
        copied = wait_rows(db, "SELECT * FROM canary_events WHERE event_type='copy_detected'")
    finally:
        w.stop()
    assert opened and opened[0]["process"] == "cp"
    assert copied


@needs_fanotify
@pytest.mark.skipif(CAT is None, reason="needs cat")
def test_notify_mode_always_records_pid(cfg: Config, db, wallet: str):
    w = run_watcher(cfg, db, "notify")
    try:
        assert w.mode == "fanotify"
        p = subprocess.Popen([CAT, wallet], stdout=subprocess.DEVNULL)
        p.wait()
        rows = wait_rows(db, "SELECT * FROM canary_events WHERE event_type='opened'")
    finally:
        w.stop()
    assert rows and rows[0]["pid"] == p.pid


@needs_fanotify
def test_recreated_canary_is_remarked(cfg: Config, db, wallet: str):
    w = run_watcher(cfg, db, "permission")
    try:
        # Replace the bait with a new inode (as an editor's save would); the old
        # fanotify mark died with the old inode, so the refresh must re-mark it.
        os.unlink(wallet)
        Path(wallet).write_bytes(b"WALLET BACKUP replaced\n")
        w.refresh_canaries()
        db.execute("DELETE FROM canary_events")
        time.sleep(cfg.canary.debounce_seconds + 0.1)
        subprocess.run([CAT, wallet], capture_output=True, check=True)
        rows = wait_rows(db, "SELECT * FROM canary_events WHERE event_type='opened' AND process='cat'")
    finally:
        w.stop()
    assert rows


@pytest.mark.skipif(not LINUX, reason="fanotify exists only on Linux; elsewhere the watcher never tries it")
def test_falls_back_when_fanotify_unavailable(cfg: Config, db, wallet: str, monkeypatch):
    from sentinel.canary import fanotify

    def boom(*a, **k):
        raise fanotify.FanotifyUnavailable("simulated: not root")

    monkeypatch.setattr(fanotify, "FanotifySource", boom)
    w = CanaryWatcher(cfg, db, fanotify_mode="permission")
    w.start()
    try:
        assert w.mode in ("inotify", "poll") and "simulated" in w.fanotify_error
    finally:
        w.stop()


@pytest.mark.skipif(not LINUX, reason="inotify")
def test_inotify_mode_still_logs_quick_reads(cfg: Config, db, wallet: str):
    w = run_watcher(cfg, db, "off")
    try:
        assert w.mode == "inotify"
        subprocess.run([CAT, wallet], capture_output=True, check=True)
        rows = wait_rows(db, "SELECT * FROM canary_events WHERE event_type='opened'")
    finally:
        w.stop()
    assert rows  # logged; attribution is best effort in this mode
    assert rows[0]["attribution"] in ("open-files", "snapshot-cmdline", "none")


# ---- snapshot -------------------------------------------------------------------
def test_snapshot_resolves_exited_pid_and_cmdline(tmp_path: Path):
    target = str(tmp_path / "wallet_backup.txt")
    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(1.5)", target])
    snap = ProcessSnapshot(interval=0.1)
    snap.refresh()
    p.wait()
    got = snap.get(p.pid)
    assert got and got.method == "snapshot" and target in got.cmdline
    # The watcher's needles: full path first, then the bare name. The full path is unique to this test
    # (other processes on the machine, e.g. a second test run, may mention a "wallet_backup.txt" too).
    hit = snap.by_cmdline([target, "wallet_backup.txt"], exclude=set())
    assert hit and hit.pid == p.pid and hit.method == "snapshot-cmdline"
    assert snap.by_cmdline(["nothing-matches-this"], exclude=set()) is None


# ---- ignore list ----------------------------------------------------------------
def test_ignore_list_by_trusted_name(monkeypatch):
    from sentinel.canary import attribution
    il = IgnoreList(["updatedb", "/opt/backup/bin/agent"])
    monkeypatch.setattr(attribution, "trusted_executable", lambda exe: exe == "/usr/bin/updatedb")
    ok, note = il.check(ProcInfo(pid=1, name="updatedb", exe="/usr/bin/updatedb"))
    assert ok and "ignored" in note
    spoof, note = il.check(ProcInfo(pid=2, name="updatedb", exe="/home/eve/updatedb"))
    assert not spoof and "not a trusted system binary" in note
    assert il.check(ProcInfo(pid=3, name="agent", exe="/opt/backup/bin/agent"))[0]
    assert not il.check(ProcInfo(pid=4, name="cat", exe="/usr/bin/cat"))[0]
    assert not il.check(ProcInfo())[0]


@pytest.mark.skipif(not hasattr(os, "geteuid"), reason="POSIX")
def test_trusted_executable_checks_owner_and_mode(tmp_path: Path):
    if CAT:
        real = os.path.realpath(CAT)
        st = os.stat(real)
        assert trusted_executable(real) == (st.st_uid == 0 and not st.st_mode & 0o022)
    fake = tmp_path / "updatedb"
    fake.write_bytes(b"#!/bin/sh\n")
    os.chmod(fake, 0o777)
    assert not trusted_executable(str(fake))  # world-writable
    assert not trusted_executable(None) and not trusted_executable("/no/such/file")


@needs_fanotify
@pytest.mark.skipif(CAT is None, reason="needs cat")
def test_ignored_process_is_suppressed_but_kept(cfg: Config, db, wallet: str):
    if not trusted_executable(os.path.realpath(CAT)):
        pytest.skip("cat is not a root-owned system binary here")
    cfg.canary.ignore_processes = ["cat"]
    w = run_watcher(cfg, db, "permission")
    try:
        subprocess.run([CAT, wallet], capture_output=True, check=True)
        rows = wait_rows(db, "SELECT * FROM canary_events WHERE event_type='opened'")
    finally:
        w.stop()
    assert rows and rows[0]["suppressed"] == 1


@needs_fanotify
@pytest.mark.skipif(CAT is None or not hasattr(os, "chown"), reason="needs cat + chown")
def test_spoofed_ignored_name_still_alerts(cfg: Config, db, wallet: str, tmp_path: Path):
    bindir = tmp_path / "evil"
    bindir.mkdir()
    fake = bindir / "updatedb"
    shutil.copy2(os.path.realpath(CAT), fake)
    os.chown(fake, 65534, 65534)  # not root-owned, as an attacker's binary would be
    cfg.canary.ignore_processes = ["updatedb"]
    w = run_watcher(cfg, db, "permission")
    try:
        subprocess.run([str(fake), wallet], capture_output=True, check=True)
        rows = wait_rows(db, "SELECT * FROM canary_events WHERE event_type='opened'")
    finally:
        w.stop()
    assert rows and rows[0]["process"] == "updatedb" and rows[0]["suppressed"] == 0
    assert "not a trusted system binary" in rows[0]["details"]


def test_suppressed_events_not_counted_as_alerts(cfg: Config, db, wallet: str):
    from fastapi.testclient import TestClient
    from sentinel.dashboard.app import create_app
    from tests.test_dashboard import login
    from sentinel.dashboard.reports import build_canary_report
    canary = db.active_canaries()[0]
    w = CanaryWatcher(cfg, db, attribute_processes=False)
    w.ignore = IgnoreList(["/usr/bin/indexer"])
    w.record(canary, canary["path"], "opened", who=ProcInfo(pid=10, name="indexer", exe="/usr/bin/indexer"))
    w.record(canary, canary["path"], "opened", who=ProcInfo(pid=11, name="bash", exe="/bin/bash"))
    rep = build_canary_report(db)
    assert dict(rep.summary)["Alerts"] == 1 and dict(rep.summary)["Ignored (indexers/backups)"] == 1
    client = login(TestClient(create_app(cfg, db), base_url="http://127.0.0.1"), cfg, db)
    html = client.get("/canary").text
    assert "bash" in html and "/usr/bin/indexer" not in html and "Show them" in html
    assert "/usr/bin/indexer" in client.get("/canary?suppressed=true").text


def test_snapshot_prefers_the_process_naming_the_full_canary_path(tmp_path: Path):
    """Two processes mention the canary's file name; only one names its full path. Attribution must not
    pick whichever the process table lists first (it did: the result depended on dict order)."""
    target = str(tmp_path / "canary" / "wallet_backup.txt")
    decoy_path = str(tmp_path / "elsewhere" / "wallet_backup.txt")
    procs = [subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)", a]) for a in (decoy_path, target)]
    try:
        snap = ProcessSnapshot(interval=0.1)
        snap.refresh()
        for order in (procs, procs[::-1]):  # whichever comes first in the snapshot, the answer is the same
            with snap._lock:
                snap._procs = {p.pid: snap._procs[p.pid] for p in order} | {
                    k: v for k, v in snap._procs.items() if k not in {p.pid for p in procs}}
            hit = snap.by_cmdline([target, "wallet_backup.txt"], exclude=set())
            assert hit and hit.pid == procs[1].pid
        # with only the bare name to go on, either is a fair answer, but one of them is found
        assert snap.by_cmdline(["wallet_backup.txt"], exclude=set()).pid in {p.pid for p in procs}
    finally:
        for p in procs:
            p.kill()
            p.wait()
