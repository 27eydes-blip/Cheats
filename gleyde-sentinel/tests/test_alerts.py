"""Phase 2B item 2: alert engine. No test sends anything: conftest forces dry-run, and the
real transports are only exercised against mocked SMTP servers and HTTP transports."""
from __future__ import annotations

import json
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest

from sentinel import cli, keystore
from sentinel.alerts import sources as SRC
from sentinel.alerts.engine import AlertEngine, AlertInput, check_in_background, maybe_check
from sentinel.alerts.redact import MASK, redact
from sentinel.alerts.transports import (DeliveryError, DryRunTransport, Message, Misconfigured, MockTransport, SendGridTransport,
                                        SmtpTransport, TwilioTransport, build_transports)
from sentinel.config import Config, load_config
from sentinel.core import run_scan
from sentinel.db import Database
from sentinel.scanner.checks import EICAR

SECRET = "sk-TEST-very-secret-value-1234567890"


class Clock:
    def __init__(self, t: float | None = None) -> None:
        self.t = t or time.time()

    def __call__(self) -> float:
        return self.t


def engine(cfg: Config, db: Database, clock: Clock | None = None, **mocks) -> tuple[AlertEngine, dict]:
    tr = {"email": mocks.get("email", MockTransport()), "sms": mocks.get("sms", MockTransport())}
    return AlertEngine(cfg, db, transports=tr, clock=clock or Clock()), tr


def inp(key: str = "a", sev: str | None = None, source: str = "test") -> AlertInput:
    return AlertInput(source, key, f"Something happened: {key}", ["Path: /x/y"], sev)


def statuses(db: Database, channel: str) -> list[str]:
    return [d["status"] for d in db.query("SELECT status FROM alert_deliveries WHERE channel=? ORDER BY id",
                                          (channel,))]


# ---- routing, dedup, rate limits, grouping ---------------------------------------------------
def test_routing_by_severity(cfg: Config, db: Database):
    eng, tr = engine(cfg, db)
    eng.raise_alert(inp("c", "critical"))
    eng.raise_alert(inp("h", "high"))
    eng.raise_alert(inp("m", "medium"))
    eng.raise_alert(inp("i", "info"))
    assert [m.subject for m in tr["email"].sent] == ["[Gleyde Sentinel] CRITICAL: Something happened: c",
                                                      "[Gleyde Sentinel] HIGH: Something happened: h"]
    assert len(tr["sms"].sent) == 1 and tr["sms"].sent[0].body.startswith("Gleyde Sentinel CRITICAL on ")
    pending = [r["title"] for r in db.query("SELECT title FROM alerts WHERE digest_pending=1")]
    assert pending == ["Something happened: m", "Something happened: i"]


def test_routes_and_overrides_from_config(cfg: Config, db: Database):
    cfg.alerts.routes = {"critical": ["email"], "high": [], "medium": ["sms"], "info": []}
    cfg.alerts.severity_overrides = {"yara_high": "critical"}
    eng, tr = engine(cfg, db)
    a, _ = eng.raise_alert(AlertInput("yara_high", "k", "YARA"))
    assert a["severity"] == "critical" and len(tr["email"].sent) == 1 and not tr["sms"].sent
    eng.raise_alert(inp("m", "medium"))
    assert len(tr["sms"].sent) == 1
    eng.raise_alert(inp("h", "high"))  # dashboard only
    assert len(tr["email"].sent) == 1 and db.query_one("SELECT COUNT(*) n FROM alerts")["n"] == 3


def test_dedup_window_collapses_with_count(cfg: Config, db: Database):
    clock = Clock()
    eng, tr = engine(cfg, db, clock)
    for _ in range(5):
        eng.raise_alert(inp("same", "high"))
        clock.t += 60
    rows = db.query("SELECT * FROM alerts")
    assert len(rows) == 1 and rows[0]["count"] == 5 and len(tr["email"].sent) == 1
    clock.t += cfg.alerts.dedup_window_minutes * 60  # window over: a new alert, sent again
    _, new = eng.raise_alert(inp("same", "high"))
    assert new and len(tr["email"].sent) == 2
    eng.raise_alert(inp("other", "high"))  # different subject: not a duplicate
    assert len(tr["email"].sent) == 3


def test_rate_limit_overflows_to_digest(cfg: Config, db: Database):
    clock = Clock()
    cfg.alerts.rate_limit_per_hour = {"sms": 2, "email": 3}
    cfg.alerts.routes["high"] = ["sms", "email"]
    eng, tr = engine(cfg, db, clock)
    for i in range(5):
        eng.raise_alert(inp(f"k{i}", "high"))
    assert len(tr["sms"].sent) == 2 and len(tr["email"].sent) == 3
    assert statuses(db, "sms") == ["dry-run", "dry-run", "rate_limited", "rate_limited", "rate_limited"]
    assert db.query_one("SELECT COUNT(*) n FROM alerts WHERE digest_pending=1")["n"] == 3  # not lost
    clock.t += 3601
    eng.raise_alert(inp("later", "high"))
    assert len(tr["sms"].sent) == 3  # the hour rolled over


def test_critical_bypasses_normal_cap_but_has_its_own(cfg: Config, db: Database):
    clock = Clock()
    cfg.alerts.rate_limit_per_hour = {"sms": 1, "email": 1}
    cfg.alerts.critical_rate_limit_per_hour = {"sms": 3, "email": 4}
    cfg.alerts.routes["high"] = ["sms", "email"]
    eng, tr = engine(cfg, db, clock)
    eng.raise_alert(inp("h0", "high"))
    eng.raise_alert(inp("h1", "high"))  # normal cap hit
    assert statuses(db, "sms") == ["dry-run", "rate_limited"]
    for i in range(5):
        eng.raise_alert(inp(f"c{i}", "critical"))
    # criticals ignore the normal cap (already full) and stop at their own
    assert statuses(db, "sms")[2:] == ["dry-run"] * 3 + ["rate_limited"] * 2
    assert len(tr["sms"].sent) == 4 and len(tr["email"].sent) == 5
    assert db.query_one("SELECT COUNT(*) n FROM alerts WHERE digest_pending=1")["n"] == 3


def test_suppressed_summary_message(cfg: Config, db: Database):
    clock = Clock()
    cfg.alerts.rate_limit_per_hour = {"sms": 1, "email": 1}
    cfg.alerts.routes["high"] = ["sms", "email"]
    eng, tr = engine(cfg, db, clock)
    for i in range(4):
        eng.raise_alert(inp(f"k{i}", "high"))
    assert eng.send_suppressed_summaries() == {"email": 3, "sms": 3}
    body = tr["sms"].sent[-1].body
    assert "3 more alert(s) suppressed" in body and "high 3" in body
    assert "3 more alert(s) suppressed" in tr["email"].sent[-1].subject
    # one summary per channel per hour; new suppressions wait for the next one
    eng.raise_alert(inp("k9", "high"))
    assert eng.send_suppressed_summaries() == {}
    clock.t += 3601
    assert eng.send_suppressed_summaries() == {"email": 1, "sms": 1}
    assert eng.send_suppressed_summaries() == {}  # nothing new
    kinds = [r["kind"] for r in db.query("SELECT kind FROM alert_deliveries WHERE channel='sms' ORDER BY id")]
    assert kinds.count("summary") == 2
    # summaries do not use up the alert cap
    assert eng.limit_for("sms", "summary") == 1


def test_rate_limit_config_validation(tmp_path):
    from sentinel.config import load_config
    p = tmp_path / "c.toml"
    p.write_text(f'data_dir = "{Path(tmp_path).as_posix()}"\n[alerts.critical_rate_limit_per_hour]\nsms = 0\n')
    with pytest.raises(ValueError):
        load_config(p)


def test_burst_is_grouped(cfg: Config, db: Database):
    eng, tr = engine(cfg, db)
    inputs = [AlertInput("quarantine", f"sha{i}", f"File quarantined: f{i}") for i in range(30)]
    grouped = eng._group(inputs + [inp("x", "info")])
    assert len(grouped) == 2
    g = next(g for g in grouped if g.source == "quarantine")
    assert g.title == "30 new quarantine alerts" and g.detail[-1].startswith("... and 16 more")


def test_failed_delivery_is_recorded_redacted_and_kept_for_digest(cfg: Config, db: Database, monkeypatch):
    monkeypatch.setenv("GLEYDE_SMTP_PASSWORD", SECRET)
    eng, tr = engine(cfg, db, email=MockTransport(fail=f"535 auth failed for password {SECRET}"))
    a, _ = eng.raise_alert(inp("x", "high"))
    d = db.query_one("SELECT * FROM alert_deliveries")
    assert d["status"] == "failed" and SECRET not in d["error"] and MASK in d["error"]
    assert db.query_one("SELECT digest_pending FROM alerts WHERE id=?", (a["id"],))["digest_pending"] == 1


# ---- digest ---------------------------------------------------------------------------------------
def at(day: str, hhmm: str) -> float:
    return time.mktime(datetime.strptime(f"{day} {hhmm}", "%Y-%m-%d %H:%M").timetuple())


def test_digest_daily_and_only_when_needed(cfg: Config, db: Database):
    clock = Clock(at("2026-03-10", "07:00"))
    db.set_setting("alerts_last_digest_epoch", str(at("2026-03-09", "08:00")))
    eng, tr = engine(cfg, db, clock)
    eng.raise_alert(inp("m1", "medium"))
    eng.raise_alert(inp("m2", "medium"))
    assert eng.send_digest() is None  # before 08:00
    clock.t = at("2026-03-10", "08:00") + 30
    out = eng.send_digest()
    assert out == {"sent": True, "alerts": 2}
    [msg] = tr["email"].sent
    assert "daily digest: 2 alert(s)" in msg.subject and "[MEDIUM]" in msg.body and "medium 2" in msg.body
    assert db.query_one("SELECT COUNT(*) n FROM alerts WHERE digest_pending=1")["n"] == 0
    assert eng.send_digest() is None  # once a day
    clock.t = at("2026-03-11", "08:01")
    assert eng.send_digest() == {"sent": False, "alerts": 0} and len(tr["email"].sent) == 1  # nothing to say


def test_failed_digest_is_retried(cfg: Config, db: Database):
    clock = Clock(at("2026-03-10", "09:00"))
    db.set_setting("alerts_last_digest_epoch", str(at("2026-03-09", "08:00")))
    bad = MockTransport(fail="connection refused")
    eng, _ = engine(cfg, db, clock, email=bad)
    eng.raise_alert(inp("m", "medium"))
    assert eng.send_digest() == {"sent": False, "alerts": 1}
    assert db.query_one("SELECT digest_pending FROM alerts")["digest_pending"] == 1
    bad.fail = None
    assert eng.send_digest()["sent"] and len(bad.sent) == 1


# ---- sources --------------------------------------------------------------------------------------
def test_quarantine_and_yara_sources(cfg: Config, db: Database, tmp_path: Path):
    eng, tr = engine(cfg, db)
    eng.check()  # first check: watermarks
    target = tmp_path / "t"
    target.mkdir()
    (target / "eicar.com").write_bytes(EICAR)
    run_scan(cfg, db, target)
    res = eng.check()
    srcs = sorted(a["source"] for a in res.raised)
    assert srcs == ["quarantine"]  # the YARA HIGH hit on the same file is covered by the quarantine alert
    assert "eicar.com" in res.raised[0]["title"] and "SHA-256: " in res.raised[0]["detail"]
    assert eng.check().raised == []  # watermark moved
    # a HIGH match that was not quarantined (dry run) alerts on its own
    (target / "eicar2.com").write_bytes(EICAR + b" ")
    run_scan(cfg, db, target, quarantine=False)
    res = eng.check()
    assert [a["source"] for a in res.raised] == ["yara_high"] and "EICAR_Test_File" in res.raised[0]["detail"]


def test_first_check_skips_old_history(cfg: Config, db: Database):
    old = (datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=3)).isoformat(timespec="seconds") + "+00:00"
    new = (datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=1)).isoformat(timespec="seconds") + "+00:00"
    for when, path in ((old, "/old"), (new, "/new")):
        db.execute("INSERT INTO canary_events(path, event_type, occurred_at, process) VALUES (?, 'opened', ?, 'cat')",
                   (path, when))
    eng, tr = engine(cfg, db)
    titles = [a["title"] for a in eng.check().raised if a["source"] == "canary"]
    from sentinel.canary.describe import computer_name

    want = f"Decoy file opened: new on {computer_name(cfg)}"
    assert titles == [want]
    assert tr["sms"].sent and tr["sms"].sent[0].body.endswith(want)


def test_canary_alert_has_no_command_line(cfg: Config, db: Database):
    eng, _ = engine(cfg, db)
    eng.check()
    db.execute("INSERT INTO canary_events(path, event_type, occurred_at, process, pid, cmdline, exe, username)"
               " VALUES ('/share/passwords.xlsx', 'opened', ?, 'curl', 42, 'curl -u admin:hunter2 http://x', "
               "'/usr/bin/curl', 'bob')", (datetime.now(timezone.utc).replace(tzinfo=None).isoformat(),))
    [a] = eng.check().raised
    assert a["severity"] == "critical" and "Program: curl (process 42)" in a["detail"] and "hunter2" not in a["detail"]


def test_suppressed_canary_events_do_not_alert(cfg: Config, db: Database):
    eng, _ = engine(cfg, db)
    eng.check()
    db.execute("INSERT INTO canary_events(path, event_type, occurred_at, suppressed) VALUES ('/b', 'opened', ?, 1)",
               (datetime.now(timezone.utc).replace(tzinfo=None).isoformat(),))
    assert eng.check().raised == []


def test_watcher_down_condition_reminder_and_recovery(cfg: Config, db: Database, tmp_path: Path):
    from sentinel.canary import deploy, health

    clock = Clock()
    eng, tr = engine(cfg, db, clock)
    deploy(cfg, db, tmp_path / "share")  # canaries but no watcher
    res = eng.check()
    [a] = [x for x in res.raised if x["source"] == "watcher_down"]
    assert a["title"] == "Canary watcher is DOWN" and a["severity"] == "high"
    clock.t += 3600
    assert not [x for x in eng.check().raised if x["source"] == "watcher_down"]  # no repeat
    clock.t += cfg.alerts.reminder_hours * 3600
    [r] = [x for x in eng.check().raised if x["source"] == "watcher_down"]
    assert r["title"].endswith("(still)")
    health.beat(db, 3, "test", "now")
    [rec] = [x for x in eng.check().raised if x["source"] == "recovered"]
    assert rec["title"] == "Canary watcher is back up" and rec["severity"] == "info"


def test_scheduled_scan_failure_alerts(cfg: Config, db: Database, tmp_path: Path):
    from sentinel import schedule as S

    eng, tr = engine(cfg, db)
    eng.check()
    sch = S.Scheduler(cfg, db)
    s = sch.add("nightly", str(tmp_path / "missing"), "every:3600")
    sch.run(s)
    s2 = sch.add("other", str(tmp_path), "every:3600")
    db.execute("INSERT INTO schedule_runs(schedule_id, name, target, profile, trigger, started_at, finished_at,"
               " status, message, missed_count) VALUES (?, 'other', ?, 'quick', 'missed', 'x', 'y', 'missed', 'm', 3)",
               (s2["id"], s2["target"]))
    res = eng.check()
    got = {a["source"]: a for a in res.raised if a["source"].startswith("scan_")}
    assert got["scan_failed"]["title"] == "Scheduled scan nightly failed" and got["scan_failed"]["severity"] == "high"
    assert "not found" in got["scan_failed"]["detail"]
    assert got["scan_missed"]["severity"] == "medium"


def test_running_schedule_row_is_not_skipped(cfg: Config, db: Database):
    eng, _ = engine(cfg, db)
    eng.check()
    db.execute("INSERT INTO schedule_runs(schedule_id, name, target, profile, trigger, started_at, status)"
               " VALUES (1, 'a', '/t', 'quick', 'scheduled', 'x', 'running')")
    assert not eng.check().raised
    db.execute("UPDATE schedule_runs SET status='failed', finished_at='y', message='boom'")
    assert [a["title"] for a in eng.check().raised] == ["Scheduled scan a failed"]


def test_key_missing_and_ruleset_sync_sources(cfg: Config, db: Database):
    eng, _ = engine(cfg, db)
    keystore.record_blocked(db, "no quarantine key: ...", "file-watcher", refused=4)
    db.set_setting("ruleset_sync_status", json.dumps({"status": "failed", "at": "2026-03-10T00:00:00+00:00",
                                                      "message": "git clone failed"}))
    res = eng.check()
    by = {a["source"]: a for a in res.raised}
    assert by["key_missing"]["severity"] == "high" and "Files flagged but not quarantined: 4" in by["key_missing"]["detail"]
    assert by["ruleset_sync_failed"]["severity"] == "medium"
    assert not [a for a in eng.check().raised if a["source"] in ("key_missing", "ruleset_sync_failed")]
    keystore.clear_blocked(db)
    assert [a["title"] for a in eng.check().raised] == ["Quarantine works again (vault key available)"]


def test_rules_sync_failure_is_recorded(cfg: Config, tmp_path: Path, monkeypatch):
    from sentinel.ruleset import sync as SY

    def boom(*a, **k):
        raise SY.SyncError("git clone https://user:pa55word@example.invalid/x failed")

    monkeypatch.setattr(SY, "sync", boom)
    c = tmp_path / "s.toml"
    c.write_text(f'data_dir = "{Path(cfg.data_dir).as_posix()}"\n')
    assert cli.main(["--config", str(c), "rules", "sync"]) == 1
    st = json.loads(Database(cfg.db_path).get_setting("ruleset_sync_status"))
    assert st["status"] == "failed" and "pa55word" not in st["message"]


def test_one_broken_source_does_not_silence_others(cfg: Config, db: Database, monkeypatch):
    def broken(*a):
        raise RuntimeError(f"bad {SECRET}")

    monkeypatch.setattr(SRC, "SOURCES", [("broken", broken), ("key", SRC.key_missing)])
    monkeypatch.setenv("GLEYDE_TWILIO_AUTH_TOKEN", SECRET)
    keystore.record_blocked(db, "no key", "scan")
    eng, _ = engine(cfg, db)
    res = eng.check()
    assert [a["source"] for a in res.raised] == ["key_missing"]
    assert res.errors and SECRET not in res.errors[0]


# ---- no contents, no secrets ------------------------------------------------------------------------
def test_alerts_never_contain_file_contents(cfg: Config, db: Database, tmp_path: Path):
    cfg.alerts.routes = {k: ["sms", "email"] for k in ("critical", "high", "medium", "info")}
    eng = AlertEngine(cfg, db)  # real transport selection: dry-run outbox (forced)
    eng.check()
    marker = b"PRIVATE-" + b"CONTENT-MARKER-7731"
    target = tmp_path / "t"
    target.mkdir()
    (target / "eicar.com").write_bytes(EICAR + b"\n" + marker)
    (target / "eicar_dry.com").write_bytes(EICAR + b"\n" + marker + b"2")
    run_scan(cfg, db, target, quarantine=False)
    res = eng.check()
    assert res.raised
    outbox = (cfg.data_dir / "alerts" / "outbox.jsonl").read_text()
    assert "eicar.com" in outbox
    dump = outbox + json.dumps(db.query("SELECT * FROM alerts")) + json.dumps(db.query("SELECT * FROM alert_deliveries"))
    assert marker.decode() not in dump and EICAR.decode() not in dump


def test_secrets_never_reach_db_or_outbox(cfg: Config, db: Database, monkeypatch):
    for v in ("GLEYDE_SMTP_PASSWORD", "GLEYDE_SENDGRID_API_KEY", "GLEYDE_TWILIO_AUTH_TOKEN"):
        monkeypatch.setenv(v, SECRET)
    eng = AlertEngine(cfg, db)
    eng.raise_alert(AlertInput("test", "s", f"title with {SECRET}", [f"detail password={SECRET}"], "critical"))
    outbox = cfg.data_dir / "alerts" / "outbox.jsonl"
    for _ in range(200):  # delivery can be handed to the background worker: wait for it (flaky in Phase 3D)
        if outbox.exists():
            break
        time.sleep(0.05)
    blob = outbox.read_text() + json.dumps(db.query("SELECT * FROM alerts"))
    assert SECRET not in blob and MASK in blob


@pytest.mark.parametrize("text", [
    f"Authorization: Bearer {SECRET}", f"https://user:{SECRET}@host/x", f"password={SECRET}&x=1",
    f"token: {SECRET}", "key SG.abcdefghijklmnop.qrstuvwxyz0123456789",
])
def test_redact_patterns(text: str):
    out = redact(text)
    assert SECRET not in out and "SG.abcdefghijklmnop" not in out and MASK in out


def test_redact_env_values_in_any_form(monkeypatch):
    import base64
    from urllib.parse import quote

    monkeypatch.setenv("GLEYDE_TWILIO_ACCOUNT_SID", "AC123456789")
    monkeypatch.setenv("GLEYDE_TWILIO_AUTH_TOKEN", "tok/en+with=chars")
    basic = base64.b64encode(b"AC123456789:tok/en+with=chars").decode()
    s = redact(f"url /Accounts/AC123456789/ body {quote('tok/en+with=chars', safe='')} hdr {basic}")
    assert "AC123456789" not in s and "tok" not in s and basic not in s


# ---- transports (mocked, never real) ----------------------------------------------------------------
def test_dry_run_is_forced_in_tests_even_with_real_config(cfg: Config, monkeypatch):
    cfg.alerts.email_transport, cfg.alerts.sms_transport = "smtp", "twilio"
    monkeypatch.setenv("GLEYDE_SMTP_PASSWORD", SECRET)
    tr = build_transports(cfg)
    assert isinstance(tr["email"], DryRunTransport) and isinstance(tr["sms"], DryRunTransport)


def test_build_transports_misconfigured(cfg: Config, monkeypatch):
    monkeypatch.delenv("GLEYDE_ALERTS_DRY_RUN")
    cfg.alerts.email_transport, cfg.alerts.sms_transport = "sendgrid", "twilio"
    cfg.alerts.email_from, cfg.alerts.email_to = "a@example.com", ["b@example.com"]
    cfg.alerts.sms_from, cfg.alerts.sms_to = "+15550000000", ["+15550000001"]
    tr = build_transports(cfg)
    assert isinstance(tr["email"], Misconfigured) and "GLEYDE_SENDGRID_API_KEY is not set" in tr["email"].reason
    assert isinstance(tr["sms"], Misconfigured)
    cfg.alerts.email_transport = "smtp"
    monkeypatch.setenv("GLEYDE_SMTP_USER", "me")
    assert "smtp_host" in build_transports(cfg)["email"].reason
    cfg.alerts.smtp_host = "smtp.example.com"
    assert "GLEYDE_SMTP_PASSWORD" in build_transports(cfg)["email"].reason
    monkeypatch.setenv("GLEYDE_SMTP_PASSWORD", SECRET)
    assert isinstance(build_transports(cfg)["email"], SmtpTransport)
    cfg.alerts.email_to = []
    assert isinstance(build_transports(cfg)["email"], Misconfigured)


class FakeSMTP:
    instances: list["FakeSMTP"] = []

    def __init__(self, host, port, timeout=None, context=None, local_hostname=None):
        self.host, self.port, self.calls = host, port, []
        FakeSMTP.instances.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.calls.append("quit")

    def starttls(self, context=None):
        self.calls.append("starttls")

    def login(self, user, pw):
        self.calls.append(("login", user))

    def send_message(self, em):
        self.calls.append(("send", em["To"], em["Subject"], em.get_content()))


def test_smtp_transport_uses_tls_and_env_credentials(cfg: Config):
    a = cfg.alerts
    a.smtp_host, a.email_from = "smtp.example.com", "sentinel@example.com"
    t = SmtpTransport(a, "me", SECRET, smtp_factory=FakeSMTP)
    t.send(Message("email", "subj", "body", ["x@example.com", "y@example.com"]))
    s = FakeSMTP.instances[-1]
    assert s.calls[0] == "starttls" and s.calls[1] == ("login", "me")
    assert s.calls[2][:3] == ("send", "x@example.com, y@example.com", "subj")


def test_smtp_error_is_redacted(cfg: Config, monkeypatch):
    import smtplib

    monkeypatch.setenv("GLEYDE_SMTP_PASSWORD", SECRET)

    class Boom(FakeSMTP):
        def login(self, user, pw):
            raise smtplib.SMTPAuthenticationError(535, f"bad credentials {pw}".encode())

    cfg.alerts.smtp_host = "smtp.example.com"
    with pytest.raises(Exception) as ei:
        SmtpTransport(cfg.alerts, "me", SECRET, smtp_factory=Boom).send(Message("email", "s", "b", ["x@e.com"]))
    assert SECRET not in str(ei.value)


def test_sendgrid_transport_request(cfg: Config, monkeypatch):
    monkeypatch.setenv("GLEYDE_SENDGRID_API_KEY", SECRET)
    seen = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        if len(seen) == 1:
            return httpx.Response(202)
        return httpx.Response(401, text=f"invalid key {SECRET}")

    cfg.alerts.email_from = "s@example.com"
    t = SendGridTransport(cfg.alerts, SECRET, http_transport=httpx.MockTransport(handler))
    t.send(Message("email", "subj", "body", ["x@example.com"]))
    req = seen[0]
    assert req.url == "https://api.sendgrid.com/v3/mail/send" and req.headers["authorization"] == f"Bearer {SECRET}"
    body = json.loads(req.content)
    assert body["personalizations"][0]["to"] == [{"email": "x@example.com"}] and body["subject"] == "subj"
    with pytest.raises(Exception) as ei:
        t.send(Message("email", "s", "b", ["x@example.com"]))
    assert "HTTP 401" in str(ei.value) and SECRET not in str(ei.value)


def test_twilio_transport_request(cfg: Config, monkeypatch):
    monkeypatch.setenv("GLEYDE_TWILIO_ACCOUNT_SID", "AC0000test")
    monkeypatch.setenv("GLEYDE_TWILIO_AUTH_TOKEN", SECRET)
    seen = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return httpx.Response(201, json={"sid": "SM1"})

    cfg.alerts.sms_from = "+15550000000"
    t = TwilioTransport(cfg.alerts, "AC0000test", SECRET, http_transport=httpx.MockTransport(handler))
    t.send(Message("sms", "", "hello", ["+15550000001", "+15550000002"]))
    assert len(seen) == 2
    assert str(seen[0].url) == "https://api.twilio.com/2010-04-01/Accounts/AC0000test/Messages.json"
    assert seen[0].headers["authorization"].startswith("Basic ")
    assert b"To=%2B15550000001" in seen[0].content and b"Body=hello" in seen[0].content


def test_network_failure_becomes_delivery_error(cfg: Config):
    def handler(req):
        raise httpx.ConnectError("no route")

    t = SendGridTransport(cfg.alerts, SECRET, http_transport=httpx.MockTransport(handler))
    with pytest.raises(Exception) as ei:
        t.send(Message("email", "s", "b", ["x@e.com"]))
    assert "ConnectError" in str(ei.value)


# ---- config --------------------------------------------------------------------------------------------
@pytest.mark.parametrize("body,err", [
    ('[alerts]\nsmtp_password = "x"\n', "environment variables"),
    ('[alerts]\ntwilio_auth_token = "x"\n', "environment variables"),
    ('[alerts.routes]\ncritical = ["pager"]\n', "channels"),
    ('[alerts.routes]\nurgent = ["sms"]\n', "unknown severity"),
    ('[alerts]\nemail_transport = "mailgun"\n', "email_transport"),
    ('[alerts]\nsmtp_security = "none"\n', "plain-text"),
    ('[alerts]\nsendgrid_url = "http://x"\n', "https"),
    ('[alerts]\ndigest_time = "8am"\n', "digest_time"),
])
def test_config_validation(tmp_path: Path, body: str, err: str):
    p = tmp_path / "s.toml"
    p.write_text(body)
    with pytest.raises(ValueError, match=err):
        load_config(p)


def test_config_routes_load(tmp_path: Path):
    p = tmp_path / "s.toml"
    p.write_text('[alerts]\nemail_transport = "smtp"\nsmtp_host = "mail.example.com"\n'
                 '[alerts.routes]\ncritical = ["sms", "email"]\nmedium = []\n')
    c = load_config(p)
    assert c.alerts.routes["critical"] == ["sms", "email"] and c.alerts.routes["medium"] == []


# ---- running the check ---------------------------------------------------------------------------------
def test_maybe_check_interval_and_disabled(cfg: Config, db: Database):
    calls = []

    class E(AlertEngine):
        def check(self):
            calls.append(1)

    assert maybe_check(cfg, db, engine_factory=E) is None and calls == [1]
    maybe_check(cfg, db, engine_factory=E)
    assert calls == [1]  # within check_interval
    maybe_check(cfg, db, force=True, engine_factory=E)
    assert calls == [1, 1]
    cfg.alerts.enabled = False
    maybe_check(cfg, db, force=True, engine_factory=E)
    assert calls == [1, 1] and check_in_background(cfg, db) is None


def test_canary_event_alerts_immediately(cfg: Config, db: Database, tmp_path: Path):
    from sentinel.canary import CanaryWatcher, deploy

    from sentinel.alerts import engine as E

    deploy(cfg, db, tmp_path / "share")
    AlertEngine(cfg, db).check()  # watermarks
    for _ in range(200):  # a background check left over from an earlier test must finish first
        if not E._running.locked():
            break
        time.sleep(0.05)
    c = db.active_canaries()[0]
    CanaryWatcher(cfg, db, attribute_processes=False).record(c, c["path"], "opened")
    for _ in range(100):
        if db.query_one("SELECT COUNT(*) n FROM alerts WHERE source='canary'")["n"]:
            break
        time.sleep(0.05)
    row = db.query_one("SELECT * FROM alerts WHERE source='canary'")
    assert row and row["severity"] == "critical"
    sql = "SELECT status FROM alert_deliveries WHERE alert_id=? AND channel='sms'"
    for _ in range(200):  # queued by the check, then sent by the outbox worker
        d = db.query_one(sql, (row["id"],))
        if d and d["status"] not in ("queued", "sending", "in_flight"):
            break
        time.sleep(0.05)
    assert db.query_one(sql, (row["id"],))["status"] == "dry-run"


def write_cfg(cfg: Config, tmp_path: Path) -> str:
    p = tmp_path / "s.toml"
    p.write_text(f'data_dir = "{Path(cfg.data_dir).as_posix()}"\n[scanner]\nworkers = 0\nodd_locations = []\n')
    return str(p)


def test_cli_alerts(cfg: Config, tmp_path: Path, capsys):
    c = write_cfg(cfg, tmp_path)
    assert cli.main(["--config", c, "alerts", "test"]) == 0
    out = capsys.readouterr().out
    assert "email: transport dry-run (nothing leaves this machine)" in out and "deliver email" in out
    assert (cfg.data_dir / "alerts" / "outbox.jsonl").is_file()
    keystore.record_blocked(Database(cfg.db_path), "no key", "scan")
    assert cli.main(["--config", c, "alerts", "check"]) == 0
    assert "raised  HIGH     Quarantine is blocked" in capsys.readouterr().out
    assert cli.main(["--config", c, "alerts", "list"]) == 0
    assert "Quarantine is blocked" in capsys.readouterr().out
    assert cli.main(["--config", c, "alerts", "digest"]) == 0


def test_dashboard_alerts_page(cfg: Config, db: Database):
    from fastapi.testclient import TestClient

    from sentinel.dashboard.app import create_app
    from tests.test_dashboard import login

    eng, _ = engine(cfg, db)
    eng.raise_alert(AlertInput("test", "x", "<script>alert(1)</script> title", ["Path: /a<b>"], "critical"))
    client = login(TestClient(create_app(cfg, db), base_url="http://127.0.0.1"), cfg, db)
    page = client.get("/alerts").text
    assert "title" in page and "<script>alert(1)</script>" not in page and "dry-run" in page
    assert client.get("/alerts?severity=critical").status_code == 200
    assert ">1</a></div><div class=\"l\">Critical/high alerts" in client.get("/").text


def test_email_attachments(cfg: Config):
    """Phase 2B-2: the monthly PDF goes out as an attachment over SMTP and SendGrid."""
    import base64

    from sentinel.alerts.transports import ATTACHMENT_MAX, Attachment

    pdf = b"%PDF-1.7 fake"
    a = cfg.alerts
    a.smtp_host, a.email_from = "smtp.example.com", "sentinel@example.com"
    sent = []

    class Keep(FakeSMTP):
        def send_message(self, em):
            sent.append(em)

    msg = Message("email", "report", "see attached", ["x@example.com"],
                  attachments=[Attachment("security-2026-10.pdf", "application/pdf", pdf)])
    SmtpTransport(a, None, None, smtp_factory=Keep).send(msg)
    parts = list(sent[0].iter_attachments())
    assert parts[0].get_filename() == "security-2026-10.pdf" and parts[0].get_content() == pdf
    seen = []
    t = SendGridTransport(a, SECRET, http_transport=httpx.MockTransport(
        lambda r: seen.append(json.loads(r.content)) or httpx.Response(202)))
    t.send(msg)
    att = seen[0]["attachments"][0]
    assert base64.b64decode(att["content"]) == pdf and att["type"] == "application/pdf"
    big = Message("email", "s", "b", ["x@example.com"],
                  attachments=[Attachment("x.pdf", "application/pdf", b"0" * (ATTACHMENT_MAX + 1))])
    with pytest.raises(DeliveryError):
        t.send(big)
    rec = msg.record()["attachments"][0]
    assert rec["bytes"] == len(pdf) and "data" not in rec
