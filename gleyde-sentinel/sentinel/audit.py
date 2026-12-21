"""Tamper-evident audit log (Phase 3C item 2).

Every security-relevant event writes one row to ``audit_log``:
- alerts;
- quarantine and restore;
- config changes;
- logins;
- acknowledgements;
- service start and stop;
- user changes;
- data purges.

Each row's ``hash`` is an HMAC over the previous row's hash and this row's own fields (id, time, event,
actor, detail). Changing, deleting or reordering any row therefore breaks every hash after it.

Two things make the chain hard to rewrite quietly:

* The HMAC key is ``local.key``, kept beside the database (mode 0600) and never inside it. A plain hash chain
  can be recomputed by anyone who can edit the database. A keyed one cannot be, without the key as well.
* A head anchor, ``audit.head``, a small MAC-protected file holding the newest id and hash. It catches
  truncation, that is, deleting the newest rows, which a chain alone cannot show.

Limits, stated plainly: someone with the account that owns the data folder can read ``local.key``, so they can
rewrite the whole chain and the anchor together. This detects tampering by anyone with database access but no
file access, and catches the clumsy kind. It does not stop administrator-level tampering (see
docs/THREAT_MODEL.md). Fleet check-ins carry the chain head, which gives an anchor off the machine.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import tempfile
import time
from dataclasses import dataclass, field
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from sentinel.db import Database, db_text, utcnow

GENESIS = "0" * 64
KEY_FILE = "local.key"
HEAD_FILE = "audit.head"
EVENTS = {
    "alert", "quarantine", "restore", "config_accept", "config_changed", "login", "login_failed", "logout",
    "ack", "service_start", "service_stop", "user_add", "user_remove", "user_change", "totp_enroll",
    "recovery_code_used", "purge", "backup_create", "backup_restore", "update_apply", "update_rollback",
    "audit_broken", "ruleset_update", "quarantine_rollback", "audit_anchor",
    "credentials_installed", "alert_test_send", "alert_test_confirmed",
    "response_incident", "response_action", "network_isolated", "network_restored", "soak_event",
    "coverage_record", "proof_report", "proof_key",
}


# ---- local key ------------------------------------------------------------------------------
def key_path(db: Database) -> Path:
    return db.path.parent / KEY_FILE


def local_key(db: Database, create: bool = True) -> bytes | None:
    """32 random bytes beside the database, created on first use (0600). Never stored in the database.

    Created atomically: the key is written to a temporary file and then hard-linked into place, which
    fails if another process got there first. A reader can never see a half-written key (two services
    starting at once used to hit that, found by test_concurrent_writers_keep_one_chain)."""
    p = key_path(db)
    for _ in range(50):
        try:
            data = p.read_bytes()
        except FileNotFoundError:
            data = None
        if data is not None:
            if len(data) == 32:
                return data
            if not create:
                return None  # wrong size: treated as missing (doctor and verify say so)
            time.sleep(0.05)  # only a non-atomic creator (no hard links) can leave it short for a moment
            continue
        if not create:
            return None
        fd, tmp = tempfile.mkstemp(prefix=".local-key-", dir=str(p.parent))
        try:
            with os.fdopen(fd, "wb") as fh:
                fh.write(secrets.token_bytes(32))
                fh.flush()
                os.fsync(fh.fileno())
            os.chmod(tmp, 0o600)
            try:
                os.link(tmp, p)  # atomic, and fails if the key already exists
            except FileExistsError:
                pass  # another process won the race: use its key
            except OSError:  # file system without hard links
                try:
                    fd2 = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o600)
                except FileExistsError:
                    continue
                with os.fdopen(fd2, "wb") as fh:
                    fh.write(Path(tmp).read_bytes())
                    fh.flush()
                    os.fsync(fh.fileno())
        finally:
            Path(tmp).unlink(missing_ok=True)
    data = p.read_bytes() if p.exists() else b""
    return data if len(data) == 32 else None


def subkey(db: Database, label: str, create: bool = True) -> bytes | None:
    k = local_key(db, create=create)
    return None if k is None else hmac.new(k, b"gleyde-sentinel/" + label.encode(), hashlib.sha256).digest()


# ---- chain ------------------------------------------------------------------------------------
def _canon(entry_id: int, ts: str, event: str, actor: str, detail: str) -> bytes:
    return json.dumps([entry_id, ts, event, actor, detail], separators=(",", ":"), ensure_ascii=True).encode()


def entry_hash(key: bytes, prev: str, entry_id: int, ts: str, event: str, actor: str, detail: str) -> str:
    return hmac.new(key, prev.encode() + b"\n" + _canon(entry_id, ts, event, actor, detail), hashlib.sha256).hexdigest()


def _head_mac(key: bytes, entry_id: int, h: str) -> str:
    return hmac.new(key, f"head|{entry_id}|{h}".encode(), hashlib.sha256).hexdigest()


def read_head(db: Database) -> dict[str, Any] | None:
    for attempt in range(40):
        try:
            d = json.loads((db.path.parent / HEAD_FILE).read_text(encoding="utf-8"))
            return d if isinstance(d, dict) else {"corrupt": True}
        except FileNotFoundError:
            return None
        except PermissionError:  # Windows: another process is replacing the file right now
            time.sleep(0.025)
        except (OSError, ValueError):
            return {"corrupt": True}
    return {"corrupt": True}


def _write_head(db: Database, key: bytes, entry_id: int, h: str) -> None:
    cur = read_head(db)
    if cur and not cur.get("corrupt") and isinstance(cur.get("id"), int) and cur["id"] >= entry_id:
        return  # another process already anchored a newer entry
    p = db.path.parent / HEAD_FILE
    fd, tmp = tempfile.mkstemp(prefix=".audit-head-", dir=str(p.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump({"id": entry_id, "hash": h, "mac": _head_mac(key, entry_id, h)}, fh)
            fh.flush()
            os.fsync(fh.fileno())
        # Windows refuses to replace a file another process has open (sharing violation). The anchor only has
        # to point at *some* committed entry, so retry briefly and otherwise leave the older anchor in place:
        # a stale anchor still verifies, and the next entry moves it on. Found by
        # test_concurrent_writers_keep_one_chain on a Windows runner.
        for attempt in range(40):
            try:
                os.replace(tmp, p)
                break
            except PermissionError:
                if attempt == 39:
                    return
                time.sleep(0.025)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def record(db: Database, event: str, actor: str = "system", **detail: Any) -> int | None:
    """Append one entry. Never raises: an audit failure must not stop the action it records
    (the failure itself is logged). Returns the new entry id."""
    try:
        return append(db, event, actor, detail)
    except Exception:  # noqa: BLE001
        from sentinel.logutil import swallowed

        swallowed(f"audit record ({event})")
        return None


def append(db: Database, event: str, actor: str, detail: dict[str, Any]) -> int:
    from sentinel.alerts.redact import redact

    if event not in EVENTS:
        raise ValueError(f"unknown audit event {event!r}")
    key = local_key(db)
    if key is None:
        raise RuntimeError(f"audit key {key_path(db)} is unreadable or the wrong size")
    text = redact(json.dumps(detail, sort_keys=True, default=str, ensure_ascii=True))[:4000]
    actor = db_text(str(actor))[:80]
    ts = utcnow()
    with db._lock:  # noqa: SLF001 - one transaction across read-last and insert
        conn = db._conn  # noqa: SLF001
        if conn.in_transaction:  # a statement failed elsewhere and left sqlite's implicit transaction open
            conn.rollback()
        conn.execute("BEGIN IMMEDIATE")  # also serialises other processes writing the same database
        try:
            last = conn.execute("SELECT id, hash FROM audit_log ORDER BY id DESC LIMIT 1").fetchone()
            new_id = (last[0] + 1) if last else 1
            prev = last[1] if last else GENESIS
            h = entry_hash(key, prev, new_id, ts, event, actor, text)
            conn.execute("INSERT INTO audit_log(id, ts, epoch, event, actor, detail, prev, hash) VALUES (?,?,?,?,?,?,?,?)",
                         (new_id, ts, time.time(), event, actor, text, prev, h))
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
    try:
        _write_head(db, key, new_id, h)
    except OSError:  # the entry is committed; the anchor catches up with the next entry
        from sentinel.logutil import swallowed

        swallowed("audit head anchor")
    return new_id


# ---- verification --------------------------------------------------------------------------------
@dataclass
class Verification:
    ok: bool
    entries: int = 0
    head_id: int = 0
    head_hash: str = ""
    problems: list[str] = field(default_factory=list)
    first_bad: int | None = None

    def as_dict(self) -> dict[str, Any]:
        return {"ok": self.ok, "entries": self.entries, "head_id": self.head_id, "head_hash": self.head_hash,
                "problems": self.problems, "first_bad": self.first_bad}


VERIFY_PAGE = 2000


def _pages(db: Database, page: int | None = None) -> Iterator[list[dict[str, Any]]]:
    """The log in id order, ``page`` rows at a time (keyset paging), so verifying never holds the whole log
    in memory. Phase 3D: the soak showed memory and time per fleet check-in growing with the log's length,
    because every check-in and every health check loaded every entry at once."""
    page = page or VERIFY_PAGE
    cols = "SELECT id, ts, event, actor, detail, prev, hash FROM audit_log"
    rows = db.query(f"{cols} ORDER BY id LIMIT ?", (page,))  # nosec B608 - constant SQL
    while rows:
        yield rows
        if len(rows) < page:
            return
        rows = db.query(f"{cols} WHERE id > ? ORDER BY id LIMIT ?", (rows[-1]["id"], page))  # nosec B608


def verify(db: Database) -> Verification:
    """Walk the whole chain. Detects edited, deleted, inserted, reordered and truncated entries."""
    v = Verification(ok=True)

    def bad(msg: str, at: int | None = None) -> None:
        v.ok = False
        if len(v.problems) < 20:
            v.problems.append(msg)
        if at is not None and v.first_bad is None:
            v.first_bad = at

    # The head anchor is read BEFORE the entries: an entry appended while the log is being read is then a
    # newer entry than the anchor (fine), never an anchor newer than the entries read (a false "truncated").
    head = read_head(db)
    key = local_key(db, create=False)
    prev, expect_id = GENESIS, 1
    last: dict[str, Any] | None = None
    at_head: str | None = None
    want = head.get("id") if isinstance(head, dict) else None
    for rows in _pages(db):
        if key is None:
            v.entries += len(rows)
            last = rows[-1]
            continue
        for r in rows:
            v.entries += 1
            if r["id"] != expect_id:
                bad(f"entries #{expect_id}..#{r['id'] - 1} are missing (deleted)" if r["id"] > expect_id
                    else f"entry #{r['id']} is out of order", expect_id)
            if r["prev"] != prev:
                bad(f"entry #{r['id']} does not follow the entry before it (deleted, inserted or reordered)", r["id"])
            calc = entry_hash(key, r["prev"], r["id"], r["ts"], r["event"], r["actor"], r["detail"])
            if not hmac.compare_digest(calc, r["hash"]):
                bad(f"entry #{r['id']} ({r['event']}, {r['ts']}) was changed after it was written", r["id"])
            if r["id"] == want:
                at_head = r["hash"]
            prev, expect_id = r["hash"], r["id"] + 1
        last = rows[-1]
    if last is None:
        if head:
            bad(f"the audit log is empty but the head anchor says entry #{head.get('id')} existed (deleted?)", 0)
        return v
    if key is None:
        bad(f"audit key {key_path(db)} is missing or damaged: the chain cannot be checked")
        return v
    v.head_id, v.head_hash = last["id"], last["hash"]
    if head is None:
        bad(f"head anchor {HEAD_FILE} is missing (deleted?)")
    elif head.get("corrupt") or not isinstance(head.get("id"), int) or not isinstance(head.get("hash"), str) \
            or not hmac.compare_digest(_head_mac(key, head["id"], head["hash"]), str(head.get("mac", ""))):
        bad(f"head anchor {HEAD_FILE} is damaged or was edited")
    elif head["id"] > last["id"]:
        bad(f"the newest entries #{last['id'] + 1}..#{head['id']} are missing (log truncated)", last["id"] + 1)
    elif at_head is None or not hmac.compare_digest(at_head, head["hash"]):
        bad(f"entry #{head['id']} does not match the head anchor (rewritten?)", head["id"])
    return v


def recent(db: Database, limit: int = 100) -> list[dict[str, Any]]:
    return db.query("SELECT id, ts, event, actor, detail FROM audit_log ORDER BY id DESC LIMIT ?", (limit,))
