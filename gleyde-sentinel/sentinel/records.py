"""Supporting records for the monthly report: what Sentinel kept this month that an office can show
in a security risk assessment or audit (HIPAA-style areas: access, alerts, backups, audit log).

These are SUPPORTING RECORDS ONLY. Sentinel does not make an office HIPAA compliant, and nothing here
says it is. Compliance depends on many things Sentinel does not see (policies, training, business
associate agreements, physical security, the office's own backups, ...).
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

from sentinel.config import Config
from sentinel.db import Database
from sentinel.logutil import swallowed
from sentinel.monthly import bounds

DISCLAIMER = ("These are supporting records only. They can help with a HIPAA-style security risk assessment or "
              "audit, but they are not proof of compliance, and Gleyde Sentinel does not make this office "
              "HIPAA compliant. They cover only this computer and only what Sentinel itself does.")


@dataclass
class Record:
    area: str
    record: str
    this_month: str
    where: str

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def _n(db: Database, sql: str, *params: Any) -> int:
    row = db.query_one(sql, params)
    return int((row or {}).get("n") or 0)


def _events(db: Database, a: str, b: str, *names: str) -> tuple[int, str | None]:
    marks = ",".join("?" * len(names))
    row = db.query_one(f"SELECT COUNT(*) n, MAX(ts) last FROM audit_log WHERE event IN ({marks})"  # nosec B608 - placeholders only
                       " AND ts>=? AND ts<?", (*names, a, b))
    return int(row["n"] or 0), row["last"]


def _when(ts: str | None) -> str:
    return (ts or "")[:16].replace("T", " ")


def collect(cfg: Config, db: Database, month: str) -> list[Record]:
    a, b = bounds(month)
    out: list[Record] = []

    # ---- access ----
    logins, _ = _events(db, a, b, "login")
    failed, _ = _events(db, a, b, "login_failed")
    out.append(Record("Access", "Dashboard sign-ins", f"{logins} successful, {failed} failed",
                      "Audit log (login, login_failed)"))
    users, last = _events(db, a, b, "user_add", "user_remove", "user_change", "totp_enroll")
    out.append(Record("Access", "Dashboard user accounts added, removed or changed",
                      f"{users}" + (f" (last {_when(last)})" if last else ""), "Audit log (user_*)"))
    decoy = _n(db, "SELECT COUNT(*) n FROM canary_events WHERE occurred_at>=? AND occurred_at<?", a, b)
    ignored = _n(db, "SELECT COUNT(*) n FROM canary_events WHERE suppressed=1 AND occurred_at>=? AND occurred_at<?",
                 a, b)
    out.append(Record("Access", "Access to decoy files (who, when, which program when known)",
                      f"{decoy} event(s)" + (f", {ignored} from known-safe programs" if ignored else ""),
                      "Decoy event log (canary_events), Canaries page"))

    # ---- alerts ----
    alerts = _n(db, "SELECT COUNT(*) n FROM alerts WHERE first_at>=? AND first_at<?", a, b)
    crit = _n(db, "SELECT COUNT(*) n FROM alerts WHERE severity='critical' AND first_at>=? AND first_at<?", a, b)
    out.append(Record("Alerts", "Security alerts raised", f"{alerts} ({crit} critical)", "Alerts page"))
    sent = _n(db, "SELECT COUNT(*) n FROM alert_deliveries WHERE status='sent' AND at>=? AND at<?", a, b)
    failed_d = _n(db, "SELECT COUNT(*) n FROM alert_deliveries WHERE status='failed' AND at>=? AND at<?", a, b)
    out.append(Record("Alerts", "Alert messages delivered to email/SMS providers",
                      f"{sent} delivered, {failed_d} failed", "Alert delivery log (alert_deliveries)"))
    try:
        from sentinel.alerts.health import test_send_status

        proof = []
        for ch, st in test_send_status(cfg, db).items():
            good = st.get("good") or {}
            proof.append(f"{ch}: " + (f"confirmed received {_when(good.get('confirmed_at'))}"
                                      if st["state"] == "confirmed" else st["state"]))
        out.append(Record("Alerts", "Test message confirmed received by a person",
                          "; ".join(proof) or "no email/SMS alerts configured",
                          "sentinel alerts test-send / confirm (alert_test_sends)"))
    except Exception:  # noqa: BLE001
        swallowed("records: test sends")
    inc = _n(db, "SELECT COUNT(*) n FROM response_incidents WHERE at>=? AND at<?", a, b)
    out.append(Record("Alerts", "Automatic-response incidents (with what was done)", f"{inc}",
                      "sentinel response status (response_incidents)"))

    # ---- backups ----
    made, last = _events(db, a, b, "backup_create")
    restored, _ = _events(db, a, b, "backup_restore")
    out.append(Record("Backups", "Encrypted backups of Sentinel's own records",
                      f"{made} made" + (f" (last {_when(last)})" if last else "") + f", {restored} restored",
                      "Audit log (backup_create, backup_restore)"))
    out.append(Record("Backups", "Backups of the office's own files", "not tracked by Sentinel",
                      "Ask your backup provider for their report"))

    # ---- audit log ----
    entries = _n(db, "SELECT COUNT(*) n FROM audit_log WHERE ts>=? AND ts<?", a, b)
    try:
        from sentinel import audit

        v = audit.verify(db)
        integrity = (f"intact ({v.entries} entries checked)" if v.ok
                     else f"PROBLEMS FOUND ({len(v.problems)}): see sentinel audit verify")
    except Exception as exc:  # noqa: BLE001
        integrity = f"could not be checked: {type(exc).__name__}"
    out.append(Record("Audit log", "Tamper-evident log entries written", f"{entries}", "sentinel audit list"))
    out.append(Record("Audit log", "Integrity check of the whole log (at report time)", integrity,
                      "sentinel audit verify"))
    anchors, last = _events(db, a, b, "audit_anchor")
    out.append(Record("Audit log", "Off-machine copies of the log fingerprint",
                      f"{anchors}" + (f" (last {_when(last)})" if last else "") if anchors or cfg.audit.anchor_to
                      else "not set up", "[audit] anchor_to emails"))
    changes, last = _events(db, a, b, "config_accept", "config_changed")
    out.append(Record("Audit log", "Changes to Sentinel's settings",
                      f"{changes}" + (f" (last {_when(last)})" if last else ""), "Audit log (config_*)"))

    # ---- malware protection ----
    scans = _n(db, "SELECT COUNT(*) n FROM scans WHERE started_at>=? AND started_at<?", a, b)
    quar = _n(db, "SELECT COUNT(*) n FROM quarantine WHERE quarantined_at>=? AND quarantined_at<?", a, b)
    rest, _ = _events(db, a, b, "restore")
    out.append(Record("Malware protection", "Scans, files locked away, files released",
                      f"{scans} scans, {quar} quarantined, {rest} restored", "Scans and Quarantine pages"))
    return out


def as_dicts(records: list[Record]) -> list[dict[str, Any]]:
    return [r.as_dict() for r in records]
