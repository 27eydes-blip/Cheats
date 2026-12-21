"""The daily coverage record: one signed, hash-chained entry per machine per day, plus one at each service start
and stop (docs/sentinel/PROOF-REPORT.md).

Each entry says which Sentinel services were up, the health-check counts, whether a real alert has been confirmed,
whether the build and updates are signed, the configuration that matters, the audit-log head, and what happened
since the previous entry (counts plus a list of events with no file names, paths or people's names in it).

Entries live in the ``proof_chain`` table: hash = SHA-256(previous hash + entry), signature = Ed25519 over that hash
with the machine's report key. Every entry is also written to the tamper-evident audit log, so the two chains
reference each other. A missing day therefore shows up three ways: no entry that day, a hole in the numbering, or
a broken link.
"""

from __future__ import annotations

import base64
import functools
import json
import subprocess  # nosec B404 - fixed argv: codesign / powershell to read this program's own signature
import sys
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Callable

from sentinel.config import Config
from sentinel.db import Database
from sentinel.proof import model as M

MACHINE_SETTING = "proof_machine_id"
EVENT_CAP = 200  # events listed per entry; counts are always complete
_HEALTH_NAMES = {"canary-watcher": "decoy_watcher", "file-watcher": "file_watcher", "scheduler": "scheduler"}


def machine_id(db: Database) -> str:
    mid = db.get_setting(MACHINE_SETTING)
    if not mid:
        mid = uuid.uuid4().hex
        db.set_setting(MACHINE_SETTING, mid)
    return mid


def platform_name() -> str:
    return "windows" if sys.platform.startswith("win") else "macos" if sys.platform == "darwin" else "linux"


def _iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat(timespec="seconds")


# ---- writing -------------------------------------------------------------------------------------------------
def append(db: Database, body: dict[str, Any], now: float | None = None, key: Any = "auto") -> dict[str, Any]:
    """Add one entry (numbered, linked, signed if the report key is readable). Also audited."""
    from sentinel import audit
    from sentinel.proof import keys as K

    now = int(time.time() if now is None else now)
    if key == "auto":
        try:
            key = K.load()
        except K.ProofKeyError:
            key = None  # an exposed key signs nothing; doctor says why
    mid = machine_id(db)
    with db.transaction() as ex:
        last = ex("SELECT seq, hash, epoch FROM proof_chain ORDER BY seq DESC LIMIT 1").fetchone()
        seq = (last[0] + 1) if last else 1
        prev = last[1] if last else M.GENESIS
        full = {**body, "seq": seq, "machine_id": mid, "epoch": now, "at": _iso(now)}
        full.setdefault("counts", {k: 0 for k in M.COUNT_KEYS})
        h = M.entry_hash(prev, full)
        sig = fp = None
        if key is not None:
            sig = base64.b64encode(key.sign(h.encode())).decode()
            fp = K.fingerprint(key)
        ex("INSERT INTO proof_chain(seq, epoch, at, kind, body, prev, hash, sig, key) VALUES (?,?,?,?,?,?,?,?,?)",
           (seq, now, full["at"], full["kind"], M.canon(full).decode(), prev, h, sig, fp))
    audit.record(db, "coverage_record", "system", seq=seq, kind=full["kind"], hash=h, signed=bool(sig))
    return {"seq": seq, "body": full, "prev": prev, "hash": h, "sig": sig, "key": fp}


def entries(db: Database) -> list[dict[str, Any]]:
    return [{"seq": r["seq"], "body": json.loads(r["body"]), "prev": r["prev"], "hash": r["hash"], "sig": r["sig"],
             "key": r["key"]} for r in db.query("SELECT * FROM proof_chain ORDER BY seq")]


# ---- what goes in an entry -----------------------------------------------------------------------------------
def _last_epoch(db: Database) -> int | None:
    r = db.query_one("SELECT epoch FROM proof_chain ORDER BY seq DESC LIMIT 1")
    return r["epoch"] if r else None


def window(db: Database, since: int | None, until: int) -> tuple[dict[str, int], list[dict[str, Any]]]:
    """Counts and privacy-safe events recorded in (since, until]. No names, paths, titles or command lines."""
    since = until - 86400 if since is None else since
    a, b = _iso(since), _iso(until)
    c = {k: 0 for k in M.COUNT_KEYS}
    ev: list[dict[str, Any]] = []
    r = db.query_one("SELECT COUNT(*) n, COALESCE(SUM(files_scanned),0) f FROM scans WHERE started_at>? AND "
                     "started_at<=?", (a, b))
    c["scans"], c["files_scanned"] = int(r["n"]), int(r["f"])
    for q in db.query("SELECT quarantined_at, score FROM quarantine WHERE quarantined_at>? AND quarantined_at<=? "
                      "ORDER BY id", (a, b)):
        c["quarantines"] += 1
        ev.append({"type": "quarantine", "at": q["quarantined_at"], "score": int(q["score"])})
    for e in db.query("SELECT occurred_at, event_type, process, attribution FROM canary_events WHERE suppressed=0 "
                      "AND occurred_at>? AND occurred_at<=? ORDER BY id", (a, b)):
        c["decoy_events"] += 1
        ev.append({"type": "decoy", "at": e["occurred_at"], "what": str(e["event_type"])[:20],
                   "program_identified": bool(e["process"]), "how": str(e["attribution"] or "none")[:24]})
    for i in db.query("SELECT at, level, status, dry_run, actions FROM response_incidents WHERE epoch>? AND "
                      "epoch<=? ORDER BY id", (since, until)):
        try:
            kinds = [x.get("kind") for x in json.loads(i["actions"] or "[]") if x.get("kind") not in (None, "none")]
        except (ValueError, AttributeError):
            kinds = []
        c["response_incidents"] += 1
        c["response_actions"] += len(kinds)
        ev.append({"type": "response", "at": i["at"], "level": int(i["level"]), "status": str(i["status"])[:20],
                   "dry_run": bool(i["dry_run"]), "actions": [str(k)[:20] for k in kinds]})
    for al in db.query("SELECT first_at, severity, source FROM alerts WHERE first_epoch>? AND first_epoch<=? "
                       "ORDER BY id", (since, until)):
        sev = al["severity"] if al["severity"] in ("critical", "high", "medium", "info") else "info"
        c[f"alerts_{sev}"] += 1
        if sev in ("critical", "high"):
            ev.append({"type": "alert", "at": al["first_at"], "severity": sev, "source": str(al["source"])[:20]})
    return c, ev[:EVENT_CAP]


def services_state(cfg: Config, db: Database, now: float) -> dict[str, str]:
    from sentinel.canary.health import file_watcher_health, scheduler_health, watcher_health

    hb = {r["name"]: r for r in db.query("SELECT name, stopped_at, updated_epoch FROM heartbeats")}
    raw = {"canary-watcher": watcher_health(cfg, db, now).state, "file-watcher": file_watcher_health(cfg, db, now).state,
           "scheduler": scheduler_health(cfg, db, now).state}
    out = {}
    for name, state in raw.items():
        row = hb.get(name)
        beating = bool(row) and not row["stopped_at"] and now - (row["updated_epoch"] or 0) <= 180
        if state == "not_deployed":  # "no scans scheduled" is not "not running": say whether it runs
            state = "up" if beating else "off"
        out[_HEALTH_NAMES[name]] = "up" if state == "up" else "down" if state == "down" else "off"
    return out


@functools.lru_cache(maxsize=1)
def code_signed() -> str:
    """signed | unsigned | not checked (running from source). Checked once per process."""
    if not getattr(sys, "frozen", False):
        return "not checked"
    exe = sys.executable
    try:
        if sys.platform == "darwin":
            r = subprocess.run(["codesign", "--verify", "--strict", exe], capture_output=True, timeout=30)  # nosec B603 B607
            return "signed" if r.returncode == 0 else "unsigned"
        if sys.platform.startswith("win"):
            r = subprocess.run(["powershell", "-NoProfile", "-Command",  # nosec B603 B607
                                f"(Get-AuthenticodeSignature -LiteralPath '{exe}').Status"],
                               capture_output=True, text=True, timeout=30)
            return "signed" if r.stdout.strip() == "Valid" else "unsigned"
    except (OSError, subprocess.SubprocessError):
        return "not checked"
    return "unsigned"  # Linux bundles are not code-signed; their SHA-256 file and the update manifest cover them


def daily_body(cfg: Config, db: Database, now: float, kind: str = "daily",
               services: Callable[[], dict[str, str]] | None = None,
               doctor_counts: Callable[[], dict[str, int]] | None = None) -> dict[str, Any]:
    from sentinel import __version__, audit, update
    from sentinel.alerts.health import real_channels, test_send_status

    now = int(now)
    counts, events = window(db, _last_epoch(db), now)
    if doctor_counts is None:
        def doctor_counts() -> dict[str, int]:
            from sentinel import doctor

            c = doctor.summary(doctor.run(cfg, db, now))["counts"]
            return {"pass": c["PASS"], "warn": c["WARN"], "fail": c["FAIL"]}
    v = audit.verify(db)
    try:
        upd = bool(update.trusted_keys())
    except Exception:  # noqa: BLE001
        upd = False
    r = cfg.response
    return {"kind": kind, "version": __version__, "platform": platform_name(),
            "services": (services or (lambda: services_state(cfg, db, now)))(),
            "doctor": doctor_counts(),
            "real_send": {ch: st["state"] for ch, st in test_send_status(cfg, db).items()},
            "signing": {"code_signed": code_signed(), "update_key": upd},
            "audit": {"ok": v.ok, "head_id": v.head_id, "head_hash": v.head_hash},
            "config": {"response": {"enabled": r.enabled, "level": r.level, "dry_run": r.dry_run},
                       "auto_quarantine": cfg.quarantine.auto_quarantine,
                       "realtime_folders": len(cfg.realtime.paths),
                       "decoys": len(db.active_canaries()), "office_type": cfg.canary.office_type,
                       "alert_channels": sorted(real_channels(cfg)), "monitored_days": cfg.proof.monitored_days},
            "counts": counts, "events": events}


def record_daily(cfg: Config, db: Database, now: float | None = None, **kw: Any) -> dict[str, Any]:
    now = time.time() if now is None else now
    return append(db, daily_body(cfg, db, now, **kw), now=now)


def has_daily(db: Database, now: float) -> bool:
    day = _iso(now)[:10]
    return db.query_one("SELECT 1 FROM proof_chain WHERE kind='daily' AND substr(at,1,10)=? LIMIT 1", (day,)) is not None


def maybe_daily(cfg: Config, db: Database, now: float | None = None) -> bool:
    """Scheduler hook: the day's record, once per UTC day. Never raises into the scheduler."""
    try:
        now = time.time() if now is None else now
        if has_daily(db, now):
            return False
        record_daily(cfg, db, now)
        return True
    except Exception:  # noqa: BLE001
        from sentinel.logutil import swallowed

        swallowed("proof daily record")
        return False


def on_service(db: Database, kind: str, service: str, now: float | None = None) -> None:
    """Service start/stop: a light entry (no health check, no full audit verification). Never raises."""
    try:
        from sentinel import __version__

        now = int(time.time() if now is None else now)
        counts, events = window(db, _last_epoch(db), now)
        head = db.query_one("SELECT id, hash FROM audit_log ORDER BY id DESC LIMIT 1")
        append(db, {"kind": kind, "service": _HEALTH_NAMES.get(service, service), "version": __version__,
                    "platform": platform_name(),
                    "audit": {"ok": None, "head_id": head["id"] if head else 0, "head_hash": head["hash"] if head else ""},
                    "counts": counts, "events": events}, now=now)
    except Exception:  # noqa: BLE001
        from sentinel.logutil import swallowed

        swallowed(f"proof {kind} record")
