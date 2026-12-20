"""Are alerts actually getting out? Shared by `sentinel doctor`, `sentinel status` and the dashboard.

Two questions, answered from the database only (nothing is sent from here):

* ``delivery_problems``: messages the outbox keeps failing to deliver. A message still being retried after
  ``[alerts] retry_warn_attempts`` failed attempts, or one the outbox gave up on with no later success on
  that channel, is a problem to show loudly: the people who should hear about an incident are not hearing.
* ``test_send_status``: has a real test message (``sentinel alerts test-send``) gone through each real
  channel, and has a person confirmed it arrived (``sentinel alerts confirm CODE``)? A provider accepting
  a message only proves the provider took it; spam filters and wrong numbers are found by a person.
"""

from __future__ import annotations

import hashlib
import json
import time
from typing import Any

from sentinel.alerts.redact import redact
from sentinel.config import Config, alert_recipients
from sentinel.db import Database

FAILED_WINDOW = 7 * 86400  # gave-up messages older than this no longer raise the banner


def real_channels(cfg: Config) -> dict[str, str]:
    """Channels the config sends for real: {channel: transport name}. Dry-run channels are left out."""
    a = cfg.alerts
    out = {}
    if a.email_transport != "dry-run":
        out["email"] = a.email_transport
    if a.sms_transport != "dry-run":
        out["sms"] = a.sms_transport
    return out


def settings_fingerprint(cfg: Config, channel: str) -> str:
    """A hash of what decides where a channel's messages go. Never includes a secret."""
    a = cfg.alerts
    if channel == "email":
        parts: dict[str, Any] = {"transport": a.email_transport, "from": a.email_from,
                                 "to": sorted(alert_recipients(cfg, "email"))}
        if a.email_transport == "smtp":
            parts.update(host=a.smtp_host, port=a.smtp_port, security=a.smtp_security)
        elif a.email_transport == "sendgrid":
            parts.update(url=a.sendgrid_url)
    else:
        parts = {"transport": a.sms_transport, "from": a.sms_from, "to": sorted(alert_recipients(cfg, "sms")),
                 "url": a.twilio_url}
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()[:16]


def delivery_problems(cfg: Config, db: Database, now: float | None = None) -> dict[str, Any]:
    now = time.time() if now is None else now
    n = cfg.alerts.retry_warn_attempts
    retrying = db.query("SELECT id, channel, kind, attempts, error, at, epoch FROM alert_deliveries WHERE"
                        " status IN ('queued', 'sending', 'in_flight') AND attempts >= ? ORDER BY id", (n,))
    failing: dict[str, dict[str, Any]] = {}
    for ch in ("email", "sms"):
        ok = db.query_one("SELECT MAX(id) i FROM alert_deliveries WHERE channel=? AND status='sent'", (ch,))["i"] or 0
        rows = db.query("SELECT id, kind, error, at FROM alert_deliveries WHERE channel=? AND status='failed'"
                        " AND id > ? AND epoch >= ? ORDER BY id", (ch, ok, now - FAILED_WINDOW))
        if rows:
            failing[ch] = {"count": len(rows), "since": rows[0]["at"], "last_at": rows[-1]["at"],
                           "last_error": redact(rows[-1]["error"] or "")[:300]}
    for r in retrying:
        r["error"] = redact(r["error"] or "")[:300]
    lines = []
    for ch, f in failing.items():
        lines.append(f"{ch}: {f['count']} message(s) could not be delivered since {f['since']} "
                     f"(last error: {f['last_error'] or 'unknown'})")
    by_ch: dict[str, list[dict[str, Any]]] = {}
    for r in retrying:
        by_ch.setdefault(r["channel"], []).append(r)
    for ch, rs in by_ch.items():
        lines.append(f"{ch}: {len(rs)} message(s) still failing after {max(r['attempts'] for r in rs)} attempt(s), "
                     f"being retried (last error: {rs[-1]['error'] or 'unknown'})")
    return {"retrying": retrying, "failing": failing, "lines": lines, "loud": bool(lines), "threshold": n}


def test_send_status(cfg: Config, db: Database) -> dict[str, dict[str, Any]]:
    """For each real channel: never | failed | accepted | confirmed, and whether the settings changed since."""
    out = {}
    for ch, transport in real_channels(cfg).items():
        fp = settings_fingerprint(cfg, ch)
        last = db.query_one("SELECT * FROM alert_test_sends WHERE channel=? ORDER BY id DESC LIMIT 1", (ch,))
        good = db.query_one("SELECT * FROM alert_test_sends WHERE channel=? AND ok=1 AND settings_fp=?"
                            " ORDER BY (confirmed_at IS NOT NULL) DESC, id DESC LIMIT 1", (ch, fp))
        if good and good["confirmed_at"]:
            state = "confirmed"
        elif good:
            state = "accepted"
        elif last and last["ok"] and last["settings_fp"] != fp:
            state = "stale"
        elif last:
            state = "failed"
        else:
            state = "never"
        out[ch] = {"transport": transport, "state": state, "last": last, "good": good}
    return out
