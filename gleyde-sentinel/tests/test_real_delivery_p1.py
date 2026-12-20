"""Phase 1 (real alert delivery): `sentinel alerts test-send`, `sentinel alerts confirm`, the doctor's
real-send check, and loud reporting of deliveries that keep failing.

Nothing leaves the machine. Email goes to a real SMTP server with STARTTLS on 127.0.0.1 (throwaway
certificate). SendGrid and Twilio are answered by an in-process HTTP stand-in that replies the way their
documented APIs do. Proving that a real provider delivers to a real inbox needs real credentials and a
person: see docs/sentinel/FIRST-REAL-SEND.md.
"""

from __future__ import annotations

import argparse
import json
import re
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from sentinel import audit, doctor
from sentinel.alerts import health as H
from sentinel.alerts import outbox
from sentinel.alerts import testsend as TS
from sentinel.alerts.engine import AlertEngine, AlertInput
from sentinel.alerts.transports import (DeliveryError, MockTransport, SendGridTransport, SmtpTransport,
                                        TwilioTransport)
from sentinel.config import Config
from tests.test_real_tls_3d import MiniSMTP, pki  # noqa: F401 - the pki fixture

SG_KEY = "SG.fake-key-for-tests-only"  # pragma: allowlist secret - test only
TW_TOKEN = "fake-twilio-token-for-tests"  # pragma: allowlist secret - test only


@pytest.fixture(autouse=True)
def real_mode(monkeypatch):
    """conftest forces dry-run for every test; these tests check the real-send path with stand-in servers."""
    monkeypatch.delenv("GLEYDE_ALERTS_DRY_RUN", raising=False)


def checks(cfg: Config, db) -> dict[str, doctor.Check]:
    return {c.id: c for c in doctor.check_alerts(cfg, db, 0.0) + doctor.check_real_sends(cfg, db)}


def email_cfg(cfg: Config, transport: str = "sendgrid") -> Config:
    a = cfg.alerts
    a.email_transport, a.email_from, a.email_to = transport, "sentinel@test.invalid", ["owner@test.invalid"]
    return cfg


def sms_cfg(cfg: Config) -> Config:
    a = cfg.alerts
    a.sms_transport, a.sms_from, a.sms_to = "twilio", "+15005550006", ["+15005550010", "+15005550011"]
    return cfg


class Provider:
    """Answers like SendGrid's v3 mail API and Twilio's Messages API. Records what it was asked."""

    def __init__(self, sg_status: int = 202, twilio_final: str = "delivered", twilio_post: int = 201) -> None:
        self.sg_status, self.twilio_final, self.twilio_post = sg_status, twilio_final, twilio_post
        self.requests: list[httpx.Request] = []
        self.sent_sms: list[str] = []

    def __call__(self, req: httpx.Request) -> httpx.Response:
        self.requests.append(req)
        if req.url.host == "api.sendgrid.com":
            if self.sg_status >= 300:
                return httpx.Response(self.sg_status, json={"errors": [{"message": "The provided authorization "
                                                                      "grant is invalid"}]})
            return httpx.Response(self.sg_status, headers={"X-Message-Id": "sg-msg-123abc"})
        if req.method == "POST":
            form = dict(x.split("=", 1) for x in req.content.decode().split("&"))
            self.sent_sms.append(httpx.QueryParams(req.content.decode()).get("Body") or "")
            n = len(self.sent_sms)
            if self.twilio_post >= 300:
                return httpx.Response(self.twilio_post, json={"code": 21211, "message": "Invalid 'To' Phone Number"})
            return httpx.Response(self.twilio_post, json={"sid": f"SM{n:032d}", "status": "queued",
                                                          "to": form.get("To"), "body": "x"})
        sid = req.url.path.rsplit("/", 1)[-1].removesuffix(".json")
        body = {"sid": sid, "status": self.twilio_final}
        if self.twilio_final in ("undelivered", "failed"):
            body.update(error_code=30003, error_message="Unreachable destination handset")
        return httpx.Response(200, json=body)


def transports(cfg: Config, p: Provider) -> dict:
    mt = httpx.MockTransport(p)
    return {"email": SendGridTransport(cfg.alerts, SG_KEY, mt),
            "sms": TwilioTransport(cfg.alerts, "AC" + "0" * 32, TW_TOKEN, mt)}


# ---- email over a real SMTP server with STARTTLS --------------------------------------------------------
def test_smtp_test_send_reports_the_servers_answer_and_carries_a_code(cfg, db, pki):  # noqa: F811
    srv = MiniSMTP(pki)
    srv.start()
    try:
        email_cfg(cfg, "smtp")
        a = cfg.alerts
        a.smtp_host, a.smtp_port, a.smtp_ca_file, a.timeout = "127.0.0.1", srv.port, pki["ca"], 10
        tr = {"email": SmtpTransport(a, None, None)}
        [o] = TS.send_test(cfg, db, transports=tr)
    finally:
        srv.close()
    assert o.ok, o
    assert o.response["response"] == "250 queued"  # the server's own reply to DATA
    assert o.response["server"] == f"127.0.0.1:{srv.port}"
    assert re.fullmatch(r"GS-[A-HJ-NP-Z2-9]{6}", o.code)
    [m] = srv.messages
    assert m["tls"] and o.code in m["data"] and "sentinel alerts confirm" in m["data"]
    row = db.query_one("SELECT * FROM alert_test_sends")
    assert row["ok"] == 1 and row["code"] == o.code and "250 queued" in row["response"]
    # accepted is not proven: the doctor still warns until a person confirms
    c = checks(cfg, db)["alerts.realsend.email"]
    assert c.status == doctor.WARN and "nobody has confirmed" in c.detail
    TS.confirm(db, o.code.lower().removeprefix("gs-"))  # typed loosely off a phone screen
    c = checks(cfg, db)["alerts.realsend.email"]
    assert c.status == doctor.PASS and "confirmed received" in c.detail


def test_smtp_partly_refused_recipients_fail_the_test(cfg, db):
    email_cfg(cfg, "smtp")
    cfg.alerts.smtp_host, cfg.alerts.email_to = "mail.test.invalid", ["owner@test.invalid", "typo@test.invalid"]

    class Partial:
        def __init__(self, *a, **k):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def starttls(self, context=None):
            pass

        def data(self, m):
            return (250, b"2.0.0 Ok: queued as 4QK1")

        def send_message(self, em):
            self.data(em)
            return {"typo@test.invalid": (550, b"5.1.1 mailbox unavailable")}

    [o] = TS.send_test(cfg, db, transports={"email": SmtpTransport(cfg.alerts, None, None, Partial)})
    assert not o.ok and "typo@test.invalid (550 5.1.1 mailbox unavailable)" in o.error
    assert o.response["accepted"] == ["owner@test.invalid"]
    assert db.query_one("SELECT code FROM alert_test_sends")["code"] is None  # nothing to confirm
    assert checks(cfg, db)["alerts.realsend.email"].status == doctor.WARN


def test_sms_test_text_is_always_one_segment():
    code = TS.new_code()
    for host in ("pc", "DESKTOP-4KQ7V2B.office.example.lan", "Mac-1734567890123.local", "x" * 200,
                 "Büro-Rezeption-PC", ""):
        t = TS.sms_text(host or "this computer", code)
        assert len(t) <= TS.SMS_MAX and t.endswith(f"sentinel alerts confirm {code}") and t.isascii(), (host, t)
    assert "DESKTOP-4KQ7V2B:" in TS.sms_text("DESKTOP-4KQ7V2B.office.example.lan", code)


# ---- SendGrid and Twilio (stand-in HTTP) ------------------------------------------------------------------
def test_sendgrid_and_twilio_report_provider_ids_and_delivery_status(cfg, db):
    sms_cfg(email_cfg(cfg))
    p = Provider()
    outs = {o.channel: o for o in TS.send_test(cfg, db, transports=transports(cfg, p), sleep=lambda s: None)}
    e, s = outs["email"], outs["sms"]
    assert e.ok and e.response["response"] == "HTTP 202" and e.response["message_id"] == "sg-msg-123abc"
    assert s.ok and s.provider_status == "delivered"
    assert [m["sid"] for m in s.response["messages"]] == [f"SM{1:032d}", f"SM{2:032d}"]
    assert len(p.sent_sms) == 2 and all(s.code in body and len(body) <= 160 for body in p.sent_sms)
    assert e.code != s.code
    # secrets never end up in what is stored or shown
    stored = json.dumps(db.query("SELECT * FROM alert_test_sends")) + json.dumps(db.query("SELECT * FROM audit_log"))
    assert SG_KEY not in stored and TW_TOKEN not in stored
    events = [r["event"] for r in db.query("SELECT event FROM audit_log ORDER BY id")]
    assert events.count("alert_test_send") == 2


def test_twilio_undelivered_is_a_failure_with_the_carriers_reason(cfg, db):
    sms_cfg(cfg)
    [o] = TS.send_test(cfg, db, transports=transports(cfg, Provider(twilio_final="undelivered")),
                       sleep=lambda s: None)
    assert not o.ok and "undelivered" in o.error and "30003 Unreachable destination handset" in o.error
    c = checks(cfg, db)["alerts.realsend.sms"]
    assert c.status == doctor.WARN and "failed" in c.detail


def test_twilio_still_queued_after_the_wait_is_reported_honestly(cfg, db):
    sms_cfg(cfg)
    clock = iter(range(0, 1000, 5)).__next__
    [o] = TS.send_test(cfg, db, transports=transports(cfg, Provider(twilio_final="sent")), wait=10,
                       sleep=lambda s: None, clock=lambda: float(clock()))
    assert o.ok and o.provider_status == "sent"
    assert any("not yet 'delivered'" in n for n in o.notes)


def test_provider_refusal_shows_the_actual_answer(cfg, db):
    email_cfg(cfg)
    [o] = TS.send_test(cfg, db, transports=transports(cfg, Provider(sg_status=401)))
    assert not o.ok and "HTTP 401" in o.error and "authorization grant is invalid" in o.error
    assert SG_KEY not in o.error


# ---- refusals: nothing real to test -----------------------------------------------------------------------
def test_refuses_in_dry_run_and_without_a_real_channel(cfg, db, monkeypatch):
    with pytest.raises(TS.SendTestError, match="no channel is set to send for real"):
        TS.send_test(cfg, db)
    email_cfg(cfg)
    monkeypatch.setenv("GLEYDE_ALERTS_DRY_RUN", "1")
    with pytest.raises(TS.SendTestError, match="GLEYDE_ALERTS_DRY_RUN"):
        TS.send_test(cfg, db, transports=transports(cfg, Provider()))
    monkeypatch.delenv("GLEYDE_ALERTS_DRY_RUN")
    [o] = TS.send_test(cfg, db, ["sms"], transports=transports(cfg, Provider()))
    assert not o.ok and "dry-run" in o.error
    assert db.query("SELECT * FROM alert_test_sends") == []  # nothing real was attempted


def test_a_second_test_within_a_minute_needs_force(cfg, db):
    email_cfg(cfg)
    tr = transports(cfg, Provider())
    TS.send_test(cfg, db, transports=tr)
    with pytest.raises(TS.SendTestError, match="wait a minute"):
        TS.send_test(cfg, db, transports=tr)
    assert TS.send_test(cfg, db, transports=tr, force=True)[0].ok


def test_missing_credentials_fail_with_the_reason(cfg, db):
    email_cfg(cfg)  # sendgrid, but no GLEYDE_SENDGRID_API_KEY in the environment
    [o] = TS.send_test(cfg, db)
    assert not o.ok and "GLEYDE_SENDGRID_API_KEY is not set" in o.error


# ---- confirmation ---------------------------------------------------------------------------------------------
def test_confirm_rejects_unknown_and_old_codes_and_settings_changes_make_it_stale(cfg, db):
    email_cfg(cfg)
    [o] = TS.send_test(cfg, db, transports=transports(cfg, Provider()))
    with pytest.raises(TS.SendTestError, match="no test message with code"):
        TS.confirm(db, "GS-ZZZZZZ")
    row = db.query_one("SELECT epoch FROM alert_test_sends")
    with pytest.raises(TS.SendTestError, match="more than 14 days old"):
        TS.confirm(db, o.code, now=row["epoch"] + 15 * 86400)
    TS.confirm(db, o.code)
    assert TS.confirm(db, o.code)["already"]
    assert "alert_test_confirmed" in [r["event"] for r in db.query("SELECT event FROM audit_log")]
    assert H.test_send_status(cfg, db)["email"]["state"] == "confirmed"
    cfg.alerts.email_to = ["someone-else@test.invalid"]  # the proof was for other recipients
    st = H.test_send_status(cfg, db)["email"]
    assert st["state"] == "stale"
    assert checks(cfg, db)["alerts.realsend.email"].status == doctor.WARN


def test_doctor_warns_when_never_tested_and_skips_dry_run_channels(cfg, db):
    c = checks(cfg, db)
    assert not any(k.startswith("alerts.realsend") for k in c)  # both dry-run: covered by alerts.email/sms
    email_cfg(cfg)
    c = checks(cfg, db)["alerts.realsend.email"]
    assert c.status == doctor.WARN and "has ever been sent" in c.detail and "test-send" in c.fix


# ---- loud failures ---------------------------------------------------------------------------------------------
class Down(MockTransport):
    real = True
    name = "smtp"

    def send(self, msg):
        raise DeliveryError("SMTP mail.test.invalid:587: ConnectionRefusedError: [Errno 111] Connection refused")


class Up(MockTransport):
    real = True
    name = "smtp"

    def send(self, msg):
        super().send(msg)
        return {"provider": "smtp", "response": "250 2.0.0 Ok: queued as ABC"}


def test_retries_past_the_threshold_are_loud_in_doctor_status_and_dashboard(cfg, db, monkeypatch):
    email_cfg(cfg, "smtp")
    cfg.alerts.routes = {"critical": ["email"], "high": [], "medium": [], "info": []}
    tr = {"email": Down(), "sms": MockTransport()}
    clock = [time.time() + 5]  # the engine stamps rows with real time
    w = outbox.DeliveryWorker(cfg, db, tr, clock=lambda: clock[0], send_timeout=5)
    monkeypatch.setattr(outbox, "ensure_worker", lambda *a, **k: w)
    AlertEngine(cfg, db, transports=tr, queued=True).raise_alert(
        AlertInput("test", "k", "Canary touched", ["Path: /x"], "critical"))
    w.process_due()  # attempt 1
    assert not H.delivery_problems(cfg, db)["loud"]  # one failure: below retry_warn_attempts (2)
    clock[0] += 61
    w.process_due()  # attempt 2
    probs = H.delivery_problems(cfg, db)
    assert probs["loud"] and "still failing after 2 attempt(s)" in probs["lines"][0]
    assert "Connection refused" in probs["lines"][0]
    c = {x.id: x for x in doctor.check_alerts(cfg, db, clock[0])}
    assert c["alerts.retrying.email"].status == doctor.FAIL
    from sentinel.status import collect_status

    st = collect_status(cfg, db)
    assert not st["ok"] and any(p.startswith("ALERTS NOT GETTING THROUGH") for p in st["problems"])
    for _ in range(2):  # attempts 3 and 4: gives up
        clock[0] += 1801
        w.process_due()
    probs = H.delivery_problems(cfg, db)
    assert probs["failing"]["email"]["count"] == 1 and not probs["retrying"]
    c = {x.id: x for x in doctor.check_alerts(cfg, db, clock[0])}
    assert c["alerts.failing.email"].status == doctor.FAIL

    from sentinel.dashboard.app import create_app
    from tests.test_dashboard import login

    client = login(TestClient(create_app(cfg, db), base_url="http://127.0.0.1"), cfg, db)
    page = client.get("/")
    assert "ALERTS NOT GETTING THROUGH" in page.text and "could not be delivered" in page.text
    assert "Never tested" in client.get("/alerts").text

    # the channel works again: a later real delivery clears the banner (the failed alert went to the digest)
    w.transports["email"] = Up()
    AlertEngine(cfg, db, transports=w.transports, queued=True).raise_alert(
        AlertInput("test", "k2", "Canary touched again", ["Path: /y"], "critical"))
    clock[0] += 1
    w.process_due()
    assert not H.delivery_problems(cfg, db)["loud"]
    assert "ALERTS NOT GETTING THROUGH" not in client.get("/").text
    row = db.query_one("SELECT response FROM alert_deliveries WHERE status='sent'")
    assert "queued as ABC" in row["response"]  # the provider's answer is kept for every real delivery


def test_retry_warn_attempts_is_validated(tmp_path):
    from sentinel.config import load_config

    p = tmp_path / "s.toml"
    p.write_text(f'data_dir = "{(tmp_path / "d").as_posix()}"\n[alerts]\nretry_warn_attempts = 9\n')
    with pytest.raises(Exception, match="retry_warn_attempts"):
        load_config(p)


# ---- the CLI -----------------------------------------------------------------------------------------------------
def test_cli_test_send_prints_the_provider_answer_and_next_step(cfg, db, monkeypatch, capsys):
    from sentinel import cli

    email_cfg(cfg)
    p = Provider()
    monkeypatch.setattr("sentinel.alerts.testsend.build_transports", lambda c: transports(c, p))
    monkeypatch.setattr(cli, "_open", lambda c: db)
    ns = argparse.Namespace(channel=None, wait=0.0, force=False, json=False)
    assert cli.cmd_alerts_test_send(cfg, ns) == cli.EXIT_OK
    out = capsys.readouterr().out
    assert "DELIVERED TO PROVIDER" in out and "provider response: HTTP 202" in out and "sg-msg-123abc" in out
    code = re.search(r"sentinel alerts confirm (GS-\w+)", out).group(1)
    assert cli.cmd_alerts_confirm(cfg, argparse.Namespace(code=code)) == cli.EXIT_OK
    assert "reached a person" in capsys.readouterr().out
    assert cli.cmd_alerts_confirm(cfg, argparse.Namespace(code="GS-NOPE22")) == cli.EXIT_ERROR


def test_retention_keeps_the_newest_successful_test_per_channel(cfg, db):
    from sentinel import retention

    email_cfg(cfg)
    tr = transports(cfg, Provider())
    for _ in range(3):
        TS.send_test(cfg, db, transports=tr, force=True)
    db.execute("UPDATE alert_test_sends SET epoch = epoch - 400 * 86400")
    retention.purge(cfg, db)
    rows = db.query("SELECT id FROM alert_test_sends")
    assert len(rows) == 1 and H.test_send_status(cfg, db)["email"]["state"] == "accepted"
    assert audit.verify(db).ok
