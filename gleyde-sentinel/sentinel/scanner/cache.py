"""Incremental scan cache (SQLite, ``<data_dir>/scan_cache.db``).

A file is not read again when its path, device, inode, size, mtime and ctime
are unchanged and the engine version (scanner config + every ruleset + tier
policy + Sentinel version) is the same. ctime is included because it cannot be
set from user space: ``touch -d`` can fake an mtime, not a ctime.

Cached: SHA-256, the first 64 bytes, and the content findings. Not cached:
anything time-dependent (the "recently modified" check is recomputed on every
hit), the blocklist/allowlist decisions (recomputed from the cached hash, so a
blocklist update applies immediately), errors and YARA timeouts.

The cache is only an optimisation: deleting the file is always safe.
"""

from __future__ import annotations

import json
import os
import sqlite3
import time
from pathlib import Path
from typing import Any

from sentinel.db import db_text
from sentinel.scanner.checks import Finding

SCHEMA = 2


def finding_to_dict(f: Finding) -> dict[str, Any]:
    return {"c": f.check, "p": f.points, "r": f.reason, "k": f.category, "i": f.info}


def finding_from_dict(d: dict[str, Any]) -> Finding:
    return Finding(d["c"], d["p"], d["r"], d["k"], info=d.get("i"))


def _s64(v: int) -> int:
    """SQLite integers are signed 64-bit; Windows file ids and volume serials can use all 64 bits."""
    v &= (1 << 64) - 1
    return v - (1 << 64) if v >= (1 << 63) else v


def stat_key(st: os.stat_result) -> tuple[int, int, int, int, int]:
    return tuple(_s64(int(v)) for v in (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns))  # type: ignore[return-value]


class ScanCache:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        # One thread uses it at a time; the real-time watcher creates it in one thread and scans in another.
        self._db = sqlite3.connect(str(self.path), timeout=30, check_same_thread=False)
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.execute("PRAGMA synchronous=NORMAL")
        self._db.execute("DROP TABLE IF EXISTS scan_cache")  # schema 1
        self._db.execute(
            "CREATE TABLE IF NOT EXISTS scan_cache_v2 (path TEXT PRIMARY KEY, dev INTEGER, ino INTEGER,"
            " size INTEGER, mtime_ns INTEGER, ctime_ns INTEGER, version TEXT, sha256 TEXT, head BLOB,"
            " findings TEXT, filetype TEXT, cached_at REAL)")
        self._db.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)")
        try:
            os.chmod(self.path, 0o600)
        except OSError:
            pass
        self.hits = 0
        self.misses = 0
        self._pending = 0

    def begin(self, version: str) -> bool:
        """Start a scan with engine ``version``. Drops entries from other versions
        (ruleset or config changed). Returns True if the cache was invalidated."""
        row = self._db.execute("SELECT value FROM meta WHERE key='version'").fetchone()
        if row and row[0] == version:
            return False
        self._db.execute("DELETE FROM scan_cache_v2 WHERE version != ?", (version,))
        self._db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('version', ?)", (version,))
        self._db.commit()
        return row is not None

    def get(self, path: str, st: os.stat_result, version: str) -> tuple[str, bytes, list[Finding], str] | None:
        row = self._db.execute(
            "SELECT dev, ino, size, mtime_ns, ctime_ns, version, sha256, head, findings, filetype FROM scan_cache_v2"
            " WHERE path=?", (db_text(path),)).fetchone()
        if row is None or tuple(row[:5]) != stat_key(st) or row[5] != version:
            self.misses += 1
            return None
        self.hits += 1
        return row[6], bytes(row[7] or b""), [finding_from_dict(d) for d in json.loads(row[8])], row[9] or ""

    def put(self, path: str, st: os.stat_result, version: str, sha256: str, head: bytes,
            findings: list[Finding], filetype: str = "") -> None:
        self._db.execute(
            "INSERT OR REPLACE INTO scan_cache_v2 VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (db_text(path), *stat_key(st), version, sha256, head,
             json.dumps([finding_to_dict(f) for f in findings]), filetype, time.time()))
        self._pending += 1
        if self._pending >= 500:
            self.flush()

    def forget(self, path: str) -> None:
        self._db.execute("DELETE FROM scan_cache_v2 WHERE path=?", (db_text(path),))

    def flush(self) -> None:
        self._db.commit()
        self._pending = 0

    def close(self) -> None:
        try:
            self.flush()
        finally:
            self._db.close()

    @property
    def hit_rate(self) -> float:
        total = self.hits + self.misses
        return self.hits / total if total else 0.0
