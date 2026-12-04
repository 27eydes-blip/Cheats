"""Phase 2B item 1: scheduled scans."""
from __future__ import annotations

import os
import time
from datetime import datetime
from pathlib import Path

import pytest

from sentinel import cli
from sentinel import schedule as S
from sentinel.canary.health import DOWN, NOT_DEPLOYED, UP, scheduler_health
from sentinel.config import Config
from sentinel.db import Database
from sentinel.scanner.checks import EICAR
from sentinel.service import build_plan


def ts(text: str) -> float:
    return time.mktime(datetime.strptime(text, "%Y-%m-%d %H:%M").timetuple())


def local(t: float) -> str:
    return datetime.fromtimestamp(t).strftime("%Y-%m-%d %H:%M")


class Clock:
    def __init__(self, start: str) -> None:
        self.t = ts(start)

    def __call__(self) -> float:
        return self.t


# ---- timing specs --------------------------------------------------------------------
@pytest.mark.parametrize("expr,after,expected", [
    ("30 2 * * *", "2026-03-10 01:00", "2026-03-10 02:30"),
    ("30 2 * * *", "2026-03-10 02:30", "2026-03-11 02:30"),  # strictly after
    ("*/15 * * * *", "2026-03-10 10:16", "2026-03-10 10:30"),
    ("0 9 * * mon-fri", "2026-03-13 10:00", "2026-03-16 09:00"),  # Fri -> Mon
    ("0 9 * * 7", "2026-03-10 10:00", "2026-03-15 09:00"),  # 7 = Sunday
    ("0 0 29 2 *", "2026-03-01 00:00", "2028-02-29 00:00"),
    ("0 3 1 * sun", "2026-03-02 00:00", "2026-03-08 03:00"),  # dom OR dow when both restricted
    ("15 4 * jan,jul *", "2026-03-01 00:00", "2026-07-01 04:15"),
])
def test_cron_next(expr: str, after: str, expected: str):
    assert local(S.Cron.parse(expr).next_after(ts(after))) == expected


@pytest.mark.parametrize("bad", ["", "* * * *", "60 * * * *", "* 24 * * *", "* * 0 * *", "*/0 * * * *",
                                 "x * * * *", "5-1 * * * *"])
def test_cron_rejects(bad: str):
    with pytest.raises(S.ScheduleError):
        S.Cron.parse(bad)


def test_make_spec_forms():
    assert S.make_spec(daily="02:30") == "cron:30 2 * * *"
    assert S.make_spec(daily="02:30,14:30") == "cron:30 2,14 * * *"
    spec = S.make_spec(daily="02:30,14:45")  # not a cross product: 02:45 and 14:30 must NOT fire
    t, fired = ts("2026-03-10 00:00"), []
    for _ in range(4):
        t = S.next_due(spec, t, 0)
        fired.append(local(t)[-5:])
    assert fired == ["02:30", "14:45", "02:30", "14:45"]
    assert S.make_spec(weekly="mon,thu@02:30") == "cron:30 2 * * 1,4"
    assert S.make_spec(every="6h") == "every:21600"
    assert S.describe("every:21600") == "every 6h"
    for bad in [dict(daily="25:00"), dict(weekly="mon"), dict(weekly="moon@01:00"), dict(every="1m"),
                dict(every="6x"), dict(), dict(daily="02:00", every="1h")]:
        with pytest.raises(S.ScheduleError):
            S.make_spec(**bad)


def test_interval_is_anchored():
    anchor = ts("2026-03-10 10:07")
    assert local(S.next_due("every:3600", anchor, anchor)) == "2026-03-10 11:07"
    assert local(S.next_due("every:3600", ts("2026-03-10 15:30"), anchor)) == "2026-03-10 16:07"


# ---- scheduler -----------------------------------------------------------------------
class FakeRunner:
    def __init__(self, outcome: S.RunOutcome | Exception | None = None) -> None:
        self.calls: list[tuple[str, str]] = []
        self.outcome = outcome or S.RunOutcome(S.OK, files=3)

    def __call__(self, cfg, db, target, profile):
        self.calls.append((target, profile))
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


def sched(cfg: Config, db: Database, clock: Clock, runner=None) -> S.Scheduler:
    return S.Scheduler(cfg, db, clock=clock, runner=runner or FakeRunner())


def test_runs_when_due_and_only_then(cfg: Config, db: Database, tmp_path: Path):
    clock = Clock("2026-03-10 01:00")
    runner = FakeRunner()
    s = sched(cfg, db, clock, runner)
    s.add("nightly", str(tmp_path), S.make_spec(daily="02:30"), "full")
    assert s.tick() == [] and runner.calls == []
    clock.t = ts("2026-03-10 02:30") + 5
    [run] = s.tick()
    assert run["status"] == S.OK and run["trigger"] == "scheduled" and run["files_scanned"] == 3
    assert runner.calls == [(str(tmp_path.resolve()), "full")]
    assert s.tick() == []  # not again until tomorrow
    assert local(s.get("nightly")["next_due_epoch"]) == "2026-03-11 02:30"


def test_missed_runs_run_once_on_wake(cfg: Config, db: Database, tmp_path: Path):
    clock = Clock("2026-03-10 01:00")
    runner = FakeRunner()
    s = sched(cfg, db, clock, runner)
    s.add("hourly", str(tmp_path), S.make_spec(every="1h"))
    clock.t += 3 * 86400 + 600  # asleep for three days: due 02:00 day 0 ... 01:00 day 3 = 72 occurrences
    runs = s.tick()
    assert len(runs) == 1 and len(runner.calls) == 1
    r = runs[0]
    assert r["trigger"] == "missed" and r["missed_count"] == 72 and "ran once on wake" in r["message"]
    assert s.tick() == []  # no backlog
    assert s.get("hourly")["next_due_epoch"] > clock.t


def test_missed_runs_can_be_recorded_without_running(cfg: Config, db: Database, tmp_path: Path):
    cfg.schedule.run_missed = False
    clock = Clock("2026-03-10 01:00")
    runner = FakeRunner()
    s = sched(cfg, db, clock, runner)
    s.add("daily", str(tmp_path), S.make_spec(daily="02:00"))
    clock.t = ts("2026-03-12 09:00")
    [r] = s.tick()
    assert r["status"] == S.MISSED and r["missed_count"] == 3 and runner.calls == []


def test_slightly_late_is_not_missed(cfg: Config, db: Database, tmp_path: Path):
    clock = Clock("2026-03-10 01:00")
    s = sched(cfg, db, clock)
    s.add("d", str(tmp_path), S.make_spec(daily="02:00"))
    clock.t = ts("2026-03-10 02:00") + cfg.schedule.missed_grace_seconds - 1
    assert s.tick()[0]["trigger"] == "scheduled"


def test_overlap_is_prevented_by_lock(cfg: Config, db: Database, tmp_path: Path):
    clock = Clock("2026-03-10 01:00")
    runner = FakeRunner()
    s = sched(cfg, db, clock, runner)
    s.add("a", str(tmp_path), S.make_spec(daily="02:00"))
    other = S.ScanLock(S.lock_path(cfg))  # e.g. a run-now in another process
    assert other.acquire()
    try:
        clock.t = ts("2026-03-10 02:00") + 1
        [r] = s.tick()
        assert r["status"] == S.SKIPPED and "overlap" in r["message"] and runner.calls == []
    finally:
        other.release()
    assert s.run(s.get("a"))["status"] == S.OK  # lock free again


def test_lock_is_exclusive_across_processes(cfg: Config, tmp_path: Path):
    import subprocess
    import sys

    lock = S.ScanLock(S.lock_path(cfg))
    assert lock.acquire()
    code = ("import sys; from sentinel.schedule import ScanLock; "
            f"sys.exit(0 if ScanLock({str(S.lock_path(cfg))!r}).acquire() else 7)")
    root = Path(__file__).resolve().parent.parent
    assert subprocess.run([sys.executable, "-c", code], cwd=root).returncode == 7
    lock.release()
    assert subprocess.run([sys.executable, "-c", code], cwd=root).returncode == 0


def test_crash_is_recorded_and_scheduler_keeps_going(cfg: Config, db: Database, tmp_path: Path):
    clock = Clock("2026-03-10 01:00")
    s = sched(cfg, db, clock, FakeRunner(RuntimeError("boom")))
    s.add("a", str(tmp_path), S.make_spec(daily="02:00"))
    s.add("b", str(tmp_path), S.make_spec(daily="02:00"))
    clock.t = ts("2026-03-10 02:00") + 1
    runs = s.tick()
    assert [r["status"] for r in runs] == [S.FAILED, S.FAILED]
    assert runs[0]["message"] == "RuntimeError: boom" and runs[0]["finished_at"]


def test_interrupted_run_is_marked_failed(cfg: Config, db: Database, tmp_path: Path):
    clock = Clock("2026-03-10 01:00")
    s = sched(cfg, db, clock)
    a = s.add("a", str(tmp_path), S.make_spec(daily="02:00"))
    db.execute("INSERT INTO schedule_runs(schedule_id, name, target, profile, trigger, started_at, status, pid)"
               " VALUES (?, 'a', ?, 'quick', 'scheduled', '2026-03-09T02:00:00+00:00', 'running', 999999)",
               (a["id"], a["target"]))
    s.run(a)
    old = db.query_one("SELECT * FROM schedule_runs WHERE pid=999999")
    assert old["status"] == S.FAILED and "interrupted" in old["message"]


# ---- real scans ------------------------------------------------------------------------
@pytest.fixture
def real(cfg: Config, db: Database) -> S.Scheduler:
    cfg.scanner.yara_enabled = False
    cfg.scanner.workers = 0
    return S.Scheduler(cfg, db, clock=Clock("2026-03-10 01:00"))


def test_missing_target_fails_loudly(real: S.Scheduler, tmp_path: Path):
    a = real.add("gone", str(tmp_path / "nope"), S.make_spec(daily="02:00"))
    r = real.run(a)
    assert r["status"] == S.FAILED and "not found" in r["message"]


def test_unreadable_target_fails(real: S.Scheduler, tmp_path: Path, monkeypatch):
    a = real.add("locked", str(tmp_path), S.make_spec(daily="02:00"))

    def denied(path):
        raise PermissionError(13, "Permission denied", str(path))

    monkeypatch.setattr(S.os, "scandir", denied)
    r = real.run(a)
    assert r["status"] == S.FAILED and "PermissionError" in r["message"]


def test_unreadable_files_make_a_partial_run(real: S.Scheduler, tmp_path: Path, monkeypatch):
    from sentinel.scanner.engine import FileResult

    target = tmp_path / "t"
    target.mkdir()
    (target / "a.txt").write_text("x")
    a = real.add("p", str(target), S.make_spec(daily="02:00"))
    from sentinel import core

    orig = core.run_scan

    def with_error(*args, **kw):
        summary = orig(*args, **kw)
        summary.results.append(FileResult(path=str(target / "secret"), sha256="", size=0, error="permission denied"))
        return summary

    monkeypatch.setattr(core, "run_scan", with_error)
    r = real.run(a)
    assert r["status"] == S.PARTIAL and r["errors"] == 1 and "permission denied" in r["message"]


def test_real_scan_quarantines_and_reuses_cache(real: S.Scheduler, cfg: Config, db: Database, tmp_path: Path):
    target = tmp_path / "t"
    target.mkdir()
    for i in range(20):
        (target / f"f{i}.txt").write_text(f"plain {i}")
    a = real.add("q", str(target), S.make_spec(daily="02:00"), "quick")
    first = real.run(a)
    assert first["status"] == S.OK and first["files_scanned"] == 20 and first["cache_hits"] == 0
    second = real.run(a)
    assert second["cache_hits"] == 20  # incremental: unchanged files not re-read
    assert S.cache_path(cfg, "quick").is_file() and not S.cache_path(cfg, "full").exists()
    (target / "eicar.com").write_bytes(EICAR)
    third = real.run(a)
    assert third["flagged"] == 1 and third["quarantined"] == 1 and third["cache_hits"] == 20
    assert db.query_one("SELECT COUNT(*) n FROM scans")["n"] == 3


def test_quick_profile_settings(cfg: Config):
    q = S.profile_config(cfg, "quick")
    assert not q.scanner.archive_inspect and q.scanner.max_file_size == cfg.schedule.quick_max_file_size
    assert cfg.scanner.archive_inspect  # original untouched
    f = S.profile_config(cfg, "full")
    assert f.scanner == cfg.scanner
    with pytest.raises(S.ScheduleError):
        S.profile_config(cfg, "deep")


def test_names_and_duplicates(real: S.Scheduler, tmp_path: Path):
    real.add("ok-name_1", str(tmp_path), "every:3600")
    with pytest.raises(S.ScheduleError, match="already exists"):
        real.add("ok-name_1", str(tmp_path), "every:3600")
    with pytest.raises(S.ScheduleError):
        real.add("bad name; rm", str(tmp_path), "every:3600")
    assert real.remove("ok-name_1") and not real.remove("ok-name_1")


# ---- health, status, CLI, service ---------------------------------------------------------
def test_scheduler_health_and_overdue(cfg: Config, db: Database, tmp_path: Path):
    assert scheduler_health(cfg, db).state == NOT_DEPLOYED
    s = S.Scheduler(cfg, db)
    s.add("a", str(tmp_path), S.make_spec(every="1h"))
    h = scheduler_health(cfg, db)
    assert h.state == DOWN and "never run" in h.message
    s.beat()
    assert scheduler_health(cfg, db).state == UP
    assert scheduler_health(cfg, db, now=time.time() + cfg.schedule.heartbeat_stale_after + 5).state == DOWN
    assert S.overdue(cfg, db) == []
    assert [o["name"] for o in S.overdue(cfg, db, now=time.time() + 7200)] == ["a"]


def test_daemon_heartbeat_thread_and_stop(cfg: Config, db: Database, tmp_path: Path):
    import threading

    cfg.schedule.tick_seconds = 5
    s = S.Scheduler(cfg, db, runner=FakeRunner())
    s.add("a", str(tmp_path), S.make_spec(every="1h"))
    t = threading.Thread(target=s.run_forever)
    t.start()
    for _ in range(100):
        if scheduler_health(cfg, db).state == UP:
            break
        time.sleep(0.05)
    assert scheduler_health(cfg, db).state == UP
    s.stop()
    t.join(10)
    assert not t.is_alive()
    assert scheduler_health(cfg, db).state == DOWN  # stopped while schedules exist


def write_cfg(cfg: Config, tmp_path: Path) -> str:
    p = tmp_path / "s.toml"
    p.write_text(f'data_dir = "{Path(cfg.data_dir).as_posix()}"\n[scanner]\nyara_enabled = false\nworkers = 0\nodd_locations = []\n')
    return str(p)


def test_cli_add_list_run_remove(cfg: Config, tmp_path: Path, capsys):
    c = write_cfg(cfg, tmp_path)
    target = tmp_path / "t"
    target.mkdir()
    (target / "a.txt").write_text("hello")
    assert cli.main(["--config", c, "schedule", "add", "home", str(target), "--weekly", "mon,thu@02:30",
                     "--profile", "full"]) == 0
    assert "next run" in capsys.readouterr().out
    assert cli.main(["--config", c, "schedule", "add", "bad", str(target), "--cron", "61 * * * *"]) == 1
    assert cli.main(["--config", c, "schedule", "list"]) == 0
    out = capsys.readouterr().out
    assert "home" in out and "cron 30 2 * * 1,4" in out
    assert cli.main(["--config", c, "schedule", "run-now", "home"]) == 0
    assert "home: ok - 1 files" in capsys.readouterr().out
    assert cli.main(["--config", c, "schedule", "runs"]) == 0
    assert "manual" in capsys.readouterr().out
    assert cli.main(["--config", c, "status"]) == 4  # schedules exist, no daemon
    assert "SCHEDULER DOWN" in capsys.readouterr().out
    assert cli.main(["--config", c, "schedule", "remove", "home"]) == 0
    assert cli.main(["--config", c, "schedule", "run-now", "home"]) == 1


def test_cli_status_shows_failed_run(cfg: Config, tmp_path: Path, capsys):
    c = write_cfg(cfg, tmp_path)
    cli.main(["--config", c, "schedule", "add", "gone", str(tmp_path / "missing"), "--every", "1h"])
    assert cli.main(["--config", c, "schedule", "run-now", "gone"]) == 1
    capsys.readouterr()
    cli.main(["--config", c, "status"])
    assert "SCHEDULED SCAN FAILED gone" in capsys.readouterr().out


@pytest.mark.parametrize("platform", ["linux", "macos", "windows"])
def test_scheduler_service_plan(platform: str, tmp_path: Path):
    plan = build_plan(str(tmp_path / "s.toml"), tmp_path, platform=platform, system=False, python="/py",
                      workdir=str(tmp_path), home=tmp_path, kind="scheduler")
    blob = b"".join(plan.files.values())
    text = blob.decode("utf-16") if platform == "windows" else blob.decode()
    assert "schedule" in text and "daemon" in text
    assert any("scheduler" in str(p).lower() for p in plan.files)
