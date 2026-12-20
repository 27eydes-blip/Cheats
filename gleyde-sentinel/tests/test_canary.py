from __future__ import annotations

import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

import pytest

from sentinel.canary import CanaryError, CanaryWatcher, deploy
from sentinel.config import Config
from sentinel.core import run_scan

LINUX = sys.platform.startswith("linux")
# The decoy names used before office types existed; still supported through [canary] bait_files.
LEGACY = ["passwords.xlsx", "wallet_backup.txt", "client_list.docx"]


def wait_for(db, sql: str, params=(), timeout: float = 6.0):
    end = time.time() + timeout
    while time.time() < end:
        rows = db.query(sql, params)
        if rows:
            return rows
        time.sleep(0.1)
    return db.query(sql, params)


@pytest.fixture
def bait_dir(tmp_path: Path) -> Path:
    return tmp_path / "share"


def test_deploy_creates_three_baits_with_unique_tokens(cfg: Config, db, bait_dir: Path):
    canaries = deploy(cfg, db, bait_dir, LEGACY)
    names = sorted(Path(c.path).name for c in canaries)
    assert names == ["client_list.docx", "passwords.xlsx", "wallet_backup.txt"]
    tokens = {c.token for c in canaries}
    assert len(tokens) == 3
    for c in canaries:
        raw = Path(c.path).read_bytes()
        assert c.token.encode() in raw  # token visible in raw bytes (ZIP_STORED)
    assert len(db.active_canaries()) == 3


def test_office_baits_are_valid_zip_documents(cfg: Config, db, bait_dir: Path):
    canaries = {Path(c.path).name: c for c in deploy(cfg, db, bait_dir, LEGACY)}
    with zipfile.ZipFile(canaries["passwords.xlsx"].path) as zf:
        assert zf.testzip() is None
        assert "xl/worksheets/sheet1.xml" in zf.namelist()
    with zipfile.ZipFile(canaries["client_list.docx"].path) as zf:
        assert "word/document.xml" in zf.namelist()
        assert b".example" in zf.read("word/document.xml")  # fake reserved-TLD data only


def test_deploy_never_overwrites(cfg: Config, db, bait_dir: Path):
    bait_dir.mkdir()
    (bait_dir / "passwords.xlsx").write_text("real file")
    with pytest.raises(CanaryError):
        deploy(cfg, db, bait_dir, LEGACY)
    assert (bait_dir / "passwords.xlsx").read_text() == "real file"
    assert db.active_canaries() == []


def test_scanner_never_opens_canaries(cfg: Config, db, bait_dir: Path):
    deploy(cfg, db, bait_dir)
    (bait_dir / "other.txt").write_text("hello")
    summary = run_scan(cfg, db, bait_dir)
    assert [Path(r.path).name for r in summary.results] == ["other.txt"]


def test_record_logs_silently_to_db_and_jsonl(cfg: Config, db, bait_dir: Path, capsys):
    c = deploy(cfg, db, bait_dir)[0]
    w = CanaryWatcher(cfg, db, attribute_processes=False)
    canary = db.active_canaries()[0]
    assert w.record(canary, c.path, "opened")
    assert not w.record(canary, c.path, "opened")  # debounced
    rows = db.query("SELECT * FROM canary_events")
    assert len(rows) == 1 and rows[0]["event_type"] == "opened" and rows[0]["occurred_at"]
    log = cfg.canary_log_path.read_text().splitlines()
    assert len(log) == 1 and c.token in log[0]
    out = capsys.readouterr()
    assert out.out == "" and out.err == ""  # nothing visible


@pytest.mark.skipif(not LINUX, reason="open/read events need inotify")
def test_watcher_detects_read_with_process_attribution(cfg: Config, db, bait_dir: Path, capsys):
    canaries = deploy(cfg, db, bait_dir, LEGACY)
    target = next(c for c in canaries if c.path.endswith("wallet_backup.txt"))
    w = CanaryWatcher(cfg, db)
    w.start()
    try:
        time.sleep(0.3)
        # A separate process opens the bait and holds it briefly, like a snooping tool would.
        reader = subprocess.Popen([
            sys.executable, "-c",
            "import sys,time; f=open(sys.argv[1],'rb'); f.read(); time.sleep(1.5); f.close()",
            target.path,
        ])
        rows = wait_for(db, "SELECT * FROM canary_events WHERE event_type='opened' AND path=?",
                        (target.path,))
        reader.wait(timeout=10)
        closed = wait_for(db, "SELECT * FROM canary_events WHERE event_type='read_closed'")
    finally:
        w.stop()
    assert rows, "open event not logged"
    ev = rows[0]
    assert ev["token"] == target.token
    assert ev["pid"] == reader.pid
    assert ev["process"] and "python" in ev["process"].lower()
    assert ev["username"]
    assert closed
    out = capsys.readouterr()
    assert out.out == "" and out.err == ""


@pytest.mark.skipif(not LINUX, reason="inotify")
def test_watcher_detects_copy_and_delete(cfg: Config, db, bait_dir: Path):
    canaries = deploy(cfg, db, bait_dir, LEGACY)
    target = next(c for c in canaries if c.path.endswith("passwords.xlsx"))
    w = CanaryWatcher(cfg, db, attribute_processes=False)
    w.start()
    try:
        time.sleep(0.3)
        copy = bait_dir / "loot.xlsx"
        shutil.copyfile(target.path, copy)
        copies = wait_for(db, "SELECT * FROM canary_events WHERE event_type='copy_detected'")
        Path(target.path).unlink()
        deleted = wait_for(db, "SELECT * FROM canary_events WHERE event_type='deleted'")
    finally:
        w.stop()
    assert copies and copies[0]["token"] == target.token and copies[0]["path"] == str(copy)
    assert deleted and deleted[0]["path"] == target.path


def test_watcher_ignores_unrelated_files(cfg: Config, db, bait_dir: Path):
    deploy(cfg, db, bait_dir)
    w = CanaryWatcher(cfg, db, attribute_processes=False)
    w.start()
    try:
        time.sleep(0.3)
        (bait_dir / "notes.txt").write_text("unrelated")
        (bait_dir / "notes.txt").read_text()
        time.sleep(1.0)
    finally:
        w.stop()
    assert db.query("SELECT * FROM canary_events") == []


def test_replayed_modify_events_are_ignored_off_linux(cfg: Config, db, bait_dir: Path, monkeypatch):
    """macOS FSEvents can replay the writes that created a canary right after the watcher
    starts. An event for an unchanged canary is dropped there; a real write still counts."""
    from watchdog.events import FileModifiedEvent

    deploy(cfg, db, bait_dir)
    w = CanaryWatcher(cfg, db, attribute_processes=False)
    monkeypatch.setattr("sys.platform", "darwin")
    path = next(iter(w._by_path))
    w.handle(FileModifiedEvent(path))
    assert db.query("SELECT * FROM canary_events") == []
    with open(path, "ab") as fh:
        fh.write(b"tampered")
    w.handle(FileModifiedEvent(path))
    rows = db.query("SELECT event_type FROM canary_events")
    assert [r["event_type"] for r in rows] == ["modified"]
