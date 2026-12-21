"""Watcher heartbeat and health ("WATCHER DOWN" detection)."""

from __future__ import annotations

import os
import socket
import time
from dataclasses import dataclass
from datetime import datetime, timezone

from sentinel.config import Config
from sentinel.db import Database, utcnow

HEARTBEAT_NAME = "canary-watcher"
FILE_WATCHER = "file-watcher"  # `sentinel watch-files` (real-time scanning)
SCHEDULER = "scheduler"  # `sentinel schedule daemon`

UP = "up"
DOWN = "down"
NOT_DEPLOYED = "not_deployed"


@dataclass
class WatcherHealth:
    state: str  # up | down | not_deployed
    message: str
    last_beat: str | None = None
    age_seconds: float | None = None
    pid: int | None = None
    mode: str | None = None
    kind: str = "canary"  # canary | files

    @property
    def down(self) -> bool:
        return self.state == DOWN

    @property
    def label(self) -> str:
        if self.kind == "scheduler":
            return {UP: "SCHEDULER UP", DOWN: "SCHEDULER DOWN", NOT_DEPLOYED: "NO SCHEDULES"}[self.state]
        if self.kind == "files":
            return {UP: "FILE WATCHER UP", DOWN: "FILE WATCHER DOWN", NOT_DEPLOYED: "FILE WATCHER OFF"}[self.state]
        return {UP: "WATCHER UP", DOWN: "WATCHER DOWN", NOT_DEPLOYED: "NO CANARIES"}[self.state]


# A heartbeat further than this after the previous one starts a new uptime interval: the time
# in between counts as down. Every heartbeat interval is <= 30 s by default, so 5 minutes
# tolerates a slow disk or a suspended laptop waking up, but not a real outage.
UPTIME_MAX_GAP = 300.0
# After a clean stop, a gap up to this long is a planned restart: left out of the uptime
# window, not an outage. A longer clean stop counts as down time (reported as "stopped").
PLANNED_RESTART_MAX = 3600.0


def beat(db: Database, canaries: int, mode: str, started_at: str, name: str = HEARTBEAT_NAME,
         now: float | None = None) -> None:
    now = time.time() if now is None else now
    record_uptime(db, name, now)
    db.execute(
        "INSERT INTO heartbeats(name, pid, host, mode, canaries, started_at, updated_at, updated_epoch, stopped_at)"
        " VALUES (?,?,?,?,?,?,?,?,NULL) ON CONFLICT(name) DO UPDATE SET pid=excluded.pid, host=excluded.host,"
        " mode=excluded.mode, canaries=excluded.canaries, started_at=excluded.started_at,"
        " updated_at=excluded.updated_at, updated_epoch=excluded.updated_epoch, stopped_at=NULL",
        (name, os.getpid(), socket.gethostname(), mode, canaries, started_at, utcnow(), now),
    )


def mark_started(db: Database, name: str) -> None:
    """A service started (audit entry; the heartbeat itself is written by ``beat``)."""
    from sentinel import audit

    audit.record(db, "service_start", "system", service=name, pid=os.getpid())
    from sentinel.proof import chain

    chain.on_service(db, "service_start", name)  # the Proof Report's coverage record; never raises


def mark_stopped(db: Database, name: str = HEARTBEAT_NAME, now: float | None = None,
                 pid: int | None = None) -> None:
    """Clean shutdown (service stop, Ctrl-C, SIGTERM): the heartbeat says stopped, and the
    uptime run ends here marked as planned, so a restart is not counted as an outage."""
    now = time.time() if now is None else now
    pid = os.getpid() if pid is None else pid
    db.execute("UPDATE heartbeats SET stopped_at=? WHERE name=? AND pid=?", (utcnow(), name, pid))
    from sentinel import audit

    audit.record(db, "service_stop", "system", service=name, pid=pid)
    from sentinel.proof import chain

    chain.on_service(db, "service_stop", name, now)  # the Proof Report's coverage record; never raises
    row = db.query_one("SELECT id, end_epoch FROM uptime WHERE name=? AND pid=? ORDER BY id DESC LIMIT 1", (name, pid))
    if row and now - row["end_epoch"] <= UPTIME_MAX_GAP:
        db.execute("UPDATE uptime SET end_epoch=?, stopped_clean=1 WHERE id=?", (now, row["id"]))


def _ago(seconds: float) -> str:
    if seconds < 120:
        return f"{seconds:.0f}s ago"
    if seconds < 7200:
        return f"{seconds / 60:.0f} min ago"
    return f"{seconds / 3600:.1f} h ago"


def watcher_health(cfg: Config, db: Database, now: float | None = None) -> WatcherHealth:
    canaries = db.query_one("SELECT COUNT(*) AS n FROM canaries WHERE active=1")["n"]
    row = db.query_one("SELECT * FROM heartbeats WHERE name=?", (HEARTBEAT_NAME,))
    if not canaries:
        return WatcherHealth(NOT_DEPLOYED, "no canaries deployed")
    if row is None:
        return WatcherHealth(DOWN, f"{canaries} canaries deployed but the watcher has never run")
    now = time.time() if now is None else now
    age = max(0.0, now - (row["updated_epoch"] or 0))
    common = dict(last_beat=row["updated_at"], age_seconds=age, pid=row["pid"], mode=row["mode"])
    if row["stopped_at"]:
        return WatcherHealth(DOWN, f"watcher stopped at {row['stopped_at']}", **common)
    if age > cfg.canary.heartbeat_stale_after:
        return WatcherHealth(DOWN, f"last heartbeat {_ago(age)} (pid {row['pid']} on {row['host']});"
                                   " the watcher is not running or is stuck", **common)
    return WatcherHealth(UP, f"last heartbeat {_ago(age)}, pid {row['pid']}, {row['canaries']} canaries,"
                             f" mode {row['mode']}", **common)


def file_watcher_health(cfg: Config, db: Database, now: float | None = None) -> WatcherHealth:
    """Real-time scanning watcher. OFF if it never ran, or was stopped cleanly while no
    [realtime] paths are configured (someone tried it by hand); DOWN if it is configured
    to run and is stopped, or if its heartbeat is stale (killed, hung, crashed)."""
    row = db.query_one("SELECT * FROM heartbeats WHERE name=?", (FILE_WATCHER,))
    configured = bool(cfg.realtime.paths)
    if row is None:
        msg = ("real-time scanning is configured but the file watcher has never run" if configured
               else "real-time scanning not running (sentinel watch-files)")
        return WatcherHealth(DOWN if configured else NOT_DEPLOYED, msg, kind="files")
    now = time.time() if now is None else now
    age = max(0.0, now - (row["updated_epoch"] or 0))
    common = dict(last_beat=row["updated_at"], age_seconds=age, pid=row["pid"], mode=row["mode"], kind="files")
    if row["stopped_at"]:
        return WatcherHealth(DOWN if configured else NOT_DEPLOYED,
                             f"file watcher stopped at {row['stopped_at']}", **common)
    if age > cfg.realtime.heartbeat_stale_after:
        return WatcherHealth(DOWN, f"last file-watcher heartbeat {_ago(age)} (pid {row['pid']} on {row['host']});"
                                   " it is not running or is stuck", **common)
    return WatcherHealth(UP, f"last heartbeat {_ago(age)}, pid {row['pid']}, watching {row['canaries']} path(s),"
                             f" mode {row['mode']}", **common)


def scheduler_health(cfg: Config, db: Database, now: float | None = None) -> WatcherHealth:
    """Scheduled-scan daemon: NO SCHEDULES if none are enabled; DOWN if schedules exist and
    the daemon never ran, was stopped, or its heartbeat is stale."""
    n = db.query_one("SELECT COUNT(*) AS n FROM schedules WHERE enabled=1")["n"]
    if not n:
        return WatcherHealth(NOT_DEPLOYED, "no scheduled scans", kind="scheduler")
    row = db.query_one("SELECT * FROM heartbeats WHERE name=?", (SCHEDULER,))
    if row is None:
        return WatcherHealth(DOWN, f"{n} schedule(s) configured but the scheduler has never run", kind="scheduler")
    now = time.time() if now is None else now
    age = max(0.0, now - (row["updated_epoch"] or 0))
    common = dict(last_beat=row["updated_at"], age_seconds=age, pid=row["pid"], mode=row["mode"], kind="scheduler")
    if row["stopped_at"]:
        return WatcherHealth(DOWN, f"scheduler stopped at {row['stopped_at']}; {n} schedule(s) will not run",
                             **common)
    if age > cfg.schedule.heartbeat_stale_after:
        return WatcherHealth(DOWN, f"last scheduler heartbeat {_ago(age)} (pid {row['pid']} on {row['host']});"
                                   " it is not running or is stuck (a long scan also delays it)", **common)
    return WatcherHealth(UP, f"last heartbeat {_ago(age)}, pid {row['pid']}, {n} schedule(s)", **common)


def iso_to_epoch(value: str) -> float:
    return datetime.fromisoformat(value).replace(tzinfo=timezone.utc).timestamp()


# ---- uptime history (monthly reports) --------------------------------------------------------
def record_uptime(db: Database, name: str, now: float, pid: int | None = None,
                  max_gap: float = UPTIME_MAX_GAP) -> None:
    pid = os.getpid() if pid is None else pid
    row = db.query_one("SELECT id, end_epoch FROM uptime WHERE name=? AND pid=? ORDER BY id DESC LIMIT 1", (name, pid))
    if row and 0 <= now - row["end_epoch"] <= max_gap:
        db.execute("UPDATE uptime SET end_epoch=? WHERE id=?", (now, row["id"]))
    else:
        db.execute("INSERT INTO uptime(name, pid, start_epoch, end_epoch) VALUES (?,?,?,?)", (name, pid, now, now))


@dataclass
class Uptime:
    name: str
    percent: float | None  # None: no data (never ran in or before this window)
    up_seconds: float = 0.0
    window_seconds: float = 0.0
    since: float | None = None  # monitoring started here (first heartbeat, or the month start)
    outages: int = 0  # gaps longer than UPTIME_MAX_GAP inside the window (crashes, kills, power loss)
    longest_outage: float = 0.0
    planned: int = 0  # clean stops followed by a restart within PLANNED_RESTART_MAX (not counted)
    stopped: int = 0  # clean stops longer than that (counted as down, but not as outages)

    @property
    def text(self) -> str:
        if self.percent is None:
            return "no data (never ran)"
        return f"{self.percent:.1f}%"


def uptime_between(db: Database, name: str, start: float, end: float, now: float | None = None,
                   max_gap: float = UPTIME_MAX_GAP) -> Uptime:
    """Share of [start, end) during which ``name`` was sending heartbeats. The window starts at
    the first heartbeat ever if that is later (installed mid-month) and stops at ``now``. A run
    of heartbeats that is still current (last one within max_gap of now) counts up to now.
    Never estimated: no heartbeat at all means no number."""
    now = time.time() if now is None else now
    first = db.query_one("SELECT MIN(start_epoch) s FROM uptime WHERE name=?", (name,))["s"]
    ws, we = max(start, first or end), min(end, now)
    if first is None or we <= ws:
        return Uptime(name, None)
    rows = db.query("SELECT start_epoch s, end_epoch e, stopped_clean c FROM uptime WHERE name=? AND end_epoch>=?"
                    " AND start_epoch<? ORDER BY start_epoch", (name, ws - max_gap, we))
    spans: list[list[float]] = []  # [start, end, clean]
    for r in rows:
        s, e = r["s"], r["e"]
        if not r["c"] and now - e <= max_gap and e >= we - max_gap:
            e = max(e, we)  # still beating: up until now
        s, e = max(s, ws), min(e, we)
        if e < s:
            continue
        if spans and s <= spans[-1][1]:
            spans[-1][1] = max(spans[-1][1], e)
            spans[-1][2] = r["c"] if e >= spans[-1][1] else spans[-1][2]
        else:
            spans.append([s, e, r["c"]])
    up = sum(e - s for s, e, _ in spans)
    gaps, excluded, planned, stopped = [], 0.0, 0, 0
    cursor, clean = ws, False
    for s, e, c in spans + [[we, we, 0]]:
        gap = s - cursor
        if gap > 0:
            if clean and s < we and gap <= PLANNED_RESTART_MAX:
                excluded += gap
                planned += 1
            elif clean and gap > max_gap:
                stopped += 1
            elif gap > max_gap:
                gaps.append(gap)
        cursor, clean = max(cursor, e), bool(c)
    window = we - ws - excluded
    return Uptime(name, round(100.0 * min(up, window) / window, 2) if window > 0 else None, up, window, ws,
                  len(gaps), max(gaps, default=0.0), planned, stopped)
