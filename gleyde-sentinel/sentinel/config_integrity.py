"""Config file integrity (Phase 3C item 2): a keyed hash of the accepted config file.

``sentinel config accept`` (and ``sentinel setup``, which writes the file) records an HMAC of the file's
bytes, keyed with the local key (see ``sentinel.audit``). Doctor and the alert check compare the file with it.
A change nobody accepted is reported as a FAIL and a high alert. A deliberate edit is accepted with
``sentinel config accept``, which writes an audit entry.

The first time a config file is seen with nothing recorded, it is accepted automatically and the audit log
says so ("trust on first use"). This keeps upgrades from alarming, but it means a change made before the first
check is not caught.
"""

from __future__ import annotations

import hashlib
import hmac
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from sentinel import audit
from sentinel.config import Config
from sentinel.db import Database, utcnow

SETTING = "config_integrity"
OK, CHANGED, UNSET, MISSING, NO_FILE, NO_KEY = "ok", "changed", "unset", "missing", "no_file", "no_key"


@dataclass
class State:
    status: str
    path: str = ""
    detail: str = ""
    accepted_at: str = ""


def _mac(db: Database, data: bytes, create: bool = True) -> str | None:
    k = audit.subkey(db, "config-file", create=create)
    return None if k is None else hmac.new(k, data, hashlib.sha256).hexdigest()


def _stored(db: Database) -> dict[str, Any] | None:
    raw = db.get_setting(SETTING)
    try:
        d = json.loads(raw) if raw else None
        return d if isinstance(d, dict) else None
    except ValueError:
        return None


def check(cfg: Config, db: Database) -> State:
    path = cfg.source_path
    if path is None:
        return State(NO_FILE, "", "no config file in use (built-in defaults)")
    st = _stored(db)
    try:
        data = Path(path).read_bytes()
    except OSError as exc:
        return State(MISSING, str(path), f"cannot read {path}: {exc.strerror or exc}")
    if st is None:
        return State(UNSET, str(path), "no accepted version recorded yet")
    mac = _mac(db, data, create=False)
    if mac is None:
        return State(NO_KEY, str(path), "the local key (local.key) is missing or damaged, so the config "
                                        "cannot be checked")
    if st.get("path") != str(path):
        return State(CHANGED, str(path), f"a different config file is in use (accepted: {st.get('path')})",
                     st.get("at", ""))
    if not hmac.compare_digest(str(st.get("mac", "")), mac):
        return State(CHANGED, str(path), f"{path} changed since it was accepted on {st.get('at', '?')}",
                     st.get("at", ""))
    return State(OK, str(path), f"matches the version accepted on {st.get('at', '?')}", st.get("at", ""))


def accept(cfg: Config, db: Database, actor: str = "cli", reason: str = "accepted") -> State:
    path = cfg.source_path
    if path is None:
        return State(NO_FILE, "", "no config file in use")
    data = Path(path).read_bytes()
    mac = _mac(db, data)
    if mac is None:
        return State(NO_KEY, str(path), "the local key could not be created")
    db.set_setting(SETTING, json.dumps({"path": str(path), "mac": mac, "at": utcnow()}))
    audit.record(db, "config_accept", actor, path=str(path), sha256=hashlib.sha256(data).hexdigest(), why=reason)
    return check(cfg, db)


def check_or_adopt(cfg: Config, db: Database) -> State:
    """The check the services run: an unset baseline is adopted (trust on first use, audited)."""
    st = check(cfg, db)
    if st.status == UNSET:
        return accept(cfg, db, actor="system", reason="first use: no accepted version was recorded")
    return st
