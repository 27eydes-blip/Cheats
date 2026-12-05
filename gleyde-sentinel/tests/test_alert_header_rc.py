"""Release-candidate review #8: alert text comes partly from file names and web pages an attacker controls.
A newline in it must never become a new mail header (or a fake line in an SMS)."""

from __future__ import annotations

from sentinel.alerts.engine import AlertEngine, AlertInput
from sentinel.alerts.transports import MockTransport


def test_control_characters_in_alert_text_cannot_add_headers(cfg, db):
    tr = {"email": MockTransport(), "sms": MockTransport()}
    evil = "Canary touched\r\nBcc: attacker@example.invalid\r\n\r\nfake body"
    AlertEngine(cfg, db, transports=tr).raise_alert(
        AlertInput("test", "k", evil, ["Path: /x\r\nX-Injected: 1"], "critical"))
    sent = tr["email"].sent + tr["sms"].sent
    assert sent
    for msg in sent:
        for value in vars(msg).values():
            if isinstance(value, str):
                assert "\nBcc:" not in value and "\rBcc:" not in value and "\nX-Injected" not in value
