"""Scheduled scans: ``sentinel schedule add|list|remove|run-now|runs|daemon``.

A schedule is a target, a profile and a timing spec:

* ``--daily 02:30[,14:30]``      every day at those local times
* ``--weekly mon,thu@02:30``     on those weekdays
* ``--cron "30 2 * * 1-5"``      standard 5-field cron, local time
* ``--every 6h``                 a simple interval (30m, 6h, 1d), anchored to when it was added

``sentinel schedule daemon`` (installed with ``sentinel service install --scheduler``,
same systemd / launchd / Task Scheduler model as the watchers) wakes every
``tick_seconds``, runs whatever is due and records a heartbeat.

Missed runs (machine asleep or off, daemon stopped): a schedule whose due time
passed more than ``missed_grace_seconds`` ago runs ONCE when the daemon next
looks, the run is marked ``missed`` with the number of occurrences skipped,
and the next due time is the next occurrence after now (never a backlog).

Overlap: one scan at a time per data directory, enforced with an OS file lock
(works across processes: the daemon and ``run-now``). A due run that finds the
lock held is recorded as ``skipped`` (overlap) and not retried until its next
occurrence. A process that died mid-scan releases the lock; its ``running``
row is marked ``failed`` (interrupted) the next time anyone takes the lock.

Every run is a row in ``schedule_runs`` (start, end, files, findings, errors,
status, message). Failures are never swallowed: status ``failed`` (target
missing or unreadable, crash) or ``partial`` (some files could not be read).
"""

from __future__ import annotations

import copy
import os
import re
import sys
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable

from sentinel.config import Config
from sentinel.db import Database, utcnow
from sentinel.logutil import swallowed

PROFILES = ("quick", "full")
HEARTBEAT = "scheduler"
MAX_MISSED_COUNT = 10000

OK, PARTIAL, FAILED, SKIPPED, RUNNING, MISSED = "ok", "partial", "failed", "skipped", "running", "missed"


class ScheduleError(ValueError):
    pass


# ---- cron ---------------------------------------------------------------------------
_DOW = {"sun": 0, "mon": 1, "tue": 2, "wed": 3, "thu": 4, "fri": 5, "sat": 6}
_MON = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def _field(text: str, lo: int, hi: int, names: dict[str, int] | None = None) -> tuple[set[int], bool]:
    """Parse one cron field. Returns (values, restricted)."""
    out: set[int] = set()
    restricted = text != "*"
    for part in text.lower().split(","):
        step = 1
        if "/" in part:
            part, s = part.split("/", 1)
            if not s.isdigit() or int(s) < 1:
                raise ScheduleError(f"bad cron step: {s!r}")
            step = int(s)

        def num(v: str) -> int:
            if names and v in names:
                return names[v]
            if not v.isdigit():
                raise ScheduleError(f"bad cron value: {v!r}")
            return int(v)

        if part == "*":
            a, b = lo, hi
        elif "-" in part:
            x, y = part.split("-", 1)
            a, b = num(x), num(y)
        else:
            a = num(part)
            b = hi if step > 1 else a
        if not (lo <= a <= hi and lo <= b <= hi) or a > b:
            raise ScheduleError(f"cron value out of range {lo}-{hi}: {part!r}")
        out.update(range(a, b + 1, step))
    return out, restricted


@dataclass
class Cron:
    minutes: set[int]
    hours: set[int]
    days: set[int]
    months: set[int]
    weekdays: set[int]  # 0 = Sunday
    dom_restricted: bool
    dow_restricted: bool

    @classmethod
    def parse(cls, expr: str) -> "Cron":
        parts = expr.split()
        if len(parts) != 5:
            raise ScheduleError(f"cron needs 5 fields (minute hour day month weekday), got {len(parts)}: {expr!r}")
        mi, _ = _field(parts[0], 0, 59)
        ho, _ = _field(parts[1], 0, 23)
        dm, dmr = _field(parts[2], 1, 31)
        mo, _ = _field(parts[3], 1, 12, _MON)
        dw, dwr = _field(parts[4], 0, 7, _DOW)  # 0 and 7 are both Sunday
        return cls(mi, ho, dm, mo, {d % 7 for d in dw}, dmr, dwr)

    def _day_ok(self, d: datetime) -> bool:
        if d.month not in self.months:
            return False
        dom = d.day in self.days
        dow = (d.isoweekday() % 7) in self.weekdays
        if self.dom_restricted and self.dow_restricted:
            return dom or dow  # classic cron: either matches
        return dom and dow

    def next_after(self, after: float) -> float:
        """First matching local time strictly after the epoch ``after``."""
        start = datetime.fromtimestamp(after).replace(second=0, microsecond=0) + timedelta(minutes=1)
        day = start.replace(hour=0, minute=0)
        for _ in range(366 * 5):  # Feb 29 on a Monday etc.: give up after five years
            if self._day_ok(day):
                for h in sorted(self.hours):
                    for m in sorted(self.minutes):
                        cand = day.replace(hour=h, minute=m)
                        if cand >= start:
                            ts = time.mktime(cand.timetuple())  # local time, DST-aware
                            if ts > after:
                                return ts
            day += timedelta(days=1)
        raise ScheduleError("cron expression never matches")


# ---- specs ----------------------------------------------------------------------------
_HHMM = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")
_EVERY = re.compile(r"^(\d+)\s*([mhd])$")


def _hhmm(text: str) -> tuple[int, int]:
    m = _HHMM.match(text.strip())
    if not m:
        raise ScheduleError(f"bad time {text!r}: use HH:MM (24h, local time)")
    return int(m.group(1)), int(m.group(2))


def make_spec(daily: str | None = None, weekly: str | None = None, cron: str | None = None,
              every: str | None = None) -> str:
    """Canonical spec string: ``cron:<expr>`` or ``every:<seconds>``."""
    given = [x for x in (daily, weekly, cron, every) if x]
    if len(given) != 1:
        raise ScheduleError("give exactly one of --daily, --weekly, --cron, --every")
    if daily:
        times = [_hhmm(t) for t in daily.split(",")]
        if len({h for h, _ in times}) * len({m for _, m in times}) != len(set(times)):
            return "cron-list:" + ";".join(f"{m} {h} * * *" for h, m in sorted(set(times)))
        return f"cron:{','.join(str(m) for m in sorted({m for _, m in times}))} " \
               f"{','.join(str(h) for h in sorted({h for h, _ in times}))} * * *"
    if weekly:
        if "@" not in weekly:
            raise ScheduleError("--weekly needs DAYS@HH:MM, e.g. mon,thu@02:30")
        days, at = weekly.split("@", 1)
        h, m = _hhmm(at)
        names = [d.strip().lower()[:3] for d in days.split(",") if d.strip()]
        if not names or any(d not in _DOW for d in names):
            raise ScheduleError(f"bad weekday list {days!r}: use mon,tue,wed,thu,fri,sat,sun")
        return f"cron:{m} {h} * * {','.join(str(_DOW[d]) for d in names)}"
    if cron:
        Cron.parse(cron)
        return "cron:" + " ".join(cron.split())
    m = _EVERY.match(every.strip().lower())  # type: ignore[union-attr]
    if not m or int(m.group(1)) < 1:
        raise ScheduleError(f"bad interval {every!r}: use e.g. 30m, 6h, 1d")
    seconds = int(m.group(1)) * {"m": 60, "h": 3600, "d": 86400}[m.group(2)]
    if seconds < 300:
        raise ScheduleError("intervals shorter than 5 minutes are not allowed")
    return f"every:{seconds}"


def next_due(spec: str, after: float, anchor: float) -> float:
    kind, _, body = spec.partition(":")
    if kind == "cron":
        return Cron.parse(body).next_after(after)
    if kind == "cron-list":
        return min(Cron.parse(e).next_after(after) for e in body.split(";"))
    if kind == "every":
        step = float(body)
        k = max(1, int((after - anchor) // step) + 1)
        return anchor + k * step
    raise ScheduleError(f"unknown schedule spec {spec!r}")


def occurrences_between(spec: str, start: float, end: float, anchor: float) -> int:
    """How many times ``spec`` fired in (start, end] (bounded)."""
    n, t = 0, start
    while n < MAX_MISSED_COUNT:
        t = next_due(spec, t, anchor)
        if t > end:
            break
        n += 1
    return n


def describe(spec: str) -> str:
    kind, _, body = spec.partition(":")
    if kind == "every":
        s = int(float(body))
        for unit, size in (("d", 86400), ("h", 3600), ("m", 60)):
            if s % size == 0:
                return f"every {s // size}{unit}"
    if kind == "cron-list":
        return " + ".join(f"cron {e}" for e in body.split(";"))
    return f"cron {body}"


def _iso_local(ts: float | None) -> str:
    return datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M") if ts else "-"


# ---- lock -----------------------------------------------------------------------------
class ScanLock:
    """Exclusive, non-blocking, cross-process lock on a file. Released by the OS if
    the holder dies, so a crash can never wedge the scheduler."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.fd: int | None = None

    def acquire(self) -> bool:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(self.path, os.O_RDWR | os.O_CREAT, 0o600)
        try:
            if sys.platform.startswith("win"):
                import msvcrt

                msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)  # type: ignore[attr-defined]
            else:
                import fcntl

                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(fd)
            return False
        self.fd = fd
        try:
            os.ftruncate(fd, 0)
            os.write(fd, str(os.getpid()).encode())
        except OSError:
            pass
        return True

    def release(self) -> None:
        if self.fd is None:
            return
        try:
            if sys.platform.startswith("win"):
                import msvcrt

                os.lseek(self.fd, 0, 0)
                msvcrt.locking(self.fd, msvcrt.LK_UNLCK, 1)  # type: ignore[attr-defined]
            else:
                import fcntl

                fcntl.flock(self.fd, fcntl.LOCK_UN)
        except OSError:
            pass
        os.close(self.fd)
        self.fd = None


def lock_path(cfg: Config) -> Path:
    return cfg.data_dir / "scheduled-scan.lock"


# ---- profiles -------------------------------------------------------------------------
def profile_config(cfg: Config, profile: str) -> Config:
    """quick: no archive inspection, files over quick_max_file_size skipped, own cache
    file (the cache key includes the config, so profiles must not share one).
    full: exactly what `sentinel scan` does, sharing its cache."""
    if profile not in PROFILES:
        raise ScheduleError(f"unknown profile {profile!r}: use quick or full")
    pc = copy.deepcopy(cfg)
    if profile == "quick":
        pc.scanner.archive_inspect = False
        pc.scanner.max_file_size = min(pc.scanner.max_file_size, cfg.schedule.quick_max_file_size)
        pc.scanner.yara_max_bytes = min(pc.scanner.yara_max_bytes, cfg.schedule.quick_max_file_size)
    return pc


def cache_path(cfg: Config, profile: str) -> Path:
    return cfg.data_dir / ("scan_cache.db" if profile == "full" else f"scan_cache_{profile}.db")


@dataclass
class RunOutcome:
    status: str
    message: str = ""
    scan_id: int | None = None
    files: int = 0
    flagged: int = 0
    quarantined: int = 0
    errors: int = 0
    cache_hits: int = 0
    quarantine_blocked: str | None = None


def _check_readable(target: Path) -> None:
    if not target.exists():
        raise FileNotFoundError(f"scan target not found: {target}")
    if target.is_dir():
        with os.scandir(target) as it:  # PermissionError if unreadable
            next(it, None)
    else:
        with open(target, "rb"):
            pass


def scan_profile(cfg: Config, db: Database, target: str, profile: str) -> RunOutcome:
    from sentinel.core import build_scanner, run_scan
    from sentinel.scanner.cache import ScanCache

    pc = profile_config(cfg, profile)
    path = Path(target)
    _check_readable(path)
    scanner = build_scanner(pc, use_cache=False)
    if pc.scanner.cache:
        scanner.cache = ScanCache(cache_path(cfg, profile))
        scanner.cache.begin(scanner.version)
    try:
        s = run_scan(pc, db, path, scanner=scanner)
    finally:
        if scanner.cache is not None:
            scanner.cache.close()
    errs = [(r.path, r.error) for r in s.results if r.error] + [(r.path, e) for r, e in s.quarantine_errors]
    status = PARTIAL if errs else OK
    msg = ""
    if errs:
        msg = f"{len(errs)} file(s) could not be scanned or quarantined, e.g. {errs[0][0]}: {errs[0][1]}"
    return RunOutcome(status, msg[:500], s.scan_id, len(s.results), len(s.flagged), len(s.quarantined), len(errs),
                      s.cache_hits, s.quarantine_blocked)


Runner = Callable[[Config, Database, str, str], RunOutcome]


# ---- scheduler ------------------------------------------------------------------------
class Scheduler:
    def __init__(self, cfg: Config, db: Database, clock: Callable[[], float] = time.time,
                 runner: Runner = scan_profile, log: Callable[[str], None] = lambda m: None) -> None:
        self.cfg = cfg
        self.db = db
        self.clock = clock
        self.runner = runner
        self.log = log
        self.lock = ScanLock(lock_path(cfg))
        # Called after each tick (the alert engine hooks in here).
        self.after_tick: list[Callable[[], None]] = []
        self._stop = threading.Event()
        self._started_at = utcnow()

    # ---- CRUD ---------------------------------------------------------------------
    def add(self, name: str, target: str, spec: str, profile: str = "quick") -> dict[str, Any]:
        if not re.match(r"^[A-Za-z0-9_.-]{1,64}$", name):
            raise ScheduleError("name: 1-64 letters, digits, '.', '_' or '-'")
        if profile not in PROFILES:
            raise ScheduleError(f"unknown profile {profile!r}: use quick or full")
        if self.get(name):
            raise ScheduleError(f"a schedule named {name!r} already exists")
        tgt = str(Path(target).expanduser().resolve())
        now = self.clock()
        due = next_due(spec, now, now)
        self.db.execute(
            "INSERT INTO schedules(name, target, profile, spec, enabled, created_at, anchor_epoch, next_due_epoch)"
            " VALUES (?,?,?,?,1,?,?,?)", (name, tgt, profile, spec, utcnow(), now, due))
        return self.get(name)  # type: ignore[return-value]

    def get(self, name: str) -> dict[str, Any] | None:
        return self.db.query_one("SELECT * FROM schedules WHERE name=?", (name,))

    def all(self) -> list[dict[str, Any]]:
        return self.db.query("SELECT * FROM schedules ORDER BY name")

    def remove(self, name: str) -> bool:
        return bool(self.db.execute("DELETE FROM schedules WHERE name=?", (name,)).rowcount)

    # ---- running ------------------------------------------------------------------
    def recover_interrupted(self) -> int:
        """Rows left 'running' by a process that died. Only call while holding the lock."""
        cur = self.db.execute(
            "UPDATE schedule_runs SET status=?, finished_at=?, message=? WHERE status=?",
            (FAILED, utcnow(), "interrupted: the scanning process stopped before the scan finished "
                               "(crash, kill, power loss)", RUNNING))
        return cur.rowcount

    def _record(self, sched: dict[str, Any], trigger: str, due: float | None, status: str, message: str = "",
                missed: int = 0) -> int:
        cur = self.db.execute(
            "INSERT INTO schedule_runs(schedule_id, name, target, profile, trigger, due_epoch, started_at, status,"
            " message, missed_count, pid) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (sched["id"], sched["name"], sched["target"], sched["profile"], trigger, due, utcnow(), status, message,
             missed, os.getpid()))
        return int(cur.lastrowid or 0)

    def run(self, sched: dict[str, Any], trigger: str = "manual", due: float | None = None,
            missed: int = 0) -> dict[str, Any]:
        """Run one schedule now (if no other scheduled scan holds the lock)."""
        if not self.lock.acquire():
            rid = self._record(sched, trigger, due, SKIPPED,
                               "another scheduled scan was still running (overlap prevented)", missed)
            self.db.execute("UPDATE schedule_runs SET finished_at=started_at WHERE id=?", (rid,))
            self.log(f"{sched['name']}: skipped, another scan is running")
            return self.db.query_one("SELECT * FROM schedule_runs WHERE id=?", (rid,))  # type: ignore[return-value]
        try:
            n = self.recover_interrupted()
            if n:
                self.log(f"marked {n} interrupted run(s) as failed")
            note = f"ran once on wake; {missed} scheduled run(s) were missed" if missed else ""
            rid = self._record(sched, trigger, due, RUNNING, note, missed)
            self.log(f"{sched['name']}: scanning {sched['target']} ({sched['profile']})")
            t0 = time.monotonic()
            try:
                out = self.runner(self.cfg, self.db, sched["target"], sched["profile"])
            except Exception as exc:  # noqa: BLE001 - a crash must be recorded, never hidden
                out = RunOutcome(FAILED, f"{type(exc).__name__}: {exc}"[:500])
            message = "; ".join(x for x in (note, out.message) if x)
            self.db.execute(
                "UPDATE schedule_runs SET finished_at=?, seconds=?, status=?, message=?, scan_id=?, files_scanned=?,"
                " flagged=?, quarantined=?, errors=?, cache_hits=? WHERE id=?",
                (utcnow(), round(time.monotonic() - t0, 2), out.status, message, out.scan_id, out.files, out.flagged,
                 out.quarantined, out.errors, out.cache_hits, rid))
            self.db.execute("UPDATE schedules SET last_run_id=? WHERE id=?", (rid, sched["id"]))
            self.log(f"{sched['name']}: {out.status} {out.files} files, {out.flagged} flagged, {out.errors} errors"
                     + (f" ({out.message})" if out.message else ""))
            return self.db.query_one("SELECT * FROM schedule_runs WHERE id=?", (rid,))  # type: ignore[return-value]
        finally:
            self.lock.release()

    def tick(self) -> list[dict[str, Any]]:
        """Run every enabled schedule that is due. A schedule overdue by more than the
        grace period (asleep, off, daemon stopped) runs once, marked as missed."""
        sc = self.cfg.schedule
        done = []
        for s in self.db.query("SELECT * FROM schedules WHERE enabled=1 ORDER BY next_due_epoch, name"):
            now = self.clock()
            due = s["next_due_epoch"]
            if due is not None and due > now:
                anchor = min(s["anchor_epoch"] or now, now)  # an anchor in the future: the clock went back
                fresh = next_due(s["spec"], now, anchor)
                if due > fresh + 1:
                    # The stored next run is later than the next occurrence from now: the clock went
                    # back (or was wrong when it was computed). Without this, a run would be skipped.
                    self.db.execute("UPDATE schedules SET next_due_epoch=?, anchor_epoch=? WHERE id=?",
                                    (fresh, anchor, s["id"]))
                    self.log(f"{s['name']}: clock moved back; next run reset to the next occurrence from now")
                continue
            if due is None:
                continue
            late = now - due > sc.missed_grace_seconds
            missed = occurrences_between(s["spec"], due, now, s["anchor_epoch"]) + 1 if late else 0
            # Next occurrence after NOW: one run per wake-up, never a backlog.
            self.db.execute("UPDATE schedules SET next_due_epoch=?, last_due_epoch=? WHERE id=?",
                            (next_due(s["spec"], now, s["anchor_epoch"]), due, s["id"]))
            if late and not sc.run_missed:
                rid = self._record(s, "missed", due, MISSED,
                                   f"{missed} scheduled run(s) missed; not run on wake (run_missed = false)", missed)
                self.db.execute("UPDATE schedule_runs SET finished_at=started_at WHERE id=?", (rid,))
                done.append(self.db.query_one("SELECT * FROM schedule_runs WHERE id=?", (rid,)))
                continue
            done.append(self.run(s, "missed" if late else "scheduled", due, missed))
        for hook in self.after_tick:
            try:
                hook()
            except Exception as exc:  # noqa: BLE001
                self.log(f"after-tick hook failed: {type(exc).__name__}: {exc}")
        return done

    # ---- daemon -------------------------------------------------------------------
    def beat(self) -> None:
        from sentinel.canary import health

        n = self.db.query_one("SELECT COUNT(*) n FROM schedules WHERE enabled=1")["n"]
        health.beat(self.db, n, "scheduler", self._started_at, name=HEARTBEAT)

    def stop(self) -> None:
        self._stop.set()

    def run_forever(self) -> None:
        import signal

        from sentinel.canary import health

        def _term(*_: Any) -> None:
            raise KeyboardInterrupt

        try:
            signal.signal(signal.SIGTERM, _term)
        except (ValueError, OSError):
            pass
        tick = max(5.0, float(self.cfg.schedule.tick_seconds))

        def heartbeat() -> None:  # own thread: a long scan must not look like a dead daemon
            while not self._stop.is_set():
                try:
                    self.beat()
                except Exception:  # noqa: BLE001 - a missed beat shows up as SCHEDULER DOWN
                    swallowed("scheduler heartbeat")
                self._stop.wait(min(30.0, tick))

        hb = threading.Thread(target=heartbeat, name="scheduler-heartbeat", daemon=True)
        hb.start()
        health.mark_started(self.db, HEARTBEAT)
        try:
            while not self._stop.is_set():
                try:
                    self.tick()
                except Exception as exc:  # noqa: BLE001 - keep the daemon alive
                    self.log(f"tick failed: {type(exc).__name__}: {exc}")
                self._stop.wait(tick)
        except KeyboardInterrupt:
            pass
        finally:
            self._stop.set()
            hb.join(5)
            try:
                health.mark_stopped(self.db, name=HEARTBEAT)
            except Exception:  # noqa: BLE001  # nosec B110 - best-effort 'stopped' mark at shutdown
                pass


# ---- views (CLI, dashboard, alerts) ---------------------------------------------------------
def overdue(cfg: Config, db: Database, now: float | None = None) -> list[dict[str, Any]]:
    """Enabled schedules whose due time passed more than the grace period ago and
    that nothing has run: the daemon is not running (or is stuck)."""
    now = time.time() if now is None else now
    return db.query("SELECT * FROM schedules WHERE enabled=1 AND next_due_epoch < ? ORDER BY name",
                    (now - cfg.schedule.missed_grace_seconds,))


def rows_for_display(db: Database) -> list[dict[str, Any]]:
    out = []
    for s in db.query("SELECT * FROM schedules ORDER BY name"):
        last = db.query_one("SELECT * FROM schedule_runs WHERE schedule_id=? ORDER BY id DESC LIMIT 1", (s["id"],))
        out.append({**s, "when": describe(s["spec"]), "next_due": _iso_local(s["next_due_epoch"]), "last": last})
    return out
