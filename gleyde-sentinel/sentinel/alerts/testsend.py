"""`sentinel alerts test-send` and `sentinel alerts confirm` (release work, phase 1).

``test-send`` sends one real message per real channel (email through SMTP or SendGrid, SMS through Twilio)
straight to the configured recipients, without the outbox, so the result is known at once. It reports, per
channel, delivered to the provider or failed, with the provider's actual answer: the SMTP server's reply and
queue id, SendGrid's HTTP status and message id, Twilio's message SID and status. For SMS it then asks Twilio
for the delivery status for a short while (``--wait``).

Each message carries a one-time code. A provider accepting a message does not prove anyone got it (spam
folders, a mistyped address, a phone that blocks short codes), so the doctor stays at WARN until a person
types the code back: ``sentinel alerts confirm GS-XXXXXX``.

It refuses to run in dry-run mode, or for a channel that is not configured to send for real: a test that
"passes" without anything leaving the machine would prove nothing.
"""

from __future__ import annotations

import json
import secrets
import socket
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

from sentinel import audit
from sentinel.alerts.health import real_channels, settings_fingerprint
from sentinel.alerts.redact import redact
from sentinel.alerts.transports import (TWILIO_FINAL, DeliveryError, Message, Transport, build_transports,
                                        dry_run_forced)
from sentinel.config import Config, alert_recipients, client_label
from sentinel.db import Database, utcnow

# No 0/O or 1/I: easy to read off a phone screen.
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ" + "23456789"  # pragma: allowlist secret - not a secret, an alphabet
MIN_GAP = 60.0  # seconds between real test sends on one channel (they cost money and annoy people)
CONFIRM_DAYS = 14


class SendTestError(Exception):
    """Nothing was sent (dry-run forced, no real channel, too soon)."""


@dataclass
class Outcome:
    channel: str
    transport: str
    ok: bool
    recipients: int
    code: str = ""
    response: dict[str, Any] | None = None
    error: str = ""
    provider_status: str = ""
    row_id: int | None = None
    notes: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {"channel": self.channel, "transport": self.transport, "ok": self.ok, "recipients": self.recipients,
                "code": self.code, "response": self.response, "error": self.error,
                "provider_status": self.provider_status, "notes": self.notes}


def new_code() -> str:
    return "GS-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))


SMS_MAX = 160  # one SMS segment (GSM-7); longer texts are split and billed as several


def sms_text(host: str, code: str) -> str:
    """The test text, always one segment: a long computer name (e.g. "DESKTOP-4KQ7V2B.office.example.lan") is cut
    to its first part, then shortened further if it still does not fit. The code is never cut."""
    tail = f": nothing is wrong. Confirm it arrived: sentinel alerts confirm {code}"
    head = "Gleyde Sentinel test from "
    name = (host.split(".")[0] or host).encode("ascii", "replace").decode()  # non-ASCII would force UCS-2 (70 chars)
    room = SMS_MAX - len(head) - len(tail)
    if len(name) > room:
        name = name[: max(room - 1, 1)] + "~"
    return head + name + tail


def _messages(cfg: Config, channel: str, code: str) -> Message:
    host = socket.gethostname() or "this computer"
    when = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    to = alert_recipients(cfg, channel)
    if channel == "sms":
        return Message("sms", "", sms_text(host, code), to)
    body = "\n".join([
        f"This is a test message from Gleyde Sentinel on {host}, sent {when}.",
        "Nothing is wrong. It checks that real alerts can reach you.",
        "",
        "To confirm it arrived, run this on that computer (or give the code to whoever looks after Sentinel):",
        f"    sentinel alerts confirm {code}",
        "",
        "If it landed in spam or junk, mark it as 'not spam' so real alerts are not missed.",
    ])
    return Message("email", f"{client_label(cfg)}: test message (code {code})", body, to)


def _send_with_timeout(t: Transport, msg: Message, timeout: float) -> dict[str, Any] | None:
    box: dict[str, Any] = {}

    def run() -> None:
        try:
            box["receipt"] = t.send(msg)
        except DeliveryError as exc:
            box["error"] = str(exc)
        except Exception as exc:  # noqa: BLE001
            box["error"] = redact(f"{type(exc).__name__}: {exc}")

    th = threading.Thread(target=run, name="alert-test-send", daemon=True)
    th.start()
    th.join(timeout)
    if th.is_alive():
        raise DeliveryError(f"no answer within {timeout:g}s (the server or API did not respond)")
    if "error" in box:
        raise DeliveryError(box["error"])
    receipt = box.get("receipt")
    return receipt if isinstance(receipt, dict) else None


def _poll_sms(t: Any, receipt: dict[str, Any], wait: float, sleep: Callable[[float], None],
              clock: Callable[[], float]) -> tuple[str, list[str]]:
    """Ask Twilio how each message is doing until all are final or ``wait`` runs out."""
    msgs = [m for m in receipt.get("messages", []) if m.get("sid")]
    deadline = clock() + wait
    while msgs and clock() < deadline and not all(m.get("status") in TWILIO_FINAL for m in msgs):
        sleep(2.0)
        for m in msgs:
            if m.get("status") in TWILIO_FINAL:
                continue
            try:
                m.update(t.message_status(m["sid"]))
            except DeliveryError as exc:
                m["poll_error"] = str(exc)
    statuses = sorted({m.get("status") or "unknown" for m in msgs})
    problems = [f"{m['to']}: {m.get('status')} {m.get('error', '')}".strip() for m in msgs
                if m.get("status") in ("undelivered", "failed", "canceled")]
    return ",".join(statuses), problems


def send_test(cfg: Config, db: Database, channels: list[str] | None = None,
              transports: dict[str, Transport] | None = None, wait: float = 20.0, actor: str = "cli",
              sleep: Callable[[float], None] = time.sleep, clock: Callable[[], float] = time.time,
              force: bool = False) -> list[Outcome]:
    if dry_run_forced():
        raise SendTestError("GLEYDE_ALERTS_DRY_RUN is set, so real sending is switched off: unset it to test")
    real = real_channels(cfg)
    chans = channels or sorted(real)
    if not chans:
        raise SendTestError("no channel is set to send for real ([alerts] email_transport and sms_transport are "
                            "both dry-run): choose smtp, sendgrid or twilio (sentinel setup), then run this again")
    now = clock()
    if not force:
        for ch in chans:
            r = db.query_one("SELECT epoch FROM alert_test_sends WHERE channel=? ORDER BY id DESC LIMIT 1", (ch,))
            if r and now - r["epoch"] < MIN_GAP:
                raise SendTestError(f"a {ch} test was sent {now - r['epoch']:.0f}s ago; wait a minute (or --force)")
    tr = transports if transports is not None else build_transports(cfg)
    out = []
    for ch in chans:
        name = real.get(ch, "dry-run")
        to = alert_recipients(cfg, ch)
        if ch not in real:
            out.append(Outcome(ch, "dry-run", False, len(to), error=f"not set to send for real ([alerts] "
                               f"{ch}_transport = \"dry-run\"): nothing was sent"))
            continue
        t = tr.get(ch)
        code = new_code()
        o = Outcome(ch, getattr(t, "name", name), False, len(to), code=code)
        try:
            if t is None:
                raise DeliveryError(f"no {ch} transport")
            receipt = _send_with_timeout(t, _messages(cfg, ch, code), float(cfg.alerts.timeout) + 5.0)
            o.response = receipt or {}
            refused = (receipt or {}).get("refused")
            if refused:
                o.error = "the server refused some recipients: " + "; ".join(f"{k} ({v})" for k, v in refused.items())
            else:
                o.ok = True
            if o.ok and ch == "sms" and wait > 0 and hasattr(t, "message_status"):
                o.provider_status, problems = _poll_sms(t, o.response, wait, sleep, clock)
                if problems:
                    o.ok, o.error = False, "Twilio reports: " + "; ".join(problems)
                elif o.provider_status and not set(o.provider_status.split(",")) <= {"delivered", "read"}:
                    o.notes.append(f"Twilio status after {wait:g}s: {o.provider_status} (not yet 'delivered'; "
                                   "the phone may still get it)")
        except DeliveryError as exc:
            o.error = str(exc)
        o.error = redact(o.error)[:500]
        cur = db.execute(
            "INSERT INTO alert_test_sends (channel, transport, at, epoch, ok, response, error, recipients, code,"
            " settings_fp, provider_status) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (ch, o.transport, utcnow(), clock(), int(o.ok), redact(json.dumps(o.response, sort_keys=True))[:2000]
             if o.response is not None else None, o.error, o.recipients, code if o.ok else None,
             settings_fingerprint(cfg, ch), o.provider_status or None))
        o.row_id = cur.lastrowid
        if not o.ok:
            o.code = ""
        audit.record(db, "alert_test_send", actor, channel=ch, transport=o.transport, ok=o.ok,
                     recipients=o.recipients, provider_status=o.provider_status or "", error=o.error[:200])
        out.append(o)
    return out


def confirm(db: Database, code: str, actor: str = "cli", now: float | None = None) -> dict[str, Any]:
    """Record that a person received the test message with this code."""
    code = code.strip().upper()
    if not code.startswith("GS-"):
        code = "GS-" + code
    row = db.query_one("SELECT * FROM alert_test_sends WHERE code=? AND ok=1", (code,))
    if row is None:
        raise SendTestError(f"no test message with code {code} (check the code, or send a new one: "
                            "sentinel alerts test-send)")
    if row["confirmed_at"]:
        return {**row, "already": True}
    now = time.time() if now is None else now
    if now - row["epoch"] > CONFIRM_DAYS * 86400:
        raise SendTestError(f"code {code} is more than {CONFIRM_DAYS} days old: send a new test (sentinel alerts "
                            "test-send)")
    at = utcnow()
    db.execute("UPDATE alert_test_sends SET confirmed_at=?, confirmed_by=? WHERE id=?", (at, actor, row["id"]))
    audit.record(db, "alert_test_confirmed", actor, channel=row["channel"], transport=row["transport"],
                 sent_at=row["at"])
    return {**row, "confirmed_at": at, "confirmed_by": actor, "already": False}
