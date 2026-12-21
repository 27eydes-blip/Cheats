"""SQLite persistence for scans, quarantine, canaries and intel reports."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Iterator

SCHEMA = """
CREATE TABLE IF NOT EXISTS scans (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    target          TEXT NOT NULL,
    started_at      TEXT NOT NULL,
    finished_at     TEXT,
    files_scanned   INTEGER NOT NULL DEFAULT 0,
    files_flagged   INTEGER NOT NULL DEFAULT 0,
    files_quarantined INTEGER NOT NULL DEFAULT 0,
    errors          INTEGER NOT NULL DEFAULT 0,
    files_skipped   INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS scan_results (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    scan_id   INTEGER NOT NULL REFERENCES scans(id),
    path      TEXT NOT NULL,
    sha256    TEXT NOT NULL,
    size      INTEGER NOT NULL,
    score     INTEGER NOT NULL,
    reasons   TEXT NOT NULL,
    note      TEXT
);
CREATE INDEX IF NOT EXISTS idx_results_scan ON scan_results(scan_id);
CREATE TABLE IF NOT EXISTS quarantine (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    scan_id         INTEGER REFERENCES scans(id),
    sha256          TEXT NOT NULL,
    original_path   TEXT NOT NULL,
    vault_name      TEXT NOT NULL,
    size            INTEGER NOT NULL,
    score           INTEGER NOT NULL,
    reasons         TEXT NOT NULL,
    original_mode   INTEGER NOT NULL,
    original_mtime  REAL NOT NULL,
    original_atime  REAL NOT NULL,
    placeholder_sha256 TEXT,
    status          TEXT NOT NULL DEFAULT 'quarantined',
    quarantined_at  TEXT NOT NULL,
    restored_at     TEXT,
    restored_to     TEXT
);
CREATE INDEX IF NOT EXISTS idx_quarantine_status ON quarantine(status);
CREATE TABLE IF NOT EXISTS canaries (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    token       TEXT NOT NULL UNIQUE,
    path        TEXT NOT NULL UNIQUE,
    kind        TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    active      INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS canary_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    canary_id   INTEGER REFERENCES canaries(id),
    token       TEXT,
    path        TEXT NOT NULL,
    event_type  TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    pid         INTEGER,
    process     TEXT,
    cmdline     TEXT,
    username    TEXT,
    details     TEXT,
    exe         TEXT,
    attribution TEXT,
    suppressed  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_events_time ON canary_events(occurred_at);
CREATE TABLE IF NOT EXISTS heartbeats (
    name          TEXT PRIMARY KEY,
    pid           INTEGER,
    host          TEXT,
    mode          TEXT,
    canaries      INTEGER,
    started_at    TEXT,
    updated_at    TEXT,
    updated_epoch REAL,
    stopped_at    TEXT
);
-- Uptime history: one row per unbroken run of heartbeats (same process, no gap over max_gap).
CREATE TABLE IF NOT EXISTS uptime (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    pid         INTEGER,
    start_epoch REAL NOT NULL,
    end_epoch   REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_uptime ON uptime(name, end_epoch);
-- Website / email-domain monitor (Phase 3A item 4).
CREATE TABLE IF NOT EXISTS websites (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    domain          TEXT NOT NULL UNIQUE,
    added_at        TEXT NOT NULL,
    active          INTEGER NOT NULL DEFAULT 1,
    last_check_epoch REAL,
    last_deep_epoch REAL,
    fails           INTEGER NOT NULL DEFAULT 0,
    state           TEXT
);
CREATE TABLE IF NOT EXISTS web_checks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    website_id  INTEGER NOT NULL REFERENCES websites(id),
    epoch       REAL NOT NULL,
    at          TEXT NOT NULL,
    up          INTEGER NOT NULL,
    status      INTEGER,
    ms          INTEGER,
    error       TEXT
);
CREATE INDEX IF NOT EXISTS idx_web_checks ON web_checks(website_id, epoch);
CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
    id      INTEGER PRIMARY KEY,
    ts      TEXT NOT NULL,
    epoch   REAL NOT NULL,
    event   TEXT NOT NULL,
    actor   TEXT NOT NULL,
    detail  TEXT NOT NULL,
    prev    TEXT NOT NULL,
    hash    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL,
    totp_secret   TEXT,
    totp_enabled  INTEGER NOT NULL DEFAULT 0,
    totp_last     INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    disabled      INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS recovery_codes (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id   INTEGER NOT NULL,
    code_hash TEXT NOT NULL,
    used_at   TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash    TEXT PRIMARY KEY,
    csrf          TEXT NOT NULL,
    created_epoch REAL NOT NULL,
    expires_epoch REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS schedules (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    name           TEXT NOT NULL UNIQUE,
    target         TEXT NOT NULL,
    profile        TEXT NOT NULL,
    spec           TEXT NOT NULL,
    enabled        INTEGER NOT NULL DEFAULT 1,
    created_at     TEXT NOT NULL,
    anchor_epoch   REAL NOT NULL,
    next_due_epoch REAL,
    last_due_epoch REAL,
    last_run_id    INTEGER
);
CREATE TABLE IF NOT EXISTS schedule_runs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    schedule_id   INTEGER,
    name          TEXT NOT NULL,
    target        TEXT NOT NULL,
    profile       TEXT NOT NULL,
    trigger       TEXT NOT NULL,
    due_epoch     REAL,
    started_at    TEXT NOT NULL,
    finished_at   TEXT,
    seconds       REAL,
    status        TEXT NOT NULL,
    message       TEXT,
    missed_count  INTEGER NOT NULL DEFAULT 0,
    scan_id       INTEGER,
    files_scanned INTEGER NOT NULL DEFAULT 0,
    flagged       INTEGER NOT NULL DEFAULT 0,
    quarantined   INTEGER NOT NULL DEFAULT 0,
    errors        INTEGER NOT NULL DEFAULT 0,
    cache_hits    INTEGER NOT NULL DEFAULT 0,
    pid           INTEGER
);
CREATE INDEX IF NOT EXISTS idx_schedule_runs_name ON schedule_runs(name, id);
CREATE TABLE IF NOT EXISTS alerts (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    dedup_key      TEXT NOT NULL,
    source         TEXT NOT NULL,
    severity       TEXT NOT NULL,
    title          TEXT NOT NULL,
    detail         TEXT,
    host           TEXT,
    first_at       TEXT NOT NULL,
    last_at        TEXT NOT NULL,
    first_epoch    REAL NOT NULL,
    last_epoch     REAL NOT NULL,
    count          INTEGER NOT NULL DEFAULT 1,
    digest_pending INTEGER NOT NULL DEFAULT 0,
    digest_sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_alerts_dedup ON alerts(dedup_key, first_epoch);
CREATE TABLE IF NOT EXISTS alert_deliveries (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    alert_id  INTEGER,
    channel   TEXT NOT NULL,
    kind      TEXT NOT NULL,
    transport TEXT,
    at        TEXT NOT NULL,
    epoch     REAL NOT NULL,
    status    TEXT NOT NULL,
    error     TEXT
);
CREATE INDEX IF NOT EXISTS idx_deliveries_channel ON alert_deliveries(channel, epoch);
-- Real test sends (sentinel alerts test-send): what the provider answered, and whether a person
-- confirmed the message arrived (sentinel alerts confirm CODE). settings_fp is a hash of the channel's
-- settings (transport, server, sender, recipients; never a secret): a confirmation stops counting once
-- those change.
CREATE TABLE IF NOT EXISTS response_incidents (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    at               TEXT NOT NULL,
    epoch            REAL NOT NULL,
    trigger_event_id INTEGER,
    level            INTEGER NOT NULL,
    dry_run          INTEGER NOT NULL,
    corroborated     INTEGER NOT NULL,
    status           TEXT NOT NULL,
    signals          TEXT,
    actions          TEXT,
    notes            TEXT,
    trigger          TEXT
);
-- Proof Report daily coverage records (sentinel/proof/chain.py): hash-chained, signed with the report key.
CREATE TABLE IF NOT EXISTS proof_chain (
    seq    INTEGER PRIMARY KEY,
    epoch  INTEGER NOT NULL,
    at     TEXT NOT NULL,
    kind   TEXT NOT NULL,
    body   TEXT NOT NULL,
    prev   TEXT NOT NULL,
    hash   TEXT NOT NULL,
    sig    TEXT,
    key    TEXT
);
CREATE INDEX IF NOT EXISTS idx_proof_epoch ON proof_chain(epoch);
CREATE TABLE IF NOT EXISTS alert_test_sends (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    channel      TEXT NOT NULL,
    transport    TEXT NOT NULL,
    at           TEXT NOT NULL,
    epoch        REAL NOT NULL,
    ok           INTEGER NOT NULL,
    response     TEXT,
    error        TEXT,
    recipients   INTEGER NOT NULL DEFAULT 0,
    code         TEXT,
    settings_fp  TEXT,
    provider_status TEXT,
    confirmed_at TEXT,
    confirmed_by TEXT
);
CREATE TABLE IF NOT EXISTS intel_reports (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    sha256      TEXT NOT NULL,
    provider    TEXT NOT NULL,
    verdict     TEXT NOT NULL,
    malicious   INTEGER,
    total       INTEGER,
    uploaded    INTEGER NOT NULL DEFAULT 0,
    report_path TEXT NOT NULL,
    created_at  TEXT NOT NULL
);
"""

# Columns added after the first release: (table, column, declaration).
# Applied on open so existing databases keep working.
MIGRATIONS: list[tuple[str, str, str]] = [
    ("scans", "files_skipped", "INTEGER NOT NULL DEFAULT 0"),
    ("scan_results", "note", "TEXT"),
    ("canary_events", "exe", "TEXT"),
    ("canary_events", "attribution", "TEXT"),
    ("canary_events", "suppressed", "INTEGER NOT NULL DEFAULT 0"),
    ("scan_results", "matches", "TEXT"),
    ("alert_deliveries", "bucket", "TEXT"),
    ("alert_deliveries", "payload", "TEXT"),  # queued message (redacted), removed once final
    ("alert_deliveries", "attempts", "INTEGER NOT NULL DEFAULT 0"),
    ("alert_deliveries", "next_epoch", "REAL"),  # queued: not before this time (retry backoff)
    ("alert_deliveries", "response", "TEXT"),  # what a real provider answered (queue id, message id), JSON
    ("uptime", "stopped_clean", "INTEGER NOT NULL DEFAULT 0"),  # ended by a clean shutdown (planned)
    ("alerts", "acked_at", "TEXT"),  # acknowledged (sentinel alerts ack / dashboard); cleared if it happens again
    ("alerts", "acked_by", "TEXT"),
    ("quarantine", "original_path_raw", "TEXT"),
    ("scans", "pid", "INTEGER"),  # Phase 3C: who runs it (an unfinished scan whose process is gone was interrupted)
    ("scans", "host", "TEXT"),
    ("scans", "interrupted", "INTEGER NOT NULL DEFAULT 0"),
    ("sessions", "username", "TEXT"),  # Phase 3C: per-user accounts
    ("sessions", "role", "TEXT"),  # hex of the name's bytes when it is not UTF-8 (exact restore)  # rate-limit bucket: normal | critical | summary  # JSON: YARA matches with rule, tier, source, points, reason
]


def db_text(value: Any) -> Any:
    """A str that SQLite can store. File names that are not valid UTF-8 reach Python as lone
    surrogates (os.fsdecode's surrogateescape), which sqlite3 refuses to encode: one such file
    used to stop a whole scan. They are stored with the raw bytes shown as \\xNN. Callers that
    need the exact name back (quarantine restore) keep it separately, see ``fs_raw``."""
    if isinstance(value, str):
        try:
            value.encode("utf-8")
        except UnicodeEncodeError:
            return value.encode("utf-8", "surrogateescape").decode("utf-8", "backslashreplace")
    return value


def db_params(params: Any) -> Any:
    if isinstance(params, dict):
        return {k: db_text(v) for k, v in params.items()}
    return tuple(db_text(v) for v in params)


def fs_raw(path: Any) -> str | None:
    """Hex of the exact file-name bytes when the name is not valid UTF-8, else None."""
    s = str(path)
    try:
        s.encode("utf-8")
        return None
    except UnicodeEncodeError:
        return os.fsencode(s).hex()


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Database:
    """Thread-safe thin wrapper around a SQLite connection."""

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.path), check_same_thread=False, timeout=30)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.execute("PRAGMA foreign_keys=ON")
            self._conn.executescript(SCHEMA)
            for table, column, decl in MIGRATIONS:
                cols = {r[1] for r in self._conn.execute(f"PRAGMA table_info({table})")}
                if column not in cols:
                    self._conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def execute(self, sql: str, params: tuple[Any, ...] | dict[str, Any] = ()) -> sqlite3.Cursor:
        with self._lock:
            try:
                cur = self._conn.execute(sql, db_params(params))
            except BaseException:
                # sqlite3 opened an implicit transaction before the failing statement: close it, or the
                # next explicit BEGIN on this connection fails ("transaction within a transaction").
                # Found by the soak test (tools/soak.py).
                if self._conn.in_transaction:
                    self._conn.rollback()
                raise
            self._conn.commit()
            return cur

    @contextmanager
    def transaction(self) -> Iterator[Callable[..., sqlite3.Cursor]]:
        """Several writes that must land together or not at all (``execute`` commits after each one).
        Yields an ``execute(sql, params)`` for use inside the block; commits at the end, rolls back on any
        error. Holds the lock throughout, so no reader in this process sees a half-done change, and
        BEGIN IMMEDIATE serialises other processes writing the same database."""
        with self._lock:
            if self._conn.in_transaction:  # a failed statement elsewhere left sqlite's implicit one open
                self._conn.rollback()
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                yield lambda sql, params=(): self._conn.execute(sql, db_params(params))
            except BaseException:
                self._conn.rollback()
                raise
            self._conn.commit()

    def query(self, sql: str, params: tuple[Any, ...] | dict[str, Any] = ()) -> list[dict[str, Any]]:
        with self._lock:
            return [dict(r) for r in self._conn.execute(sql, db_params(params)).fetchall()]

    def query_one(self, sql: str, params: tuple[Any, ...] | dict[str, Any] = ()) -> dict[str, Any] | None:
        rows = self.query(sql, params)
        return rows[0] if rows else None

    # ---- scans ---------------------------------------------------------
    def start_scan(self, target: str) -> int:
        import socket

        cur = self.execute("INSERT INTO scans(target, started_at, pid, host) VALUES (?, ?, ?, ?)",
                           (target, utcnow(), os.getpid(), socket.gethostname()))
        return int(cur.lastrowid or 0)

    def recover_interrupted_scans(self) -> int:
        """Scans left unfinished by a process that is gone (killed, crashed, power cut) are closed
        and marked interrupted, so status and reports do not show them as running forever."""
        import socket

        import psutil

        n = 0
        for r in self.query("SELECT id, pid, host FROM scans WHERE finished_at IS NULL"):
            if r["host"] not in (None, socket.gethostname()):
                continue  # a database shared across machines: not ours to judge
            if r["pid"] is not None and r["pid"] != os.getpid() and psutil.pid_exists(r["pid"]):
                continue
            if r["pid"] == os.getpid():
                continue
            self.execute("UPDATE scans SET finished_at=?, interrupted=1 WHERE id=? AND finished_at IS NULL",
                         (utcnow(), r["id"]))
            n += 1
        return n

    def finish_scan(self, scan_id: int, scanned: int, flagged: int, quarantined: int, errors: int,
                    skipped: int = 0) -> None:
        self.execute(
            "UPDATE scans SET finished_at=?, files_scanned=?, files_flagged=?, files_quarantined=?, errors=?,"
            " files_skipped=? WHERE id=?",
            (utcnow(), scanned, flagged, quarantined, errors, skipped, scan_id),
        )

    def add_scan_result(self, scan_id: int, path: str, sha256: str, size: int, score: int,
                        reasons: list[str], note: str | None = None,
                        matches: list[dict[str, Any]] | None = None) -> None:
        self.execute(
            "INSERT INTO scan_results(scan_id, path, sha256, size, score, reasons, note, matches)"
            " VALUES (?,?,?,?,?,?,?,?)",
            (scan_id, path, sha256, size, score, json.dumps(reasons), note,
             json.dumps(matches) if matches else None),
        )

    def iter_results(self, scan_id: int) -> Iterator[dict[str, Any]]:
        for r in self.query("SELECT * FROM scan_results WHERE scan_id=? ORDER BY score DESC, path", (scan_id,)):
            r["reasons"] = json.loads(r["reasons"])
            r["matches"] = json.loads(r["matches"]) if r.get("matches") else []
            yield r

    # ---- canaries ------------------------------------------------------
    def active_canaries(self) -> list[dict[str, Any]]:
        return self.query("SELECT * FROM canaries WHERE active=1 ORDER BY id")

    # ---- settings ------------------------------------------------------
    def get_setting(self, key: str) -> str | None:
        row = self.query_one("SELECT value FROM settings WHERE key=?", (key,))
        return row["value"] if row else None

    def set_setting(self, key: str, value: str) -> None:
        self.execute("INSERT INTO settings(key, value) VALUES (?, ?)"
                     " ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, value))
