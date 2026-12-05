"""Phase 2B-2 item 5: secret redaction everywhere, and an end-to-end simulation on mock transports.

The simulation: a client machine with decoy files, a scheduled scan and a running watcher.
1. a process opens a decoy file          -> critical alert, SMS + email at once
2. the nightly scan's target disappears  -> scheduled run fails -> high alert by email
3. the canary watcher stops              -> "Canary watcher is DOWN" -> high alert by email
4. the watcher comes back                -> "back up" info alert (digest)
5. month end                             -> report says Needs attention, for those reasons
Nothing leaves the process: every transport is a MockTransport.
"""
from __future__ import annotations

import base64
import json
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from sentinel import schedule as S
from sentinel import security_report as R
from sentinel.alerts.engine import AlertEngine
from sentinel.alerts.transports import Message, MockTransport
from sentinel.canary import CanaryWatcher, deploy, health
from sentinel.canary.attribution import ProcInfo
from sentinel.config import Config
from sentinel.db import Database
from sentinel.status import collect_status

SMTP_PW = "smtp-PW-e2e-7f3a9c1d"
SG_KEY = "SG.e2eKeyAAAAAAAAAAAAA.e2eSecretBBBBBBBBBBBBBBBB"
TW_TOKEN = "twilio-TOKEN-e2e-55aa77bb"
SMTP_USER = "mailer@example.invalid"
FORMS = None


def secret_forms() -> list[str]:
    out = []
    for s in (SMTP_PW, SG_KEY, TW_TOKEN):
        out += [s, quote(s, safe="")]
    out.append(base64.b64encode(f"{SMTP_USER}:{SMTP_PW}".encode()).decode())
    return out


@pytest.fixture
def secrets_env(monkeypatch):
    monkeypatch.setenv("GLEYDE_SMTP_USER", SMTP_USER)
    monkeypatch.setenv("GLEYDE_SMTP_PASSWORD", SMTP_PW)
    monkeypatch.setenv("GLEYDE_SENDGRID_API_KEY", SG_KEY)
    monkeypatch.setenv("GLEYDE_TWILIO_ACCOUNT_SID", "ACe2e000000000000")
    monkeypatch.setenv("GLEYDE_TWILIO_AUTH_TOKEN", TW_TOKEN)


class Clock:
    def __init__(self) -> None:
        self.t = time.time()

    def __call__(self) -> float:
        return self.t


def assert_clean(text: str, where: str) -> None:
    for s in secret_forms():
        assert s not in text, f"secret ({s[:6]}...) found in {where}"


def dump_everything(cfg: Config) -> dict[str, str]:
    """Every byte Sentinel wrote: the SQLite database (all rows) and every file in data_dir."""
    out = {}
    con = sqlite3.connect(cfg.db_path)
    out["database"] = "\n".join(con.iterdump())
    con.close()
    for p in cfg.data_dir.rglob("*"):
        if p.is_file() and p.suffix not in (".db", ".db-wal", ".db-shm", ".enc"):
            data = p.read_bytes()
            text = data.decode("utf-8", "replace")
            if data.startswith(b"%PDF"):
                import pypdfium2 as pdfium

                doc = pdfium.PdfDocument(data)
                text += "\n".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))
            out[str(p.relative_to(cfg.data_dir))] = text
    for p in cfg.data_dir.glob("*.db-wal"):
        out[p.name] = p.read_bytes().decode("latin-1")
    return out


def test_e2e_simulation_and_redaction(cfg: Config, db: Database, tmp_path: Path, secrets_env, capsys):
    cfg.client.name, cfg.client.plan = "Acme Dental", "Business"
    cfg.client.email_to, cfg.client.sms_to = ["it@acme.example"], ["+15551230000"]
    cfg.scanner.workers = 0
    cfg.reports.email_monthly = True
    clock = Clock()
    email_fail = MockTransport()
    tr = {"email": email_fail, "sms": MockTransport()}
    logs: list[str] = []
    eng = AlertEngine(cfg, db, transports=tr, clock=clock, log=logs.append)

    share = tmp_path / "share"
    deploy(cfg, db, share)
    nightly_target = tmp_path / "patients"
    nightly_target.mkdir()
    sch = S.Scheduler(cfg, db, log=logs.append)
    nightly = sch.add("nightly", str(nightly_target), S.make_spec(daily="02:30"))
    health.beat(db, 3, "poll", "start", now=clock.t)
    eng.check()  # watermarks: start from a quiet machine
    assert not tr["sms"].sent

    # 1. a process with secrets on its command line opens a decoy file
    w = CanaryWatcher(cfg, db, attribute_processes=False)
    c = db.active_canaries()[0]
    who = ProcInfo(pid=4242, name="curl", exe="/usr/bin/curl", username="eve", method="test",
                   cmdline=f"curl -u {SMTP_USER}:{SMTP_PW} https://api.example/?token={TW_TOKEN} -H 'Authorization: "
                           f"Bearer {SG_KEY}'")
    w.record(c, c["path"], "opened", who=who)
    from sentinel.alerts import engine as E

    for _ in range(200):  # the watcher alerts from a background thread; let it finish
        if db.query_one("SELECT COUNT(*) n FROM alerts WHERE source='canary'")["n"] and not E._running.locked():
            break
        time.sleep(0.05)
    res = eng.check()
    canary = db.query_one("SELECT * FROM alerts WHERE source='canary'")
    assert canary["severity"] == "critical"
    for _ in range(200):  # queued by the background check, sent by the outbox worker
        rows = db.query("SELECT * FROM alert_deliveries WHERE alert_id=?", (canary["id"],))
        if len(rows) == 2 and all(d["status"] not in ("queued", "sending", "in_flight") for d in rows):
            break
        time.sleep(0.05)
    chans = {d["channel"]: d["status"] for d in db.query("SELECT * FROM alert_deliveries WHERE alert_id=?",
                                                          (canary["id"],))}
    assert chans == {"sms": "dry-run", "email": "dry-run"}  # background engine: real config, forced dry-run

    # 2. the nightly scan fails (target gone); the email transport also fails, with the secret in its error
    nightly_target.rmdir()
    sch.run(nightly)
    email_fail.fail = f"SMTP auth failed for {SMTP_USER} password={SMTP_PW}"
    clock.t += 60
    res = eng.check()
    failed = next(a for a in res.raised if a["source"] == "scan_failed")
    assert failed["severity"] == "high" and "nightly" in failed["title"]
    d = db.query_one("SELECT * FROM alert_deliveries WHERE alert_id=?", (failed["id"],))
    assert d["status"] == "failed" and "[REDACTED]" in d["error"]
    assert db.query_one("SELECT digest_pending FROM alerts WHERE id=?", (failed["id"],))["digest_pending"] == 1
    email_fail.fail = None

    # 3. the canary watcher stops
    db.execute("UPDATE heartbeats SET pid=? WHERE name='canary-watcher'", (__import__("os").getpid(),))
    health.mark_stopped(db)
    clock.t += 60
    res = eng.check()
    down = next(a for a in res.raised if a["source"] == "watcher_down")
    assert down["title"] == "Canary watcher is DOWN" and down["severity"] == "high"
    assert any(m.subject.startswith("[Gleyde Sentinel · Acme Dental] HIGH: Canary watcher is DOWN")
               for m in tr["email"].sent)
    assert all(m.to == ["it@acme.example"] for m in tr["email"].sent)

    # 4. it comes back
    health.beat(db, 3, "poll", "restart")
    clock.t += 60
    res = eng.check()
    assert any(a["source"] == "recovered" for a in res.raised)

    # status --json sees all of it
    st = collect_status(cfg, db)
    assert st["client"]["name"] == "Acme Dental" and st["open_alerts"]["count"] >= 3
    assert st["last_scheduled_run"]["status"] == "failed"

    # 5. the month's report
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    data, paths = R.generate(cfg, db, month)
    assert data.status == R.NEEDS_ATTENTION
    assert any("decoy" in p for p in data.problems) and any("scheduled scan" in p for p in data.problems)
    assert data.metrics["canary"] == 1 and data.metrics["runs_bad"] == 1
    sent_before = len(tr["email"].sent)
    nxt = datetime.fromisoformat(R.bounds(month)[1]).timestamp() + 60
    state = R.maybe_monthly(cfg, db, now=nxt, transports=tr, month=month, force=True)
    assert state["status"] == "dry-run" and len(tr["email"].sent) == sent_before + 1
    assert tr["email"].sent[-1].attachments[0].data.startswith(b"%PDF")

    # the dashboard pages, with everything in the database
    from sentinel.dashboard.app import create_app
    from tests.test_dashboard import login

    web = login(TestClient(create_app(cfg, db, test_transports=lambda: tr), base_url="http://127.0.0.1"), cfg, db)
    pages = {p: web.get(p).text for p in ("/", "/alerts", "/canary", "/schedules", "/reports", "/scans")}
    pages["/export/security"] = web.get(f"/export/security/{month}.html").text
    pages["/export/monthly"] = web.get(f"/export/monthly/{month}.html").text
    pages["/export/canary"] = web.get("/export/canary.html").text

    # ---- redaction sweep: nothing anywhere holds a credential ----
    for name, text in dump_everything(cfg).items():
        assert_clean(text, name)
    for name, text in pages.items():
        assert_clean(text, f"dashboard {name}")
    for m in tr["email"].sent + tr["sms"].sent:
        assert_clean(m.subject + m.body, "a sent message")
        for a in m.attachments:
            assert_clean(a.data.decode("latin-1"), "an attachment")
    assert_clean(json.dumps(st), "status --json")
    assert_clean("\n".join(logs), "the scheduler/engine log")
    assert_clean(capsys.readouterr().err, "stderr")
    # and the canary event still says who did it, without the secrets
    ev = db.query_one("SELECT * FROM canary_events")
    assert ev["process"] == "curl" and "[REDACTED]" in ev["cmdline"]


def test_redaction_of_transport_errors_reaching_logs(cfg: Config, db: Database, secrets_env):
    """A transport that blows up with a credential in the exception text."""

    class Boom:
        name, real = "boom", True

        def send(self, msg: Message) -> None:
            raise RuntimeError(f"connect https://user:{SMTP_PW}@smtp.example.invalid failed; key {SG_KEY}")

    logs: list[str] = []
    eng = AlertEngine(cfg, db, transports={"email": Boom(), "sms": Boom()}, log=logs.append)
    from sentinel.alerts.engine import AlertInput

    eng.raise_alert(AlertInput("canary", "k", f"Canary touched; leaked {TW_TOKEN}"))
    assert logs
    for line in logs:
        assert_clean(line, "log")
    for name, text in dump_everything(cfg).items():
        assert_clean(text, name)
