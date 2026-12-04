"""Phase 2B item 3: monthly reports (local files only)."""
from __future__ import annotations

import os
import stat
import time
from datetime import datetime, timezone
from pathlib import Path

import pytest

from sentinel import cli
from sentinel import monthly as M
from sentinel.alerts.engine import AlertEngine, AlertInput
from sentinel.alerts.transports import MockTransport
from sentinel.config import Config
from sentinel.core import run_scan
from sentinel.db import Database
from sentinel.scanner.checks import EICAR


def test_bounds_and_months():
    assert M.bounds("2026-12") == ("2026-12-01T00:00:00+00:00", "2027-01-01T00:00:00+00:00")
    assert M.previous_month("2026-01") == "2025-12" and M.previous_month("2026-03") == "2026-02"
    for bad in ("2026-13", "26-01", "2026-1", "x"):
        with pytest.raises(M.ReportError):
            M.bounds(bad)


def this_month() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m")


@pytest.fixture
def activity(cfg: Config, db: Database, tmp_path: Path) -> Path:
    cfg.scanner.workers = 0
    target = tmp_path / "t"
    target.mkdir()
    marker = b"PRIVATE-" + b"MONTHLY-CONTENT-9921"
    (target / "eicar.com").write_bytes(EICAR + b"\n" + marker)
    (target / "plain.txt").write_text("nothing")
    run_scan(cfg, db, target)
    db.execute("INSERT INTO canary_events(path, event_type, occurred_at, process, pid, cmdline, username)"
               " VALUES ('/share/passwords.xlsx', 'opened', ?, 'cat', 7, 'cat --password=hunter2', 'eve')",
               (datetime.now(timezone.utc).isoformat(timespec="seconds"),))
    db.execute("INSERT INTO schedule_runs(schedule_id, name, target, profile, trigger, started_at, finished_at, status,"
               " message, seconds) VALUES (1, 'nightly', '/x', 'quick', 'scheduled', ?, ?, 'failed', 'target missing', 1)",
               (datetime.now(timezone.utc).isoformat(timespec="seconds"),) * 2)
    eng = AlertEngine(cfg, db, transports={"email": MockTransport(), "sms": MockTransport()})
    eng.raise_alert(AlertInput("canary", "x", "Canary opened", [], None))
    return target


def test_report_content(cfg: Config, db: Database, activity: Path):
    rep = M.build_monthly_report(cfg, db, this_month())
    s = dict(rep.summary)
    assert s["Scans"].startswith("1 (+1") and s["Files quarantined"].startswith("1 ")
    assert s["Canary events (not ignored)"].startswith("1 ") and s["Scheduled runs failed or missed"].startswith("1 ")
    titles = [x.title for x in rep.sections]
    for t in ("Health at report time", "Scheduled scans", "Scheduled scan problems", "Quarantine actions",
              "Canary events", "Alerts", "Alert delivery"):
        assert t in titles
    q = next(x for x in rep.sections if x.title == "Quarantine actions")
    assert q.rows and q.rows[0][1].endswith("eicar.com") and len(q.rows[0][2]) == 64
    alerts = next(x for x in rep.sections if x.title == "Alerts")
    assert alerts.rows == [["CRITICAL", "canary", 1, 1]]


def test_report_has_no_contents_or_command_lines(cfg: Config, db: Database, activity: Path):
    paths = M.write_monthly(cfg, db, this_month())
    assert [p.suffix for p in paths] == [".html", ".pdf"]
    html = paths[0].read_text()
    assert "eicar.com" in html
    assert "MONTHLY-CONTENT-9921" not in html and "hunter2" not in html and "EICAR-STANDARD" not in html
    assert paths[1].read_bytes().startswith(b"%PDF")
    if os.name == "posix":
        assert stat.S_IMODE(paths[0].stat().st_mode) == 0o600


def test_empty_month(cfg: Config, db: Database):
    rep = M.build_monthly_report(cfg, db, "2001-01")
    assert dict(rep.summary)["Scans"] == "0 (same as previous month)"
    assert next(x for x in rep.sections if x.title == "Canary events").note.startswith("No canary")


def test_scheduler_hook_writes_last_month_once(cfg: Config, db: Database, activity: Path):
    now = time.time()
    next_month_ts = datetime(*(int(x) for x in M.bounds(this_month())[1][:10].split("-")),
                             tzinfo=timezone.utc).timestamp() + 3600
    assert M.maybe_generate(cfg, db, now=now) is None  # last month had no activity: nothing written
    paths = M.maybe_generate(cfg, db, now=next_month_ts)
    assert paths and all(p.is_file() for p in paths) and this_month() in paths[0].name
    alert = db.query_one("SELECT * FROM alerts WHERE source='report'")
    assert alert["severity"] == "info" and str(paths[0]) in alert["detail"]
    assert M.maybe_generate(cfg, db, now=next_month_ts + 600) is None  # once per month
    cfg.reports.monthly = False
    db.set_setting("monthly_report_done", "")
    assert M.maybe_generate(cfg, db, now=next_month_ts) is None


def test_cli_and_dashboard(cfg: Config, db: Database, activity: Path, tmp_path: Path, capsys):
    from fastapi.testclient import TestClient

    from sentinel.dashboard.app import create_app
    from tests.test_dashboard import login

    c = tmp_path / "s.toml"
    c.write_text(f'data_dir = "{cfg.data_dir}"\n')
    out_dir = tmp_path / "out"
    assert cli.main(["--config", str(c), "report", "monthly", "--current", "--format", "html", "--out",
                     str(out_dir)]) == 0
    assert (out_dir / f"monthly-{this_month()}.html").is_file()
    assert cli.main(["--config", str(c), "report", "monthly", "--month", "2026-13"]) == 1
    client = login(TestClient(create_app(cfg, db), base_url="http://127.0.0.1"), cfg, db)
    page = client.get("/reports").text
    assert this_month() in page
    r = client.get(f"/export/monthly/{this_month()}.html")
    assert r.status_code == 200 and "Monthly Security Report" in r.text
    assert client.get(f"/export/monthly/{this_month()}.pdf").content.startswith(b"%PDF")
    assert client.get("/export/monthly/2026-99.html").status_code == 404
