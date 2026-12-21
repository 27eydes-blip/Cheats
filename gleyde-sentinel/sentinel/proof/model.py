"""The Proof Report's rules, as pure functions: hashing, the daily-record chain, the month summary and the limits.

Standard library only, on purpose. `sentinel proof generate` and `sentinel proof verify` both call these, so a
verifier on another computer recomputes every number in a report from the signed daily records and compares.
A report whose summary does not follow from its records fails verification, even if its signature is valid.
"""

from __future__ import annotations

import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from typing import Any

SCHEMA = "gleyde-proof/1"
GENESIS = "0" * 64
SERVICES = ("decoy_watcher", "file_watcher", "scheduler")
SERVICE_NAMES = {"decoy_watcher": "decoy watcher", "file_watcher": "file watcher", "scheduler": "scheduler"}
COUNT_KEYS = ("scans", "files_scanned", "quarantines", "decoy_events", "response_incidents", "response_actions",
              "alerts_critical", "alerts_high", "alerts_medium", "alerts_info")
STATEMENT = ("Supporting records only. This report shows what Gleyde Sentinel recorded on the machines listed. It is "
             "not a certification and does not show compliance with HIPAA, SOC 2, PCI DSS, any insurance "
             "requirement or any other standard.")


def canon(obj: Any) -> bytes:
    """The one byte form everything is hashed and signed in. No floats are ever put in signed data."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()


def sha256_hex(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def entry_hash(prev: str, body: dict[str, Any]) -> str:
    return sha256_hex(prev.encode() + b"\n" + canon(body))


def key_fp(pub_raw: bytes) -> str:
    """Short, readable fingerprint of a raw Ed25519 public key: 16 hex digits in groups of 4."""
    h = hashlib.sha256(pub_raw).hexdigest()[:16].upper()
    return "-".join(h[i:i + 4] for i in range(0, 16, 4))


def short_code(report_hash: str) -> str:
    """What is printed on the PDF for a person to compare: the first 20 hex digits of the report hash."""
    h = report_hash[:20].upper()
    return "-".join(h[i:i + 4] for i in range(0, 20, 4))


# ---- period --------------------------------------------------------------------------------------------------
def month_period(month: str, now: float) -> dict[str, Any]:
    """UTC calendar month. A month still in progress ends at the start of today (UTC) and is marked partial."""
    y, m = (int(x) for x in month.split("-"))
    start = datetime(y, m, 1, tzinfo=timezone.utc)
    end = datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=timezone.utc)
    today = datetime.fromtimestamp(now, timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    if start >= today:
        raise ValueError(f"{month} has not started yet (or started today): nothing to report")
    partial = end > today
    end = min(end, today)
    return {"month": f"{y:04d}-{m:02d}", "start": int(start.timestamp()), "end": int(end.timestamp()),
            "partial": partial, "days": "UTC"}


def days_of(period: dict[str, Any]) -> list[date]:
    d = datetime.fromtimestamp(period["start"], timezone.utc).date()
    end = datetime.fromtimestamp(period["end"], timezone.utc).date()
    out = []
    while d < end:
        out.append(d)
        d += timedelta(days=1)
    return out


def _day(epoch: int) -> date:
    return datetime.fromtimestamp(epoch, timezone.utc).date()


# ---- chain ---------------------------------------------------------------------------------------------------
def check_chain(entries: list[dict[str, Any]], start_hash: str, machine_id: str) -> list[str]:
    """Hash links only (signatures are checked by the verifier). Returns problems; [] means intact."""
    problems = []
    prev = start_hash
    last_seq = None
    for e in entries:
        body = e.get("body") or {}
        if last_seq is not None and e.get("seq") != last_seq + 1:
            problems.append(f"record(s) missing after record {last_seq} (deleted, or the log was swapped)")
        if body.get("seq") != e.get("seq"):
            problems.append(f"record {e.get('seq')}: its number was changed")
        if body.get("machine_id") != machine_id:
            problems.append(f"record {e.get('seq')}: belongs to a different machine")
        if e.get("prev") != prev:
            problems.append(f"record {e.get('seq')}: does not follow on from the record before it")
        if entry_hash(e.get("prev", ""), body) != e.get("hash"):
            problems.append(f"record {e.get('seq')}: its contents were changed after it was written")
        prev = e.get("hash", "")
        last_seq = e.get("seq") if isinstance(e.get("seq"), int) else last_seq
    return problems


# ---- summary -------------------------------------------------------------------------------------------------
def _expected(d: date, monitored_days: str) -> bool:
    return monitored_days != "weekdays" or d.weekday() < 5


def summarize(entries: list[dict[str, Any]], period: dict[str, Any], monitored_days: str,
              chain_problems: list[str] | None = None) -> dict[str, Any]:
    """Everything in the report's summary, computed from the daily records alone."""
    bodies = [e["body"] for e in entries if period["start"] <= e["body"]["epoch"] < period["end"]]
    by_day: dict[date, list[dict[str, Any]]] = {}
    for b in bodies:
        by_day.setdefault(_day(b["epoch"]), []).append(b)

    gaps, monitored, expected = [], 0, 0
    for d in days_of(period):
        if not _expected(d, monitored_days):
            continue
        expected += 1
        day = by_day.get(d, [])
        daily = [b for b in day if b["kind"] == "daily"]
        reason = None
        if not day:
            reason = "no record: the machine was off, Sentinel was not running, or the record was removed"
        elif not daily:
            reason = "Sentinel ran but its daily check did not (the scheduler service was not running)"
        else:
            last = daily[-1]
            down = [SERVICE_NAMES[s] for s in SERVICES if last["services"].get(s) == "down"]
            if down:
                reason = "service down at the daily check: " + ", ".join(down)
            elif last.get("audit", {}).get("ok") is False:
                reason = "the audit log failed its integrity check"
        if reason:
            gaps.append({"date": d.isoformat(), "reason": reason})
        else:
            monitored += 1
    pct = f"{(100 * monitored / expected):.1f}" if expected else "0.0"

    counts = {k: 0 for k in COUNT_KEYS}
    events: list[dict[str, Any]] = []
    for b in bodies:
        for k in COUNT_KEYS:
            counts[k] += int((b.get("counts") or {}).get(k, 0))
        events.extend(b.get("events") or [])
    events.sort(key=lambda x: (x.get("at", ""), x.get("type", "")))

    dailies = [b for b in bodies if b["kind"] == "daily"]
    last = dailies[-1] if dailies else (bodies[-1] if bodies else None)
    audit_fail_days = sorted({_day(b["epoch"]).isoformat() for b in dailies if b.get("audit", {}).get("ok") is False})
    heads = [b["audit"] for b in bodies if b.get("audit", {}).get("head_id") is not None]
    unsigned = sum(1 for e in entries if period["start"] <= e["body"]["epoch"] < period["end"] and not e.get("sig"))
    rotations = [b for b in bodies if b["kind"] == "key_rotation"]
    replaced = [b for b in bodies if b["kind"] == "key_replaced"]

    reasons = []
    if chain_problems:
        reasons.append("the record chain is broken: " + "; ".join(chain_problems[:3]))
    if gaps:
        reasons.append(f"{len(gaps)} of {expected} expected day(s) not fully monitored (listed under Gaps)")
    if audit_fail_days:
        reasons.append("the audit log failed its integrity check on " + ", ".join(audit_fail_days[:5]))
    if last and last.get("doctor") and last["doctor"].get("fail"):
        reasons.append(f"the last health check found {last['doctor']['fail']} problem(s)")
    if last and not _send_confirmed(last):
        reasons.append("delivery of a real alert to a person has not been confirmed")
    if replaced:
        reasons.append("the report-signing key was replaced without the old key on "
                       + ", ".join(_day(b["epoch"]).isoformat() for b in replaced))
    if counts["decoy_events"]:
        reasons.append(f"{counts['decoy_events']} decoy-file event(s) were recorded (listed under Events)")
    if counts["response_actions"]:
        reasons.append(f"automatic response took or logged {counts['response_actions']} action(s)")
    if not bodies:
        reasons.append("there are no records for this period")
    status = "Needs attention" if reasons else "Monitored as expected"

    return {"days_in_period": len(days_of(period)), "days_expected": expected, "days_monitored": monitored,
            "coverage_pct": pct, "monitored_days": monitored_days, "gaps": gaps, "counts": counts,
            "events": events, "records": len(bodies), "unsigned_records": unsigned,
            "key_rotations": [{"at": b["at"], "new_key": b.get("new_key_fp")} for b in rotations],
            "key_replacements": [{"at": b["at"], "new_key": b.get("new_key_fp"), "old_key": b.get("replaced_key_fp")}
                                 for b in replaced],
            "audit": {"start": heads[0] if heads else None, "end": heads[-1] if heads else None,
                      "failed_days": audit_fail_days},
            "state_at_end": _state(last), "status": status, "reasons": reasons}


def _send_confirmed(b: dict[str, Any]) -> bool:
    sends = b.get("real_send") or {}
    return bool(sends) and all(v == "confirmed" for v in sends.values())


def _state(b: dict[str, Any] | None) -> dict[str, Any] | None:
    if not b:
        return None
    return {k: b.get(k) for k in ("at", "version", "platform", "services", "doctor", "real_send", "signing",
                                   "config")}


# ---- limits --------------------------------------------------------------------------------------------------
def limits(summary: dict[str, Any], declared: dict[str, Any], kind: str = "machine") -> list[str]:
    """The "Limits of this report" section, generated from the records: it changes when conditions change."""
    st = summary.get("state_at_end") or {}
    out = [STATEMENT]
    signing = st.get("signing") or {}
    code = signing.get("code_signed")
    if code == "signed":
        out.append("The installed copy of Sentinel was code-signed when last checked.")
    elif code == "unsigned":
        out.append("The installed copy of Sentinel is not code-signed, so the operating system cannot confirm who "
                   "published it.")
    else:
        out.append("Whether the installed copy of Sentinel is code-signed was not checked (it runs from source).")
    if not signing.get("update_key"):
        out.append("Signed automatic updates are not set up (no update-signing key is installed).")
    rev = (declared or {}).get("independent_review") or ""
    out.append(f"Independent review, as stated by the operator (not checked by Sentinel): {rev}." if rev else
               "Sentinel has not been reviewed by an independent security firm.")
    out.append("There is no real-world detection rate: Sentinel's scanner has been measured on synthetic test "
               "samples only. A quiet month does not show that nothing harmful was present.")
    resp = ((st.get("config") or {}).get("response") or {})
    if not resp.get("enabled"):
        out.append("Automatic response was off: Sentinel alerts people but does not act on its own.")
    elif resp.get("dry_run"):
        out.append("Automatic response was in dry-run mode: it logs what it would have done and does nothing.")
    else:
        out.append(f"Automatic response was live at level {resp.get('level')}. It acts only after a decoy file is "
                   "touched and a second signal confirms it. It is a tripwire, not a blocker: files changed before "
                   "it acts may already be damaged.")
    plat = st.get("platform") or ""
    if plat == "windows":
        out.append("On Windows, decoy files report changes (writes, renames, deletions), not reads, and the program "
                   "responsible is often not identified.")
    elif plat == "macos":
        out.append("On macOS, the program that touched a decoy file is often not identified.")
    elif plat == "linux":
        out.append("On Linux, the program that touched a decoy file is identified when Sentinel runs with "
                   "administrator rights; otherwise it may not be.")
    if not st or not _send_confirmed(st):
        out.append("No real alert delivered to a person has been confirmed, so alerts may not have reached anyone.")
    if summary.get("gaps"):
        out.append(f"Coverage was {summary['coverage_pct']}% of expected days; gaps are listed with their dates.")
    if summary.get("monitored_days") == "weekdays":
        out.append("Only weekdays (Monday-Friday, UTC) were expected to be monitored; weekends are not counted.")
    if summary.get("unsigned_records"):
        out.append(f"{summary['unsigned_records']} daily record(s) were not signed (no report key was readable "
                   "when they were written); they are still hash-chained.")
    if summary.get("key_rotations"):
        out.append("The report-signing key was changed during the period; each change is signed by the old key.")
    if summary.get("key_replacements"):
        out.append("The report-signing key was replaced during the period without the old key (lost or removed). "
                   "Records after that point are linked to earlier ones only by the hash chain, not by a signature "
                   "from the old key.")
    out.append("Records are signed by a key kept on the machine itself. Someone with administrator rights on that "
               "machine could create false records; monthly off-machine anchoring (emailing the report code) "
               "limits back-dating.")
    out.append("Times come from the machine's own clock. Days are UTC days.")
    out.append("Event counts come from the daily record that follows each event, so events in the last hours of a "
               "month can appear in the next month's report.")
    out.append("The detailed audit log stays on the machine. Its integrity was checked there each day (shown "
               "per day); an offline verifier checks the signed daily records, not the full log.")
    if kind == "bundle":
        out.append("Each machine's records were checked separately; the combined figures are simple totals.")
    return out
