"""The alert pipeline.

    sources (sources.py) -> AlertInput
      -> grouped (more than group_threshold from one source in one check -> one alert)
      -> deduplicated (same source + subject within dedup_window: count += 1, nothing sent)
      -> routed by severity ([alerts] routes): sms / email now, or the daily digest
      -> rate-limited per channel per hour (over the limit: into the next digest, never dropped)
      -> transport (dry-run unless configured), every attempt recorded in alert_deliveries

Every alert is stored in SQLite and shown on the dashboard whatever its route.
Messages carry paths, hashes, scores, rule names and process names: never file
contents, never command lines, never credentials (all text is redacted).
"""

from __future__ import annotations

import socket
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Callable

from sentinel.alerts.redact import redact
from sentinel.alerts.transports import DeliveryError, Message, Transport, build_transports
from sentinel.config import Config
from sentinel.db import Database, utcnow

SEVERITY_ORDER = {"critical": 0, "high": 1, "medium": 2, "info": 3}
# Default severity per source ([alerts] severity_overrides changes them).
SOURCE_SEVERITY = {
    "canary": "critical",
    "quarantine": "high",
    "yara_high": "high",
    "watcher_down": "high",
    "scan_failed": "high",
    "key_missing": "high",
    "scan_partial": "medium",
    "scan_missed": "medium",
    "ruleset_sync_failed": "medium",
    "scan_skipped": "info",
    "recovered": "info",
    "report": "info",
    "test": "info",
}
SMS_MAX = 300
DETAIL_MAX_LINES = 15


@dataclass
class AlertInput:
    source: str
    key: str  # subject: what makes two alerts "identical" (with the source)
    title: str
    detail: list[str] = field(default_factory=list)
    severity: str | None = None  # None: SOURCE_SEVERITY / overrides


@dataclass
class CheckResult:
    raised: list[dict[str, Any]] = field(default_factory=list)  # new alerts
    collapsed: int = 0  # duplicates folded into an existing alert
    deliveries: list[dict[str, Any]] = field(default_factory=list)
    digest: dict[str, Any] | None = None
    errors: list[str] = field(default_factory=list)


def _local_hhmm(ts: float) -> str:
    return datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M")


class AlertEngine:
    def __init__(self, cfg: Config, db: Database, transports: dict[str, Transport] | None = None,
                 clock: Callable[[], float] = time.time, log: Callable[[str], None] = lambda m: None) -> None:
        self.cfg = cfg
        self.a = cfg.alerts
        self.db = db
        self.transports = transports if transports is not None else build_transports(cfg)
        self.clock = clock
        self.log = log
        self.host = socket.gethostname()

    # ---- raising ------------------------------------------------------------------------
    def severity_of(self, inp: AlertInput) -> str:
        return self.a.severity_overrides.get(inp.source) or inp.severity or SOURCE_SEVERITY.get(inp.source, "medium")

    def raise_alert(self, inp: AlertInput, result: CheckResult | None = None) -> tuple[dict[str, Any], bool]:
        """Store (or collapse) one alert and deliver it if it is new. Returns (row, new)."""
        result = result or CheckResult()
        now = self.clock()
        sev = self.severity_of(inp)
        dedup = f"{inp.source}:{inp.key}"[:500]
        title = redact(inp.title)[:300]
        detail = "\n".join(redact(d)[:500] for d in inp.detail[:DETAIL_MAX_LINES])
        window = self.a.dedup_window_minutes * 60
        row = self.db.query_one("SELECT * FROM alerts WHERE dedup_key=? AND first_epoch>=? ORDER BY id DESC LIMIT 1",
                                (dedup, now - window))
        if row:
            self.db.execute("UPDATE alerts SET count=count+1, last_at=?, last_epoch=? WHERE id=?",
                            (utcnow(), now, row["id"]))
            result.collapsed += 1
            return self.db.query_one("SELECT * FROM alerts WHERE id=?", (row["id"],)), False  # type: ignore
        cur = self.db.execute(
            "INSERT INTO alerts(dedup_key, source, severity, title, detail, host, first_at, last_at, first_epoch,"
            " last_epoch, count, digest_pending) VALUES (?,?,?,?,?,?,?,?,?,?,1,0)",
            (dedup, inp.source, sev, title, detail, self.host, utcnow(), utcnow(), now, now))
        alert = self.db.query_one("SELECT * FROM alerts WHERE id=?", (cur.lastrowid,))
        assert alert is not None
        result.raised.append(alert)
        self._route(alert, result)
        return alert, True

    # ---- routing and delivery -------------------------------------------------------------
    def _route(self, alert: dict[str, Any], result: CheckResult) -> None:
        to_digest = False
        for ch in self.a.routes.get(alert["severity"], []):
            if ch == "digest":
                to_digest = True
                continue
            status = self._deliver(ch, "immediate", self._message(ch, alert), alert_id=alert["id"], result=result)
            if status in ("rate_limited", "failed"):
                to_digest = True  # not lost: the digest carries it
        if to_digest:
            self.db.execute("UPDATE alerts SET digest_pending=1 WHERE id=?", (alert["id"],))

    def _sent_last_hour(self, channel: str) -> int:
        return self.db.query_one(
            "SELECT COUNT(*) n FROM alert_deliveries WHERE channel=? AND kind='immediate' AND epoch>=?"
            " AND status IN ('sent', 'dry-run')", (channel, self.clock() - 3600))["n"]

    def _deliver(self, channel: str, kind: str, msg: Message, alert_id: int | None = None,
                 result: CheckResult | None = None) -> str:
        transport = self.transports.get(channel)
        error = ""
        if transport is None:
            status, error = "failed", f"no transport for channel {channel}"
        elif kind == "immediate" and self._sent_last_hour(channel) >= int(self.a.rate_limit_per_hour.get(channel, 10**9)):
            status = "rate_limited"
            error = f"more than {self.a.rate_limit_per_hour[channel]} {channel} message(s) in the last hour"
        else:
            msg.to = list(self.a.sms_to if channel == "sms" else self.a.email_to)
            try:
                transport.send(msg)
                status = "sent" if transport.real else "dry-run"
            except DeliveryError as exc:
                status, error = "failed", str(exc)
            except Exception as exc:  # noqa: BLE001 - a transport bug must not stop the pipeline
                status, error = "failed", redact(f"{type(exc).__name__}: {exc}")
        error = redact(error)[:500]
        cur = self.db.execute(
            "INSERT INTO alert_deliveries(alert_id, channel, kind, transport, at, epoch, status, error)"
            " VALUES (?,?,?,?,?,?,?,?)",
            (alert_id, channel, kind, getattr(transport, "name", "-"), utcnow(), self.clock(), status, error))
        row = self.db.query_one("SELECT * FROM alert_deliveries WHERE id=?", (cur.lastrowid,))
        if result is not None and row:
            result.deliveries.append(row)
        if status == "failed":
            self.log(f"alert delivery failed ({channel}): {error}")
        return status

    def _message(self, channel: str, alert: dict[str, Any]) -> Message:
        sev = alert["severity"].upper()
        if channel == "sms":
            text = f"Gleyde Sentinel {sev} on {alert['host']}: {alert['title']}"
            return Message("sms", "", redact(text)[:SMS_MAX])
        lines = [alert["title"], "", f"Severity: {sev}", f"Source:   {alert['source']}", f"Host:     {alert['host']}",
                 f"Time:     {alert['first_at']} (UTC)"]
        if alert["count"] > 1:
            lines.append(f"Seen:     {alert['count']} times, last {alert['last_at']}")
        if alert["detail"]:
            lines += ["", alert["detail"]]
        lines += ["", "Details: the Sentinel dashboard on that machine (sentinel dashboard, 127.0.0.1 only).",
                  "This message contains paths and hashes only, never file contents."]
        return Message("email", redact(f"[Gleyde Sentinel] {sev}: {alert['title']}")[:200], redact("\n".join(lines)))

    # ---- digest ----------------------------------------------------------------------------
    def _digest_due(self, now: float) -> bool:
        h, m = (int(x) for x in self.a.digest_time.split(":"))
        today = datetime.fromtimestamp(now).replace(hour=h, minute=m, second=0, microsecond=0)
        slot = today if datetime.fromtimestamp(now) >= today else today - timedelta(days=1)
        last = float(self.db.get_setting("alerts_last_digest_epoch") or 0)
        return last < slot.timestamp()

    def send_digest(self, force: bool = False, result: CheckResult | None = None) -> dict[str, Any] | None:
        """The daily summary: every alert routed to the digest, rate-limited or failed since
        the last one. Nothing is sent when there is nothing to report."""
        now = self.clock()
        if not force and not self._digest_due(now):
            return None
        since = float(self.db.get_setting("alerts_last_digest_epoch") or 0)
        pending = self.db.query("SELECT * FROM alerts WHERE digest_pending=1 ORDER BY severity, id")
        totals = self.db.query("SELECT severity, COUNT(*) n, SUM(count) c FROM alerts WHERE first_epoch>? "
                               "GROUP BY severity", (since,))
        self.db.set_setting("alerts_last_digest_epoch", str(now))
        if not pending:
            return {"sent": False, "alerts": 0}
        pending.sort(key=lambda r: (SEVERITY_ORDER.get(r["severity"], 9), r["id"]))
        tot = ", ".join(f"{t['severity']} {t['n']}" for t in sorted(totals, key=lambda t: SEVERITY_ORDER.get(
            t["severity"], 9))) or "none"
        lines = [f"Gleyde Sentinel daily digest for {self.host}", f"Alerts since the last digest: {tot}", ""]
        for r in pending[:100]:
            cnt = f" (x{r['count']})" if r["count"] > 1 else ""
            lines.append(f"[{r['severity'].upper()}] {r['first_at']}  {r['title']}{cnt}")
        if len(pending) > 100:
            lines.append(f"... and {len(pending) - 100} more on the dashboard")
        lines += ["", "Paths and hashes only, never file contents. Details: sentinel dashboard (127.0.0.1)."]
        body = redact("\n".join(lines))
        ok = False
        for ch in self.a.digest_channels:
            msg = Message(ch, f"[Gleyde Sentinel] daily digest: {len(pending)} alert(s)",
                          body if ch == "email" else body[:SMS_MAX])
            if self._deliver(ch, "digest", msg, result=result) in ("sent", "dry-run"):
                ok = True
        if ok:
            ids = [r["id"] for r in pending]
            self.db.execute(f"UPDATE alerts SET digest_pending=0, digest_sent_at=? WHERE id IN "
                            f"({','.join('?' * len(ids))})", (utcnow(), *ids))
        else:  # nothing went out: keep them for the next digest, try again next check
            self.db.set_setting("alerts_last_digest_epoch", str(since))
        out = {"sent": ok, "alerts": len(pending)}
        if result is not None:
            result.digest = out
        return out

    # ---- the check ---------------------------------------------------------------------------
    def check(self) -> CheckResult:
        from sentinel.alerts import sources

        result = CheckResult()
        if not self.a.enabled:
            return result
        inputs: list[AlertInput] = []
        for name, fn in sources.SOURCES:
            try:
                inputs += fn(self.cfg, self.db, self.clock())
            except Exception as exc:  # noqa: BLE001 - one broken source must not silence the others
                result.errors.append(redact(f"source {name}: {type(exc).__name__}: {exc}"))
        for inp in self._group(inputs):
            self.raise_alert(inp, result)
        try:
            self.send_digest(result=result)
        except Exception as exc:  # noqa: BLE001
            result.errors.append(redact(f"digest: {type(exc).__name__}: {exc}"))
        for e in result.errors:
            self.log(e)
        return result

    def _group(self, inputs: list[AlertInput]) -> list[AlertInput]:
        """A burst (e.g. a full scan finding 300 files) becomes one alert per source."""
        by_src: dict[str, list[AlertInput]] = {}
        for i in inputs:
            by_src.setdefault(i.source, []).append(i)
        out: list[AlertInput] = []
        for src, items in by_src.items():
            if len(items) <= max(1, self.a.group_threshold):
                out += items
                continue
            sev = min((self.severity_of(i) for i in items), key=lambda s: SEVERITY_ORDER.get(s, 9))
            out.append(AlertInput(src, f"group:{items[0].key}", f"{len(items)} new {src.replace('_', ' ')} alerts",
                                  [i.title for i in items[:DETAIL_MAX_LINES - 1]]
                                  + ([f"... and {len(items) - DETAIL_MAX_LINES + 1} more on the dashboard"]
                                     if len(items) > DETAIL_MAX_LINES - 1 else []), sev))
        return out


# ---- running the check from long-lived processes ------------------------------------------------
_running = threading.Lock()


def maybe_check(cfg: Config, db: Database, force: bool = False,
                engine_factory: Callable[[Config, Database], AlertEngine] | None = None) -> CheckResult | None:
    """Run one alert check if ``check_interval`` passed since the last one (any process).
    A cross-process file lock makes sure two processes never check at the same time."""
    from sentinel.schedule import ScanLock

    if not cfg.alerts.enabled or not _running.acquire(blocking=False):
        return None
    lock = ScanLock(cfg.data_dir / "alerts.lock")
    try:
        if not lock.acquire():
            return None
        last = float(db.get_setting("alerts_last_check_epoch") or 0)
        now = time.time()
        if not force and now - last < cfg.alerts.check_interval:
            return None
        db.set_setting("alerts_last_check_epoch", str(now))
        engine = (engine_factory or AlertEngine)(cfg, db)
        return engine.check()
    finally:
        lock.release()
        _running.release()


def check_in_background(cfg: Config, db: Database, force: bool = False) -> threading.Thread | None:
    """For watcher threads: never block a heartbeat or an event on SMTP or HTTP."""
    if not cfg.alerts.enabled or _running.locked():
        return None

    def run() -> None:
        try:
            maybe_check(cfg, db, force=force)
        except Exception:  # noqa: BLE001 - alerts are best effort from here
            pass

    t = threading.Thread(target=run, name="alerts-check", daemon=True)
    t.start()
    return t

