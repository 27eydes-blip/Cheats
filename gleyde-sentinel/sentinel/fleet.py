"""Fleet check-in: a signed status message to a fleet server (Phase 3B item 4). OFF by default.

What is sent (``build_payload``): watcher states, the last scan's counts and times, open-alert
counts, the quarantine key's state and source, the ruleset version, and the doctor's PASS/WARN/FAIL
counts with the ids of the failing checks. Never a file name, a path, a command line, a file's
contents, a key or a credential: the payload is built from a whitelist, not by filtering
`status --json`.

Wire format (``sign`` / ``verify``)::

    POST <url>
    Content-Type: application/json
    X-Gleyde-Client: <client_id>
    X-Gleyde-Signature: v1=<hex HMAC-SHA256(secret, raw body)>

    {"v": 1, "client_id": ..., "machine": ..., "ts": <unix seconds>, "nonce": <random>, "payload": {...}}

The HMAC covers the whole body, so the timestamp and nonce cannot be changed. The server refuses a
timestamp outside its skew window and a nonce it has already seen in that window (replay).
The secret is per client, from $GLEYDE_FLEET_SECRET on the machine and
$GLEYDE_FLEET_SECRET_<CLIENT_ID> on the server. It is never written to config, logs, the DB or reports.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import math
import os
import re
import secrets
import socket
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import urlsplit

from sentinel import __version__
from sentinel.alerts.redact import redact
from sentinel.config import Config
from sentinel.db import Database
from sentinel.logutil import swallowed

ENV_SECRET = "GLEYDE_FLEET_SECRET"  # nosec B105 - name of an environment variable, not a secret
SERVER_ENV_PREFIX = "GLEYDE_FLEET_SECRET_"
CLIENT_HEADER = "X-Gleyde-Client"
SIG_HEADER = "X-Gleyde-Signature"
PROTOCOL = 1
LAST_SETTING = "fleet_last_checkin"
MIN_SECRET_LEN = 32
CLIENT_ID_RE = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")
NONCE_RE = re.compile(r"[A-Za-z0-9_-]{16,64}")
LOOPBACK = {"localhost", "127.0.0.1", "::1"}

Post = Callable[[str, bytes, dict[str, str], float], tuple[int, str]]


class FleetError(Exception):
    pass


# ---- identity and URL ------------------------------------------------------------------------
def client_id(cfg: Config) -> str:
    if cfg.fleet.client_id:
        return cfg.fleet.client_id
    slug = re.sub(r"[^a-z0-9]+", "-", (cfg.client.name or socket.gethostname()).lower()).strip("-")[:40].strip("-")
    return slug or "client"


_UNSAFE_NAME = re.compile(r"[^\w .()'-]")


def safe_name(v: Any) -> str:
    """A machine label: letters (any script), digits, space and . _ ( ) ' -. Everything else becomes _."""
    return _UNSAFE_NAME.sub("_", clean_text(v, 80)).strip()


def machine_name(cfg: Config) -> str:
    return safe_name(cfg.client.machines[0] if cfg.client.machines else socket.gethostname()) or "machine"


def url_problem(url: str) -> str | None:
    """None if ``url`` may be used: https://, or http:// to a loopback address only."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return "not a URL"
    if parts.scheme not in ("https", "http") or not parts.hostname:
        return "use https://host/path"
    if parts.username or parts.password:
        return "no credentials in the URL (the secret comes from $" + ENV_SECRET + ")"
    if parts.scheme == "http" and parts.hostname.lower() not in LOOPBACK:
        return "must be https:// (plain http is allowed only for localhost)"
    return None


def secret_problem(secret: str | None) -> str | None:
    if not secret:
        return f"${ENV_SECRET} is not set"
    if len(secret) < MIN_SECRET_LEN:
        return f"${ENV_SECRET} is too short (at least {MIN_SECRET_LEN} characters; sentinel fleet new-secret)"
    return None


def server_secret_env(cid: str) -> str:
    return SERVER_ENV_PREFIX + cid.upper().replace("-", "_")


# ---- signing ---------------------------------------------------------------------------------
def signature(secret: str, body: bytes) -> str:
    return "v1=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()


def sign(secret: str, cid: str, machine: str, payload: dict[str, Any],
         now: float | None = None, nonce: str | None = None) -> tuple[bytes, dict[str, str]]:
    msg = {"v": PROTOCOL, "client_id": cid, "machine": machine, "ts": int(time.time() if now is None else now),
           "nonce": nonce or secrets.token_urlsafe(24), "payload": payload}
    body = json.dumps(msg, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return body, {"Content-Type": "application/json", CLIENT_HEADER: cid, SIG_HEADER: signature(secret, body),
                  "User-Agent": f"gleyde-sentinel/{__version__}"}


# ---- payload (whitelist) -----------------------------------------------------------------------
_CTRL = re.compile("[\\x00-\\x1f\\x7f-\\x9f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]")


def clean_text(v: Any, limit: int) -> str:
    """One line of printable text, at most ``limit`` characters (no control or bidi characters)."""
    return _CTRL.sub("", str(v))[:limit].strip() if v is not None else ""


def _int(v: Any, hi: int = 10**9) -> int | None:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or (isinstance(v, float) and not math.isfinite(v)):
        return None  # NaN and Infinity are valid JSON to Python's parser, not numbers
    return max(0, min(hi, int(v)))


def _token(v: Any, limit: int = 24) -> str | None:
    s = clean_text(v, limit)
    return s if s and re.fullmatch(r"[A-Za-z0-9_.:+-]+", s) else None


def build_payload(cfg: Config, db: Database, now: float | None = None) -> dict[str, Any]:
    from sentinel import doctor
    from sentinel.status import collect_status

    st = collect_status(cfg, db, now)
    checks = doctor.run(cfg, db, now)
    counts = doctor.summary(checks)["counts"]
    ls = st.get("last_scan") or {}
    key = st["key"]
    key_state = ("blocked" if key["blocked"] or key["live_blocker"] else "error" if key["error"]
                 else "ok" if key["source"] else "missing")
    return sanitize_payload({
        "version": __version__,
        "ok": st["ok"],
        "watchers": {k: v["state"] for k, v in st["watchers"].items()},
        "last_scan": {"finished_at": ls.get("finished_at"), "started_at": ls.get("started_at"),
                      "complete": ls.get("complete"), "files_scanned": ls.get("files_scanned"),
                      "files_flagged": ls.get("files_flagged"), "files_quarantined": ls.get("files_quarantined"),
                      "errors": ls.get("errors")} if ls else None,
        "open_alerts": {"count": st["open_alerts"]["count"], "by_severity": st["open_alerts"]["by_severity"]},
        "key": {"state": key_state, "source": key["source"]},
        "ruleset": {"version": st["ruleset"]["active_version"], "rules": st["ruleset"]["rules"]},
        "doctor": {"counts": counts, "fail": [c.id for c in checks if c.status == doctor.FAIL],
                   "warn": [c.id for c in checks if c.status == doctor.WARN]},
        "audit": _audit_head(db),
    })


def _audit_head(db: Database) -> dict[str, Any]:
    """The audit chain's head, so the fleet server holds an off-machine copy to compare with:
    a rewritten chain shows up as a head that went backwards or changed."""
    from sentinel import audit

    v = audit.verify(db)
    # The chain's hash, as it is NOW, at the head ids the server acknowledged before (Phase 3D). The server
    # compares one of them with the head it stored: a chain rewritten since then cannot match it.
    marks = []
    for hid in reported_heads(db):
        row = db.query_one("SELECT hash FROM audit_log WHERE id=?", (hid,))
        marks.append({"id": hid, "head": row["hash"][:16] if row else None})
    return {"ok": v.ok, "entries": v.entries, "head_id": v.head_id, "head": v.head_hash[:16] or None,
            "marks": marks}


REPORTED_SETTING = "fleet_audit_reported"
# Distinct head ids sent in recent check-in ATTEMPTS (newest first). Attempts, not successes: if the server
# stored a head but its answer was lost, the next check-in must still carry that id. The head only moves on
# audited events, so 32 distinct ids cover long offline spells.
REPORTED_KEEP = 32


def reported_heads(db: Database) -> list[int]:
    """Head ids sent in recent check-in attempts (newest first)."""
    try:
        ids = json.loads(db.get_setting(REPORTED_SETTING) or "[]")
    except ValueError:
        return []
    return [i for i in ids if isinstance(i, int) and not isinstance(i, bool) and i > 0][:REPORTED_KEEP]


def _remember_head(db: Database, head_id: int) -> None:
    if head_id <= 0:
        return
    ids = [head_id] + [i for i in reported_heads(db) if i != head_id]
    db.set_setting(REPORTED_SETTING, json.dumps(ids[:REPORTED_KEEP]))


def sanitize_payload(p: Any) -> dict[str, Any]:
    """The payload as the server stores it: known keys, bounded types and lengths, nothing else.
    Used on BOTH sides: the sender cannot leak an extra field, the server cannot be fed one."""
    p = p if isinstance(p, dict) else {}
    out: dict[str, Any] = {"version": _token(p.get("version"), 20), "ok": p.get("ok") is True}
    w = p.get("watchers") if isinstance(p.get("watchers"), dict) else {}
    out["watchers"] = {k: (_token(w.get(k), 16) or "unknown") for k in ("canary", "file_watcher", "scheduler")}
    ls = p.get("last_scan")
    if isinstance(ls, dict):
        out["last_scan"] = {
            "finished_at": _token(ls.get("finished_at"), 32), "started_at": _token(ls.get("started_at"), 32),
            "complete": ls.get("complete") is True,
            **{k: _int(ls.get(k)) for k in ("files_scanned", "files_flagged", "files_quarantined", "errors")}}
    else:
        out["last_scan"] = None
    oa = p.get("open_alerts") if isinstance(p.get("open_alerts"), dict) else {}
    sev = oa.get("by_severity") if isinstance(oa.get("by_severity"), dict) else {}
    out["open_alerts"] = {"count": _int(oa.get("count"), 10**6) or 0,
                          "by_severity": {s: _int(sev.get(s), 10**6) or 0 for s in ("critical", "high", "medium")}}
    k = p.get("key") if isinstance(p.get("key"), dict) else {}
    state = k.get("state")
    out["key"] = {"state": state if state in ("ok", "missing", "blocked", "error") else "unknown",
                  "source": _token(k.get("source"), 16)}
    r = p.get("ruleset") if isinstance(p.get("ruleset"), dict) else {}
    out["ruleset"] = {"version": _token(r.get("version"), 40), "rules": _int(r.get("rules"), 10**7) or 0}
    d = p.get("doctor") if isinstance(p.get("doctor"), dict) else {}
    c = d.get("counts") if isinstance(d.get("counts"), dict) else {}
    out["doctor"] = {"counts": {s: _int(c.get(s), 1000) or 0 for s in ("PASS", "WARN", "FAIL")},
                     "fail": _ids(d.get("fail")), "warn": _ids(d.get("warn"))}
    a = p.get("audit") if isinstance(p.get("audit"), dict) else {}
    head = a.get("head")
    marks = []
    for m in (a.get("marks") if isinstance(a.get("marks"), list) else [])[:REPORTED_KEEP]:
        if isinstance(m, dict) and _int(m.get("id")):
            mh = m.get("head")
            marks.append({"id": _int(m.get("id")),
                          "head": mh if isinstance(mh, str) and re.fullmatch(r"[0-9a-f]{16}", mh) else None})
    out["audit"] = {"ok": a.get("ok") is True, "entries": _int(a.get("entries")) or 0,
                    "head_id": _int(a.get("head_id")) or 0,
                    "head": head if isinstance(head, str) and re.fullmatch(r"[0-9a-f]{16}", head) else None,
                    "marks": marks}
    return out


def _ids(v: Any) -> list[str]:
    if not isinstance(v, list):
        return []
    return [t for t in (_token(x, 40) for x in v[:40] if isinstance(x, str)) if t]


# ---- sending ---------------------------------------------------------------------------------
def _urllib_post(url: str, body: bytes, headers: dict[str, str], timeout: float,
                 ca_file: str = "") -> tuple[int, str]:
    from sentinel.alerts.transports import tls_context

    problem = url_problem(url)  # checked again here: urlopen would also accept file:// and others
    if problem:
        raise ValueError(problem)
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    ctx = tls_context(ca_file) if url.lower().startswith("https://") else None
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:  # nosec B310 - scheme checked above
            return resp.status, resp.read(2048).decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read(2048).decode("utf-8", "replace")


@dataclass
class Result:
    ok: bool
    status: int | None
    message: str


def checkin(cfg: Config, db: Database, post: Post | None = None, now: float | None = None,
            force: bool = False) -> Result:
    """Send one check-in now. Records the outcome (never the secret) for `sentinel doctor`."""
    now = time.time() if now is None else now
    if not cfg.fleet.enabled and not force:
        return Result(False, None, "fleet check-in is off ([fleet] enabled = false)")
    problem = url_problem(cfg.fleet.url) or secret_problem(os.environ.get(ENV_SECRET))
    if problem:
        res = Result(False, None, problem)
    else:
        secret = os.environ[ENV_SECRET]
        payload = build_payload(cfg, db, now)
        _remember_head(db, int(payload["audit"].get("head_id") or 0))
        body, headers = sign(secret, client_id(cfg), machine_name(cfg), payload, now)
        try:
            if post is None:
                status, text = _urllib_post(cfg.fleet.url, body, headers, cfg.fleet.timeout, cfg.fleet.ca_file)
            else:
                status, text = post(cfg.fleet.url, body, headers, cfg.fleet.timeout)
            res = Result(200 <= status < 300, status, "ok" if 200 <= status < 300 else
                         f"server answered {status}: {clean_text(text, 200)}")
        except (OSError, urllib.error.URLError, ValueError) as exc:
            res = Result(False, None, f"{type(exc).__name__}: {exc}")
    res.message = redact(res.message)
    db.set_setting(LAST_SETTING, json.dumps({"epoch": now, "ok": res.ok, "status": res.status,
                                             "message": res.message}))
    return res


def last_checkin(db: Database) -> dict[str, Any] | None:
    raw = db.get_setting(LAST_SETTING)
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return None


_lock = threading.Lock()


def maybe_checkin(cfg: Config, db: Database, now: float | None = None, post: Post | None = None) -> Result | None:
    """Called by the scheduler service every tick: sends when one interval has passed since the last try."""
    if not cfg.fleet.enabled:
        return None
    now = time.time() if now is None else now
    last = last_checkin(db)
    if last and now - float(last.get("epoch") or 0) < cfg.fleet.interval_minutes * 60:
        return None
    if not _lock.acquire(blocking=False):
        return None
    try:
        return checkin(cfg, db, post, now)
    finally:
        _lock.release()


def run_in_background(cfg: Config, db_path: Any) -> threading.Thread | None:
    """For the scheduler's tick: never blocks the scheduler on the network."""
    if not cfg.fleet.enabled:
        return None

    def work() -> None:
        db = Database(db_path)
        try:
            maybe_checkin(cfg, db)
        except Exception:  # noqa: BLE001 - recorded by checkin(); a crash must not kill the scheduler
            swallowed("fleet check-in")

    t = threading.Thread(target=work, name="fleet-checkin", daemon=True)
    t.start()
    return t
