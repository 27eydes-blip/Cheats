"""Email the audit chain head somewhere the machine cannot rewrite (Phase 3D item 4).

The chain is HMAC-signed with a key that lives on the machine, so someone with admin rights there can rewrite
the whole log and re-sign it; ``audit verify`` would then pass. A copy of the head kept elsewhere cannot be
rewritten that way: the fleet server stores one at every check-in, and this module emails one (weekly from the
scheduler service, or on demand) to ``[audit] anchor_to``. Later, ``sentinel audit verify --anchor ID:HASH``
checks that entry ID still has that hash.

The email carries the client and machine names, the entry number, the head hash and the entry count. No paths,
no file names, no contents.
"""

from __future__ import annotations

import json
import time
from typing import Any

from sentinel import audit
from sentinel.config import Config
from sentinel.db import Database, utcnow

SETTING = "audit_anchor_last"


def head(db: Database) -> dict[str, Any]:
    v = audit.verify(db)
    return {"ok": v.ok, "entries": v.entries, "head_id": v.head_id, "head": v.head_hash, "at": utcnow()}


def message(cfg: Config, h: dict[str, Any]) -> tuple[str, str]:
    from sentinel.fleet import machine_name

    who = f"{cfg.client.name or 'this client'} / {machine_name(cfg)}"
    subject = f"Gleyde Sentinel audit anchor: {who}, entry #{h['head_id']}"
    body = "\n".join([
        f"Audit log anchor for {who}, taken {h['at']}.",
        "",
        f"  entry:   #{h['head_id']}",
        f"  hash:    {h['head']}",
        f"  entries: {h['entries']}",
        f"  chain verified on the machine: {'yes' if h['ok'] else 'NO - investigate'}",
        "",
        "Keep this email. If the machine's audit log is ever rewritten, this entry will no longer have this",
        "hash. To check, on the machine:",
        f"  sentinel audit verify --anchor {h['head_id']}:{h['head']}",
    ])
    return subject, body


def send(cfg: Config, db: Database, transports: dict[str, Any] | None = None) -> dict[str, Any]:
    """Email the current head to [audit] anchor_to. Returns {"sent": bool, "head": ..., "error": ...}."""
    from sentinel.alerts.transports import DeliveryError, Message, build_transports

    h = head(db)
    if not cfg.audit.anchor_to:
        return {"sent": False, "head": h, "error": "no [audit] anchor_to address configured"}
    if not h["head_id"]:
        return {"sent": False, "head": h, "error": "the audit log is empty: nothing to anchor yet"}
    subject, body = message(cfg, h)
    t = (transports or build_transports(cfg))["email"]
    try:
        t.send(Message(channel="email", to=list(cfg.audit.anchor_to), subject=subject, body=body))
    except DeliveryError as exc:
        return {"sent": False, "head": h, "error": str(exc)}
    db.set_setting(SETTING, json.dumps({"epoch": time.time(), "head_id": h["head_id"], "head": h["head"],
                                        "transport": getattr(t, "name", type(t).__name__)}))
    audit.record(db, "audit_anchor", "scheduler" if transports is None else "cli", head_id=h["head_id"],
                 head=h["head"][:16], to=len(cfg.audit.anchor_to))
    return {"sent": True, "head": h, "error": None}


def maybe_send(cfg: Config, db: Database, now: float | None = None) -> dict[str, Any] | None:
    """For the scheduler's tick: once per anchor_interval_days, only when anchor_to is set."""
    if not cfg.audit.anchor_to or cfg.audit.anchor_interval_days <= 0:
        return None
    now = time.time() if now is None else now
    try:
        last = json.loads(db.get_setting(SETTING) or "{}")
    except ValueError:
        last = {}
    if now - float(last.get("epoch") or 0) < cfg.audit.anchor_interval_days * 86400:
        return None
    return send(cfg, db)


def check(db: Database, anchor: str) -> tuple[bool, str]:
    """``ID:HASH`` (the full hash, or its first 16+ characters) against the chain as it is now."""
    try:
        sid, want = anchor.split(":", 1)
        hid = int(sid)
    except ValueError:
        return False, "anchor must look like 123:3f2a... (entry number, colon, hash from the anchor email)"
    want = want.strip().lower()
    if len(want) < 16:
        return False, "give at least the first 16 characters of the hash"
    row = db.query_one("SELECT hash FROM audit_log WHERE id=?", (hid,))
    if row is None:
        return False, f"entry #{hid} is GONE from the audit log (deleted or the log was replaced)"
    if not row["hash"].startswith(want):
        return False, f"entry #{hid} has hash {row['hash'][:16]}..., the anchor says {want[:16]}...: REWRITTEN"
    return True, f"entry #{hid} still has the anchored hash"
