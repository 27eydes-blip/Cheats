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

from sentinel import audit
from sentinel.alerts.redact import redact
from sentinel.alerts.transports import DeliveryError, Message, Transport, build_transports
from sentinel.config import Config, alert_recipients, alert_routes, client_label
from sentinel.db import Database, utcnow
from sentinel.logutil import swallowed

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
    "website": "medium",
    "fleet_stale": "high",
    "fleet_audit": "critical",
    "audit_broken": "critical",
    "config_changed": "high",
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


def _one_line(text: str) -> str:
    """Control characters (line breaks, tabs, escapes) shown as '?'."""
    return "".join("?" if (ord(ch) < 0x20 or 0x7f <= ord(ch) < 0xa0 or ch in "\u2028\u2029") else ch for ch in text)


class AlertEngine:
    def __init__(self, cfg: Config, db: Database, transports: dict[str, Transport] | None = None,
                 clock: Callable[[], float] = time.time, log: Callable[[str], None] = lambda m: None,
                 queued: bool | None = None) -> None:
        """``queued``: hand messages to the outbox worker (never block on a transport). Default:
        queued when the transports come from the config (every real use), inline when a caller
        passes its own transports (tests that look at what was sent, right after)."""
        self.cfg = cfg
        self.a = cfg.alerts
        self.db = db
        self.transports = transports if transports is not None else build_transports(cfg)
        self.clock = clock
        self.log = log
        self.host = socket.gethostname()
        self.queued = (transports is None) if queued is None else queued
        self._own_transports = transports

    # ---- raising ------------------------------------------------------------------------
    def severity_of(self, inp: AlertInput) -> str:
        return self.a.severity_overrides.get(inp.source) or inp.severity or SOURCE_SEVERITY.get(inp.source, "medium")

    def raise_alert(self, inp: AlertInput, result: CheckResult | None = None) -> tuple[dict[str, Any], bool]:
        """Store (or collapse) one alert and deliver it if it is new. Returns (row, new)."""
        result = result or CheckResult()
        now = self.clock()
        sev = self.severity_of(inp)
        dedup = f"{inp.source}:{inp.key}"[:500]
        # One line each: titles become email subjects and SMS text, and file names (which can hold line
        # breaks and other control characters on Linux/macOS) end up in them (security review, finding 8).
        title = _one_line(redact(inp.title))[:300]
        detail = "\n".join(_one_line(redact(d))[:500] for d in inp.detail[:DETAIL_MAX_LINES])
        window = self.a.dedup_window_minutes * 60
        row = self.db.query_one("SELECT * FROM alerts WHERE dedup_key=? AND first_epoch>=? ORDER BY id DESC LIMIT 1",
                                (dedup, now - window))
        if row:
            # happened again: an acknowledged alert is open again
            self.db.execute("UPDATE alerts SET count=count+1, last_at=?, last_epoch=?, acked_at=NULL, acked_by=NULL"
                            " WHERE id=?", (utcnow(), now, row["id"]))
            result.collapsed += 1
            return self.db.query_one("SELECT * FROM alerts WHERE id=?", (row["id"],)), False  # type: ignore
        cur = self.db.execute(
            "INSERT INTO alerts(dedup_key, source, severity, title, detail, host, first_at, last_at, first_epoch,"
            " last_epoch, count, digest_pending) VALUES (?,?,?,?,?,?,?,?,?,?,1,0)",
            (dedup, inp.source, sev, title, detail, self.host, utcnow(), utcnow(), now, now))
        alert = self.db.query_one("SELECT * FROM alerts WHERE id=?", (cur.lastrowid,))
        if alert is None:  # an invariant: kept under python -O, unlike assert
            raise RuntimeError("internal invariant failed: alert is not None")
        result.raised.append(alert)
        audit.record(self.db, "alert", "system", id=alert["id"], source=inp.source, severity=sev, title=title)
        self._route(alert, result)
        return alert, True

    # ---- routing and delivery -------------------------------------------------------------
    def _route(self, alert: dict[str, Any], result: CheckResult) -> None:
        to_digest = False
        for ch in alert_routes(self.cfg).get(alert["severity"], []):
            if ch == "digest":
                to_digest = True
                continue
            bucket = "critical" if alert["severity"] == "critical" else "normal"
            status = self._deliver(ch, "immediate", self._message(ch, alert), alert_id=alert["id"], result=result,
                                   bucket=bucket)
            if status in ("rate_limited", "failed"):
                to_digest = True  # not lost: the digest carries it
        if to_digest:
            self.db.execute("UPDATE alerts SET digest_pending=1 WHERE id=?", (alert["id"],))

    def _sent_last_hour(self, channel: str, bucket: str = "normal") -> int:
        return self.db.query_one(
            "SELECT COUNT(*) n FROM alert_deliveries WHERE channel=? AND COALESCE(bucket, 'normal')=? AND epoch>=?"
            " AND kind IN ('immediate', 'summary') AND status IN ('sent', 'dry-run', 'queued', 'sending', 'in_flight',"
            " 'unknown')",
            (channel, bucket, self.clock() - 3600))["n"]

    def limit_for(self, channel: str, bucket: str) -> int:
        """Messages per hour: the normal cap, critical's own (higher) cap, one summary per hour."""
        if bucket == "summary":
            return 1
        table = self.a.critical_rate_limit_per_hour if bucket == "critical" else self.a.rate_limit_per_hour
        return int(table.get(channel, 10**9))

    def _deliver(self, channel: str, kind: str, msg: Message, alert_id: int | None = None,
                 result: CheckResult | None = None, bucket: str = "normal", to: list[str] | None = None,
                 alert_ids: list[int] | None = None) -> str:
        transport = self.transports.get(channel)
        error = ""
        limited = kind in ("immediate", "summary")
        if transport is None:
            status, error = "failed", f"no transport for channel {channel}"
        elif limited and self._sent_last_hour(channel, bucket) >= self.limit_for(channel, bucket):
            status = "rate_limited"
            error = (f"{bucket} cap reached: {self.limit_for(channel, bucket)} {channel} message(s) per hour; "
                     "kept for the digest")
        elif self.queued:
            msg.to = list(to) if to else alert_recipients(self.cfg, channel)
            return self._enqueue(channel, kind, msg, alert_id, result, bucket if limited else None, alert_ids)
        else:
            msg.to = list(to) if to else alert_recipients(self.cfg, channel)
            try:
                transport.send(msg)
                status = "sent" if transport.real else "dry-run"
            except DeliveryError as exc:
                status, error = "failed", str(exc)
            except Exception as exc:  # noqa: BLE001 - a transport bug must not stop the pipeline
                status, error = "failed", redact(f"{type(exc).__name__}: {exc}")
        error = redact(error)[:500]
        cur = self.db.execute(
            "INSERT INTO alert_deliveries(alert_id, channel, kind, transport, at, epoch, status, error, bucket)"
            " VALUES (?,?,?,?,?,?,?,?,?)",
            (alert_id, channel, kind, getattr(transport, "name", "-"), utcnow(), self.clock(), status, error,
             bucket if limited else None))
        row = self.db.query_one("SELECT * FROM alert_deliveries WHERE id=?", (cur.lastrowid,))
        if result is not None and row:
            result.deliveries.append(row)
        if status == "failed":
            self.log(f"alert delivery failed ({channel}): {error}")
        return status

    def _enqueue(self, channel: str, kind: str, msg: Message, alert_id: int | None, result: CheckResult | None,
                 bucket: str | None, alert_ids: list[int] | None) -> str:
        from sentinel.alerts import outbox

        msg.subject, msg.body = redact(msg.subject), redact(msg.body)
        cur = self.db.execute(
            "INSERT INTO alert_deliveries(alert_id, channel, kind, transport, at, epoch, status, error, bucket, payload,"
            " attempts, next_epoch) VALUES (?,?,?,?,?,?,'queued','',?,?,0,?)",
            (alert_id, channel, kind, getattr(self.transports.get(channel), "name", "-"), utcnow(), self.clock(),
             bucket, outbox.encode(msg, alert_ids), self.clock()))
        row = self.db.query_one("SELECT * FROM alert_deliveries WHERE id=?", (cur.lastrowid,))
        if result is not None and row:
            row.pop("payload", None)
            result.deliveries.append(row)
        outbox.ensure_worker(self.cfg, self.db, self._own_transports, clock=self.clock, log=self.log)
        return "queued"

    def flush(self, timeout: float | None = None) -> bool:
        """Short-lived commands: wait (bounded) for queued messages to go out."""
        if not self.queued:
            return True
        from sentinel.alerts import outbox

        w = outbox.ensure_worker(self.cfg, self.db, self._own_transports, clock=self.clock, log=self.log)
        return w.flush(self.a.timeout * 2 + 5 if timeout is None else timeout)

    # ---- "N more alerts suppressed" ----------------------------------------------------------
    def send_suppressed_summaries(self, result: CheckResult | None = None) -> dict[str, int]:
        """For each channel: if alerts were held back by a rate limit since the last summary,
        send one message saying how many (at most one per channel per hour). The alerts
        themselves are on the dashboard and go out in the next digest."""
        sent: dict[str, int] = {}
        for ch in sorted(self.transports):
            key = f"alerts_suppressed_upto:{ch}"
            upto = int(self.db.get_setting(key) or 0)
            rows = self.db.query(
                "SELECT d.id, a.severity FROM alert_deliveries d LEFT JOIN alerts a ON a.id = d.alert_id"
                " WHERE d.channel=? AND d.status='rate_limited' AND d.kind='immediate' AND d.id>? ORDER BY d.id",
                (ch, upto))
            if not rows:
                continue
            if self._sent_last_hour(ch, "summary") >= 1:
                continue  # one summary per hour; the next one will include these
            n = len(rows)
            by = {}
            for r in rows:
                by[r["severity"] or "?"] = by.get(r["severity"] or "?", 0) + 1
            parts = ", ".join(f"{k} {v}" for k, v in sorted(by.items(), key=lambda kv: SEVERITY_ORDER.get(kv[0], 9)))
            text = (f"{n} more alert(s) suppressed by the {ch} rate limit ({parts}). They are on the dashboard "
                    "and in the next daily digest.")
            if ch == "sms":
                msg = Message("sms", "", redact(f"{self._label()}: {text}")[:SMS_MAX])
            else:
                msg = Message("email", redact(f"[{self._label()}] {n} more alert(s) suppressed")[:200],
                              redact(f"{text}\n\nHost: {self.host}\nRate limits per hour: normal "
                                     f"{self.limit_for(ch, 'normal')}, critical {self.limit_for(ch, 'critical')}."))
            status = self._deliver(ch, "summary", msg, result=result, bucket="summary")
            if status in ("sent", "dry-run", "queued"):
                self.db.set_setting(key, str(rows[-1]["id"]))
                sent[ch] = n
        return sent

    def _label(self) -> str:
        return client_label(self.cfg)

    def _message(self, channel: str, alert: dict[str, Any]) -> Message:
        sev = alert["severity"].upper()
        if channel == "sms":
            text = f"{self._label()} {sev} on {alert['host']}: {alert['title']}"
            return Message("sms", "", redact(text)[:SMS_MAX])
        lines = [alert["title"], ""] + ([f"Client:   {self.cfg.client.name}"] if self.cfg.client.name else []) + [
            f"Severity: {sev}", f"Source:   {alert['source']}", f"Host:     {alert['host']}",
            f"Time:     {alert['first_at']} (UTC)"]
        if alert["count"] > 1:
            lines.append(f"Seen:     {alert['count']} times, last {alert['last_at']}")
        if alert["detail"]:
            lines += ["", alert["detail"]]
        lines += ["", "Details: the Sentinel dashboard on that machine (sentinel dashboard, 127.0.0.1 only).",
                  "This message contains paths and hashes only, never file contents."]
        return Message("email", redact(f"[{self._label()}] {sev}: {alert['title']}")[:200], redact("\n".join(lines)))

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
        lines = [f"{self._label()} daily digest for {self.host}", f"Alerts since the last digest: {tot}", ""]
        for r in pending[:100]:
            cnt = f" (x{r['count']})" if r["count"] > 1 else ""
            lines.append(f"[{r['severity'].upper()}] {r['first_at']}  {r['title']}{cnt}")
        if len(pending) > 100:
            lines.append(f"... and {len(pending) - 100} more on the dashboard")
        lines += ["", "Paths and hashes only, never file contents. Details: sentinel dashboard (127.0.0.1)."]
        body = redact("\n".join(lines))
        ok = False
        for ch in self.a.digest_channels:
            msg = Message(ch, f"[{self._label()}] daily digest: {len(pending)} alert(s)",
                          body if ch == "email" else body[:SMS_MAX])
            if self._deliver(ch, "digest", msg, result=result,
                             alert_ids=[r["id"] for r in pending]) in ("sent", "dry-run", "queued"):
                ok = True
        if ok:
            ids = [r["id"] for r in pending]
            self.db.execute(f"UPDATE alerts SET digest_pending=0, digest_sent_at=? WHERE id IN "  # nosec B608 - only constant SQL fragments or '?' placeholders are interpolated; values are bound parameters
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
            self.send_suppressed_summaries(result)
        except Exception as exc:  # noqa: BLE001
            result.errors.append(redact(f"suppressed summary: {type(exc).__name__}: {exc}"))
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
            swallowed("background alert check")

    t = threading.Thread(target=run, name="alerts-check", daemon=True)
    t.start()
    return t



# ---- acknowledgment -------------------------------------------------------------------------------
OPEN_SQL = "acked_at IS NULL AND severity IN ('critical', 'high', 'medium')"


def ack_alerts(db: Database, ids: list[int], by: str) -> list[int]:
    """Acknowledge alerts. Returns the ids that were open and are now acknowledged. An
    acknowledged alert that happens again (same source and subject) opens again."""
    done = []
    for i in ids:
        cur = db.execute("UPDATE alerts SET acked_at=?, acked_by=? WHERE id=? AND acked_at IS NULL",
                         (utcnow(), redact(by)[:80], int(i)))
        if cur.rowcount:
            done.append(int(i))
    if done:
        audit.record(db, "ack", redact(by)[:80], ids=done)
    return done


def open_alerts(db: Database, limit: int = 100) -> list[dict[str, Any]]:
    """Unacknowledged critical, high and medium alerts (info alerts are never "open")."""
    return db.query(f"SELECT * FROM alerts WHERE {OPEN_SQL} ORDER BY last_epoch DESC LIMIT ?", (limit,))  # nosec B608 - OPEN_SQL is a module constant; limit is bound
