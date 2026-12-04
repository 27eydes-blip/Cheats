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


def beat(db: Database, canaries: int, mode: str, started_at: str, name: str = HEARTBEAT_NAME) -> None:
    now = time.time()
    db.execute(
        "INSERT INTO heartbeats(name, pid, host, mode, canaries, started_at, updated_at, updated_epoch, stopped_at)"
        " VALUES (?,?,?,?,?,?,?,?,NULL) ON CONFLICT(name) DO UPDATE SET pid=excluded.pid, host=excluded.host,"
        " mode=excluded.mode, canaries=excluded.canaries, started_at=excluded.started_at,"
        " updated_at=excluded.updated_at, updated_epoch=excluded.updated_epoch, stopped_at=NULL",
        (name, os.getpid(), socket.gethostname(), mode, canaries, started_at, utcnow(), now),
    )


def mark_stopped(db: Database, name: str = HEARTBEAT_NAME) -> None:
    db.execute("UPDATE heartbeats SET stopped_at=? WHERE name=? AND pid=?", (utcnow(), name, os.getpid()))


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
