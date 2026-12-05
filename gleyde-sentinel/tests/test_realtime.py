"""Item 6: real-time scanning (sentinel watch-files)."""
from __future__ import annotations

import os
import sys
import threading
import time
from pathlib import Path

import pytest

from sentinel import cli
from sentinel.canary import health
from sentinel.canary.health import DOWN, NOT_DEPLOYED, UP, file_watcher_health
from sentinel.config import Config
from sentinel.db import Database
from sentinel.quarantine import QuarantineVault
from sentinel.realtime import FileWatcher
from sentinel.scanner.checks import EICAR
from sentinel.service import build_plan


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


@pytest.fixture
def watched(tmp_path: Path) -> Path:
    d = tmp_path / "watched"
    d.mkdir()
    return d


def make(cfg: Config, db: Database, root: Path, clock: Clock | None = None, **rt) -> FileWatcher:
    cfg.scanner.yara_enabled = False  # fast; the engine itself is tested elsewhere
    cfg.scanner.workers = 0
    for k, v in rt.items():
        setattr(cfg.realtime, k, v)
    return FileWatcher(cfg, db, [root], clock=clock or time.monotonic, fanotify="off")


def settle(w: FileWatcher, clock: Clock, rounds: int = 2) -> list:
    out = []
    for _ in range(rounds):
        clock.t += w.rc.settle_delay + 0.01
        out += w.drain()
    return out


# ---- settling and debouncing --------------------------------------------------------
def test_file_is_scanned_once_it_settles(cfg: Config, db: Database, watched: Path):
    clock = Clock()
    w = make(cfg, db, watched, clock, settle_delay=2.0)
    f = watched / "a.txt"
    f.write_text("hello")
    for _ in range(20):
        w.notify(str(f))  # debounced: one pending entry
    assert len(w._pending) == 1
    assert w.drain() == []  # too early
    clock.t += 2.1
    assert w.drain() == []  # first look records size/mtime
    clock.t += 2.1
    res = w.drain()
    assert [r.path for r in res] == [str(f)] and w.stats.scanned == 1


def test_file_still_being_written_waits(cfg: Config, db: Database, watched: Path):
    clock = Clock()
    w = make(cfg, db, watched, clock, settle_delay=1.0)
    f = watched / "download.bin"
    f.write_bytes(b"x" * 10)
    w.notify(str(f))
    clock.t += 1.1
    w.drain()
    f.write_bytes(b"x" * 20)  # grew without a new event (e.g. missed): still not ready
    clock.t += 1.1
    assert w.drain() == []
    clock.t += 1.1
    assert len(w.drain()) == 1


def test_deleted_before_settling_is_dropped(cfg: Config, db: Database, watched: Path):
    clock = Clock()
    w = make(cfg, db, watched, clock)
    f = watched / "tmp.part"
    f.write_text("x")
    w.notify(str(f))
    f.unlink()
    assert settle(w, clock) == [] and not w._pending


# ---- filtering ------------------------------------------------------------------------
def test_ignored_paths(cfg: Config, db: Database, watched: Path, tmp_path: Path):
    from sentinel.canary.deploy import deploy

    cfg.data_dir = watched / ".sentinel"  # data dir inside the watched tree
    cfg.ensure_dirs()
    db2 = Database(cfg.db_path)
    try:
        canary = deploy(cfg, db2, watched / "bait")[0]
        extra = watched / "build"
        extra.mkdir()
        w = make(cfg, db2, watched, Clock(), ignore_paths=[str(extra)])
        for p in (cfg.db_path, cfg.quarantine_dir / "x.vault", cfg.data_dir / "scan_cache.db",
                  Path(canary.path), extra / "out.o", tmp_path / "elsewhere.txt"):
            assert w.ignored(str(p)), p
        assert not w.ignored(str(watched / "bait" / "new.txt"))
        assert not w.ignored(str(watched / "doc.txt"))
    finally:
        db2.close()


# ---- backpressure -----------------------------------------------------------------------
def test_overflow_drops_events_and_rescans_the_root(cfg: Config, db: Database, watched: Path):
    clock = Clock()
    w = make(cfg, db, watched, clock, max_pending=3, settle_delay=0.5)
    for i in range(10):
        (watched / f"f{i}.txt").write_text(str(i))
        w.notify(str(watched / f"f{i}.txt"))
    assert len(w._pending) == 3 and w.stats.dropped == 7
    res = settle(w, clock, rounds=3)
    assert sorted(Path(r.path).name for r in res) == sorted(f"f{i}.txt" for i in range(10))
    assert w.stats.rescans == 1


def test_directory_moved_in_is_walked(cfg: Config, db: Database, watched: Path):
    clock = Clock()
    w = make(cfg, db, watched, clock)
    d = watched / "unpacked"
    (d / "sub").mkdir(parents=True)
    (d / "a.txt").write_text("a")
    (d / "sub" / "b.txt").write_text("b")
    w.notify(str(d), is_dir=True)
    assert sorted(Path(r.path).name for r in w.drain()) == ["a.txt", "b.txt"]


# ---- quarantine and loop safety --------------------------------------------------------
def test_quarantine_does_not_rescan_its_own_placeholder(cfg: Config, db: Database, watched: Path):
    clock = Clock()
    w = make(cfg, db, watched, clock)
    f = watched / "test.com"
    f.write_bytes(EICAR)
    w.notify(str(f))
    settle(w, clock)
    assert w.stats.quarantined == 1
    assert f.exists() and EICAR not in f.read_bytes()  # placeholder
    for _ in range(3):  # the placeholder write produces events
        w.notify(str(f))
        settle(w, clock)
    assert w.stats.quarantined == 1 and w.stats.suppressed >= 1 and w.stats.scanned == 1
    f.write_bytes(EICAR + b" again")  # new content at the same path is scanned
    w.notify(str(f))
    settle(w, clock)
    assert w.stats.quarantined == 2


def test_restored_file_is_not_quarantined_again(cfg: Config, db: Database, watched: Path):
    clock = Clock()
    w = make(cfg, db, watched, clock)
    f = watched / "test.com"
    f.write_bytes(EICAR)
    w.notify(str(f))
    settle(w, clock)
    qid = db.query_one("SELECT id FROM quarantine")["id"]
    QuarantineVault(cfg, db).restore(qid)
    w.notify(str(f))
    res = settle(w, clock)
    assert res and res[0].score == 100
    assert w.stats.quarantined == 1 and f.read_bytes() == EICAR
    assert any("restored by the user" in n for n in w.stats.notices)


def test_no_quarantine_mode_and_clean_results_not_stored(cfg: Config, db: Database, watched: Path):
    clock = Clock()
    cfg.scanner.yara_enabled = False
    cfg.realtime.settle_delay = 1.0
    w = FileWatcher(cfg, db, [watched], quarantine=False, clock=clock, fanotify="off")
    (watched / "test.com").write_bytes(EICAR)
    (watched / "clean.txt").write_text("hello")
    for n in ("test.com", "clean.txt"):
        w.notify(str(watched / n))
    settle(w, clock)
    assert w.stats.quarantined == 0 and w.stats.flagged == 1 and w.stats.scanned == 2
    rows = db.query("SELECT path FROM scan_results")
    assert [Path(r["path"]).name for r in rows] == ["test.com"]
    scan = db.query_one("SELECT * FROM scans")
    assert scan["target"].startswith("real-time:") and scan["files_scanned"] == 2


def test_scan_loop_survives_errors(cfg: Config, db: Database, watched: Path, monkeypatch):
    w = make(cfg, db, watched, settle_delay=0.0)
    calls = {"n": 0}
    real = w.drain

    def flaky(now=None):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("boom")
        return real(now)

    monkeypatch.setattr(w, "drain", flaky)
    t = threading.Thread(target=w._scan_loop, daemon=True)
    t.start()
    try:
        deadline = time.time() + 5
        while calls["n"] < 3 and time.time() < deadline:
            w._wake.set()
            time.sleep(0.05)
    finally:
        w._stop.set()
        w._wake.set()
        t.join(5)
    assert calls["n"] >= 3 and w.stats.errors >= 1 and "boom" in w.stats.last_error


# ---- live, with watchdog ----------------------------------------------------------------
def test_live_watch_quarantines_and_beats(cfg: Config, db: Database, watched: Path):
    cfg.realtime.settle_delay = 0.2
    cfg.realtime.heartbeat_interval = 0.2
    w = make(cfg, db, watched, settle_delay=0.2, heartbeat_interval=0.2)
    w.start()
    try:
        time.sleep(0.3)
        (watched / "sub").mkdir()
        f = watched / "sub" / "dropper.com"
        f.write_bytes(EICAR)
        (watched / "fine.txt").write_text("fine")
        deadline = time.time() + 15
        while w.stats.quarantined < 1 and time.time() < deadline:
            time.sleep(0.1)
        assert w.stats.quarantined == 1, w.stats
        assert file_watcher_health(cfg, db).state == UP
    finally:
        w.stop()
    h = file_watcher_health(cfg, db)
    assert h.state == NOT_DEPLOYED and "stopped" in h.message  # not configured: stopping by hand is fine
    cfg.realtime.paths = [str(watched)]
    assert file_watcher_health(cfg, db).state == DOWN  # configured to run: stopped is DOWN


@pytest.mark.skipif(not sys.platform.startswith("linux") or os.geteuid() != 0, reason="fanotify needs Linux root")
def test_fanotify_mount_source(tmp_path: Path):
    from sentinel.realtime import MountWriteSource

    seen: list[str] = []
    try:
        src = MountWriteSource(seen.append, [str(tmp_path)])
    except OSError as exc:
        pytest.skip(f"fanotify unavailable here: {exc}")
    src.start()
    try:
        f = tmp_path / "written.txt"
        sub = __import__("subprocess")
        sub.run([sys.executable, "-c", f"open({str(f)!r}, 'w').write('x')"], check=True)  # another pid
        deadline = time.time() + 5
        while str(f) not in seen and time.time() < deadline:
            time.sleep(0.05)
    finally:
        src.stop()
    assert str(f) in seen


# ---- health, CLI, service ---------------------------------------------------------------
def test_file_watcher_health_states(cfg: Config, db: Database):
    assert file_watcher_health(cfg, db).state == NOT_DEPLOYED
    cfg.realtime.paths = ["/somewhere"]
    assert file_watcher_health(cfg, db).state == DOWN
    health.beat(db, 1, "watchdog", "now", name=health.FILE_WATCHER)
    h = file_watcher_health(cfg, db)
    assert h.state == UP and h.label == "FILE WATCHER UP"
    stale = file_watcher_health(cfg, db, now=time.time() + cfg.realtime.heartbeat_stale_after + 5)
    assert stale.state == DOWN and stale.label == "FILE WATCHER DOWN" and "not running or is stuck" in stale.message
    # the canary watcher's own heartbeat row is separate
    assert db.query_one("SELECT COUNT(*) AS n FROM heartbeats WHERE name=?", (health.HEARTBEAT_NAME,))["n"] == 0


def test_cli_status_reports_file_watcher_down(cfg: Config, db: Database, tmp_path: Path, capsys):
    cfgfile = tmp_path / "s.toml"
    cfgfile.write_text(f'data_dir = "{Path(cfg.data_dir).as_posix()}"\n[realtime]\npaths = ["{Path(tmp_path).as_posix()}"]\n')
    assert cli.main(["--config", str(cfgfile), "service", "status"]) == cli.EXIT_WATCHER_DOWN
    assert "FILE WATCHER DOWN" in capsys.readouterr().out


def test_cli_watch_files_needs_paths(cfg: Config, tmp_path: Path, capsys):
    cfgfile = tmp_path / "s.toml"
    cfgfile.write_text(f'data_dir = "{Path(cfg.data_dir).as_posix()}"\n')
    assert cli.main(["--config", str(cfgfile), "watch-files"]) == cli.EXIT_ERROR
    assert "nothing to watch" in capsys.readouterr().err


@pytest.mark.parametrize("platform", ["linux", "macos", "windows"])
def test_second_service_plan(platform: str, tmp_path: Path):
    canary = build_plan(None, tmp_path, platform=platform, system=True, python="/usr/bin/python3",
                        workdir="/srv", home=tmp_path)
    files = build_plan(None, tmp_path, platform=platform, system=True, python="/usr/bin/python3",
                       workdir="/srv", home=tmp_path, kind="files", watch_paths=["/home/a/Downloads"])
    assert set(canary.files).isdisjoint(files.files)  # separate unit / plist / task
    blob = b"".join(files.files.values())
    text = blob.decode("utf-16") if platform == "windows" else blob.decode()
    assert "watch-files" in text and "/home/a/Downloads" in text
    assert "canary" not in " ".join(" ".join(c) for c in files.install_commands).lower()
