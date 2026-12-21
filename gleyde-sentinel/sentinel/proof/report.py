"""`sentinel proof generate | bundle | anchor`: build, sign and write Proof Reports (docs/sentinel/PROOF-REPORT.md).

A report is a JSON document {format, payload, report_hash, signature} plus a PDF made from the same payload. The
payload holds the month's signed daily records; the summary and limits are computed from them by
sentinel/proof/model.py, which is exactly what the verifier recomputes. The shareable edition holds nothing that
names a file, folder, person or computer; the internal edition adds those details for Gleyde's own use.
"""

from __future__ import annotations

import base64
import json
import re
import secrets
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sentinel.config import Config
from sentinel.db import Database
from sentinel.proof import chain as C
from sentinel.proof import keys as K
from sentinel.proof import model as M
from sentinel.proof import verify as V


class ProofError(Exception):
    pass


def _sign(payload: dict[str, Any], key: Any) -> dict[str, Any]:
    h = M.sha256_hex(M.canon(payload))
    return {"format": M.SCHEMA, "payload": payload, "report_hash": h,
            "signature": {"alg": "Ed25519", "key_fp": K.fingerprint(key), "public_key": K.pub_b64(key),
                          "sig": base64.b64encode(key.sign(h.encode())).decode()}}


def _key() -> Any:
    try:
        key = K.load()
    except K.ProofKeyError as e:
        raise ProofError(str(e)) from None
    if key is None:
        raise ProofError("no readable report-signing key: run as root / Administrator, or create one with "
                         "`sentinel proof key generate` (docs/sentinel/PROOF-REPORT.md)")
    return key


def label(cfg: Config, mid: str) -> str:
    return cfg.proof.machine_label or f"Machine {mid[:8]}"


def build(cfg: Config, db: Database, month: str, edition: str = "shareable", now: float | None = None,
          key: Any = None) -> dict[str, Any]:
    if edition not in ("shareable", "internal"):
        raise ProofError("edition must be shareable or internal")
    now = time.time() if now is None else now
    try:
        period = M.month_period(month, now)
    except ValueError as e:
        raise ProofError(str(e)) from None
    key = key or _key()
    mid = C.machine_id(db)
    allv = C.entries(db)
    inside = [e for e in allv if period["start"] <= e["body"]["epoch"] < period["end"]]
    before = [e for e in allv if e["body"]["epoch"] < period["start"]]
    if inside:
        start_hash = inside[0]["prev"]
    else:
        start_hash = before[-1]["hash"] if before else M.GENESIS
    # Include everything from the first record of the period to the last one, so a hole shows up as a hole.
    if inside:
        lo, hi = inside[0]["seq"], inside[-1]["seq"]
        inside = [e for e in allv if lo <= e["seq"] <= hi]
    problems = M.check_chain(inside, start_hash, mid)
    declared = {"independent_review": cfg.proof.independent_review, "monitored_days": cfg.proof.monitored_days}
    summary = M.summarize(inside, period, cfg.proof.monitored_days, problems)
    keys = {e["key"]: None for e in inside if e.get("key")}
    hist = {x["fp"]: x["public_key"] for x in K.history()}
    hist[K.fingerprint(key)] = K.pub_b64(key)
    for e in inside:
        if e["body"].get("kind") in ("key_rotation", "key_replaced"):
            hist[e["body"]["new_key_fp"]] = e["body"]["new_public_key"]
    missing = [fp for fp in keys if fp not in hist]
    if missing:
        raise ProofError(f"public key(s) {', '.join(missing)} used by the records are unknown to this machine "
                         f"({K.history_path()} is missing them)")
    payload: dict[str, Any] = {
        "kind": "machine", "edition": edition, "period": period,
        "generated_at": datetime.fromtimestamp(now, timezone.utc).isoformat(timespec="seconds"),
        "machine": {"id": mid, "label": label(cfg, mid), "platform": C.platform_name()},
        "declared": declared, "keys": {fp: hist[fp] for fp in keys},
        "chain": {"start_hash": start_hash, "end_hash": inside[-1]["hash"] if inside else start_hash,
                  "entries": inside},
        "summary": summary, "limits": M.limits(summary, declared, "machine")}
    if edition == "internal":
        payload["internal"] = internal_details(db, period)
    return _sign(payload, key)


def internal_details(db: Database, period: dict[str, Any]) -> dict[str, Any]:
    """Names and paths, for Gleyde's own files only. Never in the shareable edition."""
    import socket

    a = datetime.fromtimestamp(period["start"], timezone.utc).isoformat(timespec="seconds")
    b = datetime.fromtimestamp(period["end"], timezone.utc).isoformat(timespec="seconds")
    return {
        "hostname": socket.gethostname(),
        "decoy_events": db.query("SELECT occurred_at, event_type, path, process, exe, username FROM canary_events "
                                 "WHERE occurred_at>=? AND occurred_at<? ORDER BY id LIMIT 500", (a, b)),
        "quarantines": db.query("SELECT quarantined_at, original_path, score, status FROM quarantine WHERE "
                                "quarantined_at>=? AND quarantined_at<? ORDER BY id LIMIT 500", (a, b)),
        "alerts": db.query("SELECT first_at, severity, source, title FROM alerts WHERE first_epoch>=? AND "
                           "first_epoch<? ORDER BY id LIMIT 500", (period["start"], period["end"])),
        "response_incidents": db.query("SELECT at, level, dry_run, status, notes FROM response_incidents WHERE "
                                       "epoch>=? AND epoch<? ORDER BY id", (period["start"], period["end"])),
    }


def bundle(cfg: Config, docs: list[dict[str, Any]], key: Any = None, now: float | None = None) -> dict[str, Any]:
    """Several machines' signed reports in one report. Each must verify on its own first."""
    if not docs:
        raise ProofError("no reports to bundle")
    for d in docs:
        r = V.verify(d)
        if not r.ok:
            raise ProofError("a report did not verify, so it was not bundled: " + "; ".join(r.problems[:3]))
        if d["payload"].get("kind") != "machine":
            raise ProofError("only single-machine reports can be bundled")
        if d["payload"].get("edition") != "shareable":
            raise ProofError("bundle shareable editions only (internal editions contain names and paths)")
    months = {d["payload"]["period"]["month"] for d in docs}
    if len(months) != 1:
        raise ProofError(f"the reports cover different months: {', '.join(sorted(months))}")
    ids = [d["payload"]["machine"]["id"] for d in docs]
    if len(set(ids)) != len(ids):
        raise ProofError("the same machine is included twice")
    now = time.time() if now is None else now
    payloads = [d["payload"] for d in docs]
    payload = {"kind": "bundle", "edition": "shareable", "period": payloads[0]["period"],
               "generated_at": datetime.fromtimestamp(now, timezone.utc).isoformat(timespec="seconds"),
               "machines": docs, "summary": V.bundle_summary(payloads), "limits": V.bundle_limits(payloads)}
    return _sign(payload, key or _key())


def _slug(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-").lower()[:40] or "machine"


def write(doc: dict[str, Any], out_dir: Path) -> tuple[Path, Path]:
    p = doc["payload"]
    name = (f"proof-{p['period']['month']}-" + (_slug(p["machine"]["label"]) if p["kind"] == "machine" else
                                               f"{p['summary']['machines']}-machines") + f"-{p['edition']}")
    out_dir.mkdir(parents=True, exist_ok=True)
    js = out_dir / f"{name}.json"
    js.write_text(json.dumps(doc, indent=1, sort_keys=True), encoding="utf-8")
    pdf = out_dir / f"{name}.pdf"
    from sentinel.proof.pdf import render

    render(doc, pdf)
    return js, pdf


# ---- anchoring -----------------------------------------------------------------------------------------------
def _der_len(n: int) -> bytes:
    if n < 0x80:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(b)]) + b


def _der(tag: int, body: bytes) -> bytes:
    return bytes([tag]) + _der_len(len(body)) + body


def timestamp_request(report_hash: str, nonce: int | None = None) -> bytes:
    """An RFC 3161 TimeStampReq (DER) for the report hash: send it to any time-stamping authority by hand."""
    sha256_oid = bytes.fromhex("0609608648016503040201")  # 2.16.840.1.101.3.4.2.1
    alg = _der(0x30, sha256_oid + bytes.fromhex("0500"))
    imprint = _der(0x30, alg + _der(0x04, bytes.fromhex(report_hash)))
    nonce = secrets.randbits(63) if nonce is None else nonce
    nb = nonce.to_bytes((nonce.bit_length() + 8) // 8 or 1, "big")
    return _der(0x30, _der(0x02, b"\x01") + imprint + _der(0x02, nb) + bytes.fromhex("0101ff"))


def anchor(cfg: Config, db: Database, doc: dict[str, Any], out_dir: Path) -> dict[str, Any]:
    """Email the report code to the owner (through the normal alert email, so dry-run rules apply) and write an
    RFC 3161 request file. Nothing is sent to a time-stamping authority automatically."""
    from sentinel import audit
    from sentinel.config import alert_recipients
    from sentinel.alerts.transports import DeliveryError, Message, build_transports

    p = doc["payload"]
    h = doc["report_hash"]
    who = p["machine"]["label"] if p["kind"] == "machine" else f"{p['summary']['machines']} machines"
    tsq = out_dir / f"proof-{p['period']['month']}-{_slug(who)}.tsq"
    out_dir.mkdir(parents=True, exist_ok=True)
    tsq.write_bytes(timestamp_request(h))
    body = "\n".join([
        f"Gleyde Sentinel Proof Report for {p['period']['month']} ({who}).",
        f"Status: {p['summary']['status']}. Coverage: {p['summary']['coverage_pct']}%.",
        "",
        f"Report code: {M.short_code(h)}",
        f"Full report hash: {h}",
        f"Signed by key: {doc['signature']['key_fp']}",
        "",
        "Keep this email. It is an off-machine record of the report as it was on the day it was made: a report",
        "changed later will not match this hash. Check a report with: sentinel proof verify <report>.json",
    ])
    to = alert_recipients(cfg, "email")
    result = {"tsq": str(tsq), "emailed": False, "recipients": len(to), "error": None}
    if not to:
        result["error"] = "no email recipients are configured ([alerts] email_to)"
    else:
        try:
            t = build_transports(cfg)["email"]
            t.send(Message("email", f"Proof Report {p['period']['month']}: code {M.short_code(h)}", body, to))
            result["emailed"] = True
            result["transport"] = getattr(t, "name", "email")
        except (DeliveryError, KeyError, OSError) as e:
            result["error"] = str(e)[:300]
    audit.record(db, "proof_report", "cli", action="anchor", month=p["period"]["month"], hash=h,
                 emailed=result["emailed"])
    return result
