"""Phase 2B-2 item 3: client profile and `sentinel status --json`."""
from __future__ import annotations

import json
import time
from pathlib import Path

import pytest

from sentinel import cli
from sentinel import security_report as R
from sentinel.alerts.engine import AlertEngine, AlertInput
from sentinel.alerts.transports import Misconfigured, MockTransport, build_transports
from sentinel.canary import health
from sentinel.config import Config, alert_recipients, alert_routes, load_config
from sentinel.db import Database
from sentinel.status import collect_status

SECRET = "sk_live_" + "Z" * 30


def write(tmp_path: Path, body: str) -> Path:
    p = tmp_path / "s.toml"
    p.write_text(f'data_dir = "{Path(tmp_path / "state").as_posix()}"\n' + body)
    return p


def test_client_profile_loads(tmp_path: Path):
    cfg = load_config(write(tmp_path, '''
[client]
name = "Acme Dental"
machines = ["front-desk", "x-ray-pc"]
contacts = ["Jane Doe <jane@acme.example>", "+15551230000"]
plan = "Business"
email_to = ["it@acme.example"]
sms_to = ["+15551230000"]
[client.routes]
high = ["sms", "email"]
'''))
    c = cfg.client
    assert c.name == "Acme Dental" and c.machines == ["front-desk", "x-ray-pc"] and c.plan == "Business"
    assert alert_routes(cfg)["high"] == ["sms", "email"] and alert_routes(cfg)["critical"] == ["sms", "email"]
    assert alert_recipients(cfg, "email") == ["it@acme.example"] and alert_recipients(cfg, "sms") == ["+15551230000"]


@pytest.mark.parametrize("body", [
    '[client]\nemail_to = ["not-an-address"]\n',
    '[client]\nsms_to = ["call me"]\n',
    '[client.routes]\nhigh = ["pager"]\n',
    '[client.routes]\nsevere = ["sms"]\n',
    '[client]\nname = "line1\\nline2"\n',
    '[client]\npassword = "x"\n',
    '[client]\napi_key = "x"\n',
])
def test_client_profile_rejects(tmp_path: Path, body: str):
    with pytest.raises(ValueError):
        load_config(write(tmp_path, body))


def test_alerts_carry_client_name_and_routing(cfg: Config, db: Database):
    cfg.client.name = "Acme Dental"
    cfg.client.email_to = ["it@acme.example"]
    cfg.client.routes = {"medium": ["email"]}
    tr = {"email": MockTransport(), "sms": MockTransport()}
    eng = AlertEngine(cfg, db, transports=tr)
    eng.raise_alert(AlertInput("scan_partial", "k", "Scan partial", severity="medium"))
    msg = tr["email"].sent[0]
    assert msg.subject.startswith("[Gleyde Sentinel · Acme Dental] MEDIUM") and "Client:   Acme Dental" in msg.body
    assert msg.to == ["it@acme.example"]
    eng.raise_alert(AlertInput("canary", "c", "Canary"))
    assert tr["sms"].sent[0].body.startswith("Gleyde Sentinel · Acme Dental CRITICAL")
    eng.send_digest(force=True)  # nothing pending: nothing sent
    db.execute("UPDATE alerts SET digest_pending=1")
    eng.send_digest(force=True)
    assert tr["email"].sent[-1].subject.startswith("[Gleyde Sentinel · Acme Dental] daily digest")


def test_client_recipients_satisfy_transport_config(cfg: Config, monkeypatch):
    monkeypatch.delenv("GLEYDE_ALERTS_DRY_RUN")
    cfg.alerts.email_transport = "smtp"
    cfg.alerts.smtp_host, cfg.alerts.email_from = "smtp.example.com", "s@example.com"
    assert isinstance(build_transports(cfg)["email"], Misconfigured)
    cfg.client.email_to = ["it@acme.example"]
    assert not isinstance(build_transports(cfg)["email"], Misconfigured)


def test_report_shows_client(cfg: Config, db: Database):
    cfg.client.name, cfg.client.plan, cfg.client.machines = "Acme Dental", "Pro", ["front-desk"]
    cfg.client.email_to = ["it@acme.example"]
    data, paths = R.generate(cfg, db, "2026-10", formats=("html",))
    html = paths[0].read_text()
    assert data.client == "Acme Dental" and "Acme Dental" in html and "Pro plan" in html and "front-desk" in html
    assert paths[0].name == "security-2026-10-acme-dental.html"
    assert R.recipients(cfg) == ["it@acme.example"]
    cfg.reports.email_to = ["boss@acme.example"]
    assert R.recipients(cfg) == ["boss@acme.example"]


# ---- status --json ------------------------------------------------------------------------
def test_status_json_fresh(cfg: Config, db: Database):
    st = collect_status(cfg, db)
    assert st["schema"] == 1 and st["last_scan"] is None and st["open_alerts"]["count"] == 0
    assert set(st["watchers"]) == {"canary", "file_watcher", "scheduler"}
    assert st["watchers"]["canary"]["state"] == "not_deployed"
    assert st["ruleset"]["starter_rules"] is True and st["key"]["blocked"] is False
    json.dumps(st)


def test_status_json_with_activity(cfg: Config, db: Database, tmp_path: Path, monkeypatch):
    from sentinel.core import run_scan
    from sentinel.scanner.checks import EICAR

    monkeypatch.setenv("GLEYDE_SMTP_PASSWORD", SECRET)
    cfg.client.name = "Acme Dental"
    cfg.scanner.workers = 0
    t = tmp_path / "t"
    t.mkdir()
    (t / "eicar.com").write_bytes(EICAR + b"\nCONTENT-SHOULD-NOT-APPEAR")
    run_scan(cfg, db, t)
    eng = AlertEngine(cfg, db, transports={"email": MockTransport(fail=f"auth failed {SECRET}"),
                                           "sms": MockTransport()})
    eng.raise_alert(AlertInput("quarantine", "x", f"File quarantined, smtp said {SECRET}"))
    health.beat(db, 1, "poll", "s", name=health.FILE_WATCHER, now=time.time() - 3600)  # stale
    cfg.realtime.paths = [str(t)]
    st = collect_status(cfg, db)
    assert st["client"]["name"] == "Acme Dental"
    assert st["last_scan"]["files_scanned"] == 1 and st["last_scan"]["files_quarantined"] == 1
    assert st["open_alerts"]["count"] == 1 and st["open_alerts"]["by_severity"] == {"high": 1}
    assert st["watchers"]["file_watcher"]["state"] == "down" and not st["ok"]
    text = json.dumps(st)
    assert SECRET not in text and "CONTENT-SHOULD-NOT-APPEAR" not in text


def test_status_cli(cfg: Config, tmp_path: Path, capsys):
    c = tmp_path / "c.toml"
    c.write_text(f'data_dir = "{Path(cfg.data_dir).as_posix()}"\n[client]\nname = "Acme"\nplan = "Essentials"\n')
    assert cli.main(["--config", str(c), "status", "--json"]) == 0
    st = json.loads(capsys.readouterr().out)
    assert st["client"] == {"name": "Acme", "plan": "Essentials", "machines": []}
    assert cli.main(["--config", str(c), "status"]) == 0
    assert "Client: Acme (Essentials plan)" in capsys.readouterr().out
    c.write_text(f'data_dir = "{Path(cfg.data_dir).as_posix()}"\n[realtime]\npaths = ["{Path(tmp_path).as_posix()}"]\n')
    assert cli.main(["--config", str(c), "status", "--json"]) == 4  # file watcher configured, never ran
