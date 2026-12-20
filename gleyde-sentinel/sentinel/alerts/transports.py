"""Alert delivery transports.

* ``DryRunTransport``  writes the message to ``<data_dir>/alerts/outbox.jsonl`` (0600). The
  default for every channel; nothing leaves the machine.
* ``MockTransport``    keeps messages in memory (tests).
* ``SmtpTransport``    email over SMTP with STARTTLS or implicit TLS (never plain text).
* ``SendGridTransport`` email over the SendGrid v3 HTTP API.
* ``TwilioTransport``  SMS over the Twilio REST API.

Real transports are only built when the config names them, the credentials are
in the environment, and ``GLEYDE_ALERTS_DRY_RUN`` is not set. Every error a
transport raises is redacted before anyone sees it.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage
from pathlib import Path
from typing import Any, Callable, Protocol

from sentinel import config as C
from sentinel.alerts.redact import redact
from sentinel.db import utcnow


class DeliveryError(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(redact(message))


ATTACHMENT_MAX = 10 * 1024 * 1024  # bytes per message; providers refuse more


@dataclass
class Attachment:
    filename: str
    mime: str  # e.g. application/pdf
    data: bytes

    def describe(self) -> dict[str, Any]:
        """What gets logged: name, type, size and hash. Never the bytes."""
        return {"filename": self.filename, "mime": self.mime, "bytes": len(self.data),
                "sha256": hashlib.sha256(self.data).hexdigest()}


@dataclass
class Message:
    channel: str  # sms | email
    subject: str
    body: str
    to: list[str] = field(default_factory=list)
    attachments: list[Attachment] = field(default_factory=list)  # email only

    def record(self) -> dict[str, Any]:
        d = {"channel": self.channel, "subject": self.subject, "body": self.body, "to": list(self.to)}
        if self.attachments:
            d["attachments"] = [a.describe() for a in self.attachments]
        return d


def _check_attachments(msg: Message) -> None:
    if sum(len(a.data) for a in msg.attachments) > ATTACHMENT_MAX:
        raise DeliveryError(f"attachments over {ATTACHMENT_MAX // (1024 * 1024)} MB")


class Transport(Protocol):
    name: str
    real: bool

    def send(self, msg: Message) -> dict[str, Any] | None: ...


# What a real provider said when it took a message. Kept so an operator can see the actual answer
# (an SMTP queue id, a SendGrid message id, a Twilio message SID and status), never the message itself.
# "Accepted" is all it proves: the provider took the message. Whether it reached an inbox or a phone is
# only known when a person confirms it (``sentinel alerts confirm``) or, for SMS, from Twilio's later
# delivery status.


def dry_run_forced() -> bool:
    return os.environ.get(C.ENV_ALERTS_DRY_RUN, "").strip().lower() not in ("", "0", "false", "no")


class DryRunTransport:
    name = "dry-run"
    real = False

    def __init__(self, outbox: Path) -> None:
        self.outbox = Path(outbox)

    def send(self, msg: Message) -> None:
        self.outbox.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(self.outbox, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"at": utcnow(), **msg.record()}) + "\n")


class MockTransport:
    name = "mock"
    real = False

    def __init__(self, fail: str | None = None) -> None:
        self.sent: list[Message] = []
        self.fail = fail

    def send(self, msg: Message) -> None:
        if self.fail:
            raise DeliveryError(self.fail)
        self.sent.append(msg)


class Misconfigured:
    """A real transport was asked for but cannot work: every send fails with the reason."""
    real = False

    def __init__(self, name: str, reason: str) -> None:
        self.name = name
        self.reason = reason

    def send(self, msg: Message) -> None:
        raise DeliveryError(self.reason)


def tls_context(ca_file: str = "") -> ssl.SSLContext:
    """The system's trusted CAs, plus ``ca_file`` when set. Certificates and host names are always verified."""
    ctx = ssl.create_default_context()
    if ca_file:
        ctx.load_verify_locations(cafile=ca_file)
    return ctx


class SmtpTransport:
    name = "smtp"
    real = True

    def __init__(self, a: C.AlertsConfig, user: str | None, password: str | None,
                 smtp_factory: Callable[..., Any] | None = None) -> None:
        self.a = a
        self.user, self.password = user, password
        self.factory = smtp_factory

    def send(self, msg: Message) -> None:
        em = EmailMessage()
        em["From"] = self.a.email_from
        em["To"] = ", ".join(msg.to)
        em["Subject"] = " ".join(str(msg.subject).split())  # never a line break in a header
        em.set_content(msg.body)
        _check_attachments(msg)
        for att in msg.attachments:
            main, _, sub = att.mime.partition("/")
            em.add_attachment(att.data, maintype=main, subtype=sub or "octet-stream", filename=att.filename)
        try:
            ctx = tls_context(self.a.smtp_ca_file)
            # The EHLO name. smtplib's default is socket.getfqdn(), a reverse DNS lookup made AFTER the server's
            # greeting: on real macOS runners it stalled for over 10 s, long enough for the server to hang up
            # (Phase 3D, real SMTP in CI). The plain host name needs no DNS.
            helo = {"local_hostname": ehlo_name()}
            if self.a.smtp_security == "ssl":
                factory = self.factory or smtplib.SMTP_SSL
                conn = factory(self.a.smtp_host, self.a.smtp_port, timeout=self.a.timeout, context=ctx, **helo)
            else:
                factory = self.factory or smtplib.SMTP
                conn = factory(self.a.smtp_host, self.a.smtp_port, timeout=self.a.timeout, **helo)
            with conn:
                if self.a.smtp_security == "starttls":
                    conn.starttls(context=ctx)
                if self.user:
                    conn.login(self.user, self.password or "")
                reply: list[tuple[int, bytes]] = []
                data = getattr(conn, "data", None)
                if callable(data):
                    def data_and_keep_reply(m: Any) -> Any:  # smtplib drops the server's answer to DATA
                        r = data(m)
                        reply.append(r)
                        return r

                    conn.data = data_and_keep_reply
                refused = conn.send_message(em)
                refused = refused if isinstance(refused, dict) else {}
        except (OSError, smtplib.SMTPException) as exc:
            raise DeliveryError(f"SMTP {self.a.smtp_host}:{self.a.smtp_port}: {type(exc).__name__}: {exc}") from None
        code, text = reply[-1] if reply else (0, b"")
        receipt: dict[str, Any] = {"provider": "smtp", "server": f"{self.a.smtp_host}:{self.a.smtp_port}",
                                   "response": f"{code} {_text(text)}".strip(), "accepted": [
                                       t for t in msg.to if t not in refused]}
        if refused:  # some recipients refused, the rest accepted: smtplib does not raise for that
            receipt["refused"] = {str(k): f"{v[0]} {_text(v[1])}" for k, v in refused.items()}
        return receipt


def _text(value: Any) -> str:
    raw = value.decode("utf-8", "replace") if isinstance(value, bytes) else str(value)
    return redact(" ".join(raw.split()))[:300]


def ehlo_name() -> str:
    """This machine's name for SMTP EHLO, without a DNS lookup. Falls back to a literal the RFC allows."""
    import re
    import socket

    name = socket.gethostname().strip().rstrip(".")
    return name if name and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]{0,252}", name) else "[127.0.0.1]"


def _http_client(timeout: float, transport: Any = None) -> Any:
    import httpx

    return httpx.Client(timeout=timeout, transport=transport, follow_redirects=False)


class SendGridTransport:
    name = "sendgrid"
    real = True

    def __init__(self, a: C.AlertsConfig, api_key: str, http_transport: Any = None) -> None:
        self.a = a
        self._key = api_key
        self.http_transport = http_transport

    def send(self, msg: Message) -> None:
        payload = {"personalizations": [{"to": [{"email": t} for t in msg.to]}],
                   "from": {"email": self.a.email_from}, "subject": msg.subject,
                   "content": [{"type": "text/plain", "value": msg.body}]}
        _check_attachments(msg)
        if msg.attachments:
            payload["attachments"] = [{"content": base64.b64encode(a.data).decode("ascii"), "type": a.mime,
                                       "filename": a.filename, "disposition": "attachment"} for a in msg.attachments]
        try:
            with _http_client(self.a.timeout, self.http_transport) as c:
                r = c.post(self.a.sendgrid_url, json=payload, headers={"Authorization": f"Bearer {self._key}"})
        except Exception as exc:  # noqa: BLE001 - httpx errors, all redacted
            raise DeliveryError(f"SendGrid: {type(exc).__name__}: {exc}") from None
        if r.status_code >= 300:
            raise DeliveryError(f"SendGrid: HTTP {r.status_code}: {r.text[:200]}")
        return {"provider": "sendgrid", "response": f"HTTP {r.status_code}",
                "message_id": r.headers.get("X-Message-Id", ""), "accepted": list(msg.to)}


class TwilioTransport:
    name = "twilio"
    real = True

    def __init__(self, a: C.AlertsConfig, sid: str, token: str, http_transport: Any = None) -> None:
        self.a = a
        self._sid, self._token = sid, token
        self.http_transport = http_transport

    def send(self, msg: Message) -> None:
        url = f"{self.a.twilio_url.rstrip('/')}/Accounts/{self._sid}/Messages.json"
        errors, messages = [], []
        try:
            with _http_client(self.a.timeout, self.http_transport) as c:
                for to in msg.to:
                    r = c.post(url, data={"From": self.a.sms_from, "To": to, "Body": msg.body},
                               auth=(self._sid, self._token))
                    if r.status_code >= 300:
                        errors.append(f"{to}: HTTP {r.status_code}: {r.text[:200]}")
                    else:
                        messages.append({"to": to, "response": f"HTTP {r.status_code}", **_twilio_fields(r)})
        except Exception as exc:  # noqa: BLE001
            raise DeliveryError(f"Twilio: {type(exc).__name__}: {exc}") from None
        if errors:
            raise DeliveryError("Twilio: " + "; ".join(errors))
        return {"provider": "twilio", "messages": messages, "accepted": [m["to"] for m in messages]}

    def message_status(self, message_sid: str) -> dict[str, Any]:
        """Twilio's current status for one message (queued, sent, delivered, undelivered, failed)."""
        if not message_sid.isalnum():
            raise DeliveryError("Twilio: bad message id")
        url = f"{self.a.twilio_url.rstrip('/')}/Accounts/{self._sid}/Messages/{message_sid}.json"
        try:
            with _http_client(self.a.timeout, self.http_transport) as c:
                r = c.get(url, auth=(self._sid, self._token))
        except Exception as exc:  # noqa: BLE001
            raise DeliveryError(f"Twilio: {type(exc).__name__}: {exc}") from None
        if r.status_code >= 300:
            raise DeliveryError(f"Twilio: HTTP {r.status_code}: {r.text[:200]}")
        return _twilio_fields(r)


TWILIO_FINAL = ("delivered", "undelivered", "failed", "canceled", "read")


def _twilio_fields(r: Any) -> dict[str, Any]:
    """The parts of Twilio's answer worth keeping: its message SID, status and any error. Not the body."""
    try:
        j = r.json()
    except ValueError:
        return {}
    out = {"sid": str(j.get("sid") or ""), "status": str(j.get("status") or "")}
    if j.get("error_code"):
        out["error"] = _text(f"{j.get('error_code')} {j.get('error_message') or ''}")
    return out


def build_transports(cfg: C.Config, http_transport: Any = None,
                     smtp_factory: Callable[..., Any] | None = None) -> dict[str, Transport]:
    """email and sms transports from the config and the environment."""
    a = cfg.alerts
    outbox = DryRunTransport(cfg.data_dir / "alerts" / "outbox.jsonl")
    if dry_run_forced():
        return {"email": outbox, "sms": outbox}
    from sentinel import keystore

    keystore.load_service_credentials()  # root-only credentials file for the services (never overrides env)
    env = os.environ.get
    out: dict[str, Transport] = {}
    if a.email_transport == "dry-run":
        out["email"] = outbox
    elif not C.alert_recipients(cfg, "email") or not a.email_from:
        out["email"] = Misconfigured(a.email_transport, "email: [alerts] email_from and email_to (or [client]"
                                     " email_to) must be set")
    elif a.email_transport == "smtp":
        user, pw = env(C.ENV_SMTP_USER), env(C.ENV_SMTP_PASSWORD)
        if not a.smtp_host:
            out["email"] = Misconfigured("smtp", "email: [alerts] smtp_host is not set")
        elif user and not pw:
            out["email"] = Misconfigured("smtp", f"email: {C.ENV_SMTP_USER} is set but {C.ENV_SMTP_PASSWORD} is not")
        else:
            out["email"] = SmtpTransport(a, user, pw, smtp_factory)
    else:
        key = env(C.ENV_SENDGRID_KEY)
        out["email"] = SendGridTransport(a, key, http_transport) if key else Misconfigured(
            "sendgrid", f"email: {C.ENV_SENDGRID_KEY} is not set")
    if a.sms_transport == "dry-run":
        out["sms"] = outbox
    elif not C.alert_recipients(cfg, "sms") or not a.sms_from:
        out["sms"] = Misconfigured("twilio", "sms: [alerts] sms_from and sms_to (or [client] sms_to) must be set")
    else:
        sid, tok = env(C.ENV_TWILIO_SID), env(C.ENV_TWILIO_TOKEN)
        out["sms"] = TwilioTransport(a, sid, tok, http_transport) if sid and tok else Misconfigured(
            "twilio", f"sms: {C.ENV_TWILIO_SID} and {C.ENV_TWILIO_TOKEN} must be set")
    return out
