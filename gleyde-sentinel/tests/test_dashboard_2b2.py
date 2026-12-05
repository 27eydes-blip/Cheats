"""Phase 2B-2 item 4: Alerts, Schedules and Reports pages; the test-alert button."""
from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sentinel import security_report as R
from sentinel.alerts.engine import AlertEngine, AlertInput
from sentinel.alerts.transports import MockTransport
from sentinel.config import Config
from sentinel.dashboard import app as A
from sentinel.dashboard.app import create_app
from sentinel.db import Database
from tests.test_dashboard import csrf_from, login

EVIL = '<script>alert("x")</script><img src=x onerror=alert(1)>'


@pytest.fixture
def mock() -> dict[str, MockTransport]:
    return {"email": MockTransport(), "sms": MockTransport()}


@pytest.fixture
def anon(cfg: Config, db: Database, mock) -> TestClient:
    return TestClient(create_app(cfg, db, test_transports=lambda: mock), base_url="http://127.0.0.1")


@pytest.fixture
def web(anon: TestClient, cfg: Config, db: Database) -> TestClient:
    return login(anon, cfg, db)


@pytest.mark.parametrize("path", ["/alerts", "/schedules", "/reports", "/reports/file/security-2026-10.pdf",
                                  "/export/security/2026-10.pdf"])
def test_pages_need_login(anon: TestClient, path: str):
    r = anon.get(path, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("/login")


def test_test_alert_needs_login_and_csrf(anon: TestClient, web: TestClient, mock, cfg: Config, db: Database):
    fresh = TestClient(create_app(cfg, db, test_transports=lambda: mock), base_url="http://127.0.0.1")
    assert fresh.post("/alerts/test", follow_redirects=False).status_code in (401, 403)
    assert web.post("/alerts/test", follow_redirects=False).status_code == 403  # no token
    assert web.post("/alerts/test", data={"csrf_token": "nope"}, follow_redirects=False).status_code == 403
    tok = csrf_from(web.get("/alerts").text)
    r = web.post("/alerts/test", data={"csrf_token": tok}, headers={"origin": "http://evil.example"},
                 follow_redirects=False)
    assert r.status_code == 403
    assert not mock["email"].sent


def test_test_alert_is_rate_limited(web: TestClient, mock, db: Database, monkeypatch):
    tok = csrf_from(web.get("/alerts").text)
    r = web.post("/alerts/test", data={"csrf_token": tok}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/alerts?test=sent"
    assert len(mock["email"].sent) == 1 and len(mock["sms"].sent) == 1
    assert "Test alert" in mock["email"].sent[0].subject
    r = web.post("/alerts/test", data={"csrf_token": tok}, follow_redirects=False)
    assert r.headers["location"] == "/alerts?test=limited" and len(mock["email"].sent) == 1  # 60 s gap
    assert "at most 5 per hour" in web.get("/alerts?test=limited").text
    # past the gap, still capped per hour
    real = A.time.time
    for i in range(1, 8):
        monkeypatch.setattr(A.time, "time", lambda i=i: real() + i * 61)
        web.post("/alerts/test", data={"csrf_token": tok}, follow_redirects=False)
    assert len(mock["email"].sent) == A.TEST_PER_HOUR
    rows = db.query("SELECT status FROM alert_deliveries WHERE kind='test'")
    assert {r["status"] for r in rows} == {"dry-run"}
    assert "<script>" not in web.get("/alerts?test=<script>").text


def test_test_alert_failure_shown(cfg: Config, db: Database):
    bad = {"email": MockTransport(fail="SMTP refused")}
    c = login(TestClient(create_app(cfg, db, test_transports=lambda: bad), base_url="http://127.0.0.1"), cfg, db)
    tok = csrf_from(c.get("/alerts").text)
    r = c.post("/alerts/test", data={"csrf_token": tok}, follow_redirects=False)
    assert r.headers["location"] == "/alerts?test=failed"
    page = c.get("/alerts?test=failed").text
    assert "could not be delivered" in page and "SMTP refused" in page


def test_alerts_page_history_delivery_suppressed(web: TestClient, cfg: Config, db: Database):
    cfg.alerts.rate_limit_per_hour = {"sms": 1, "email": 1}
    eng = AlertEngine(cfg, db, transports={"email": MockTransport(), "sms": MockTransport()})
    for i in range(3):
        eng.raise_alert(AlertInput("quarantine", f"k{i}", f"Quarantined {EVIL} {i}", [f"path: /tmp/{EVIL}"]))
    eng.send_suppressed_summaries()
    page = web.get("/alerts").text
    assert "<script>alert" not in page and "<img src=x" not in page and "&lt;script&gt;" in page
    assert "Suppressed (rate limit), 24 h" in page and "rate_limited" in page
    assert "email 2" in page  # suppressed count by channel
    assert "More alerts suppressed" in page  # the summary messages table
    assert "Send test alert" in page and 'action="/alerts/test"' in page


def test_schedules_page(web: TestClient, cfg: Config, db: Database):
    from sentinel import schedule as S

    sch = S.Scheduler(cfg, db)
    sch.add("nightly", f"/srv/{EVIL}", S.make_spec(daily="02:30"))
    page = web.get("/schedules").text
    assert "<script>alert" not in page and "Monthly report" in page and "Next run" in page
    assert "Last run" in page and "never" in page


def test_reports_page_lists_and_downloads(web: TestClient, cfg: Config, db: Database):
    R.generate(cfg, db, "2026-10")
    R.generate(cfg, db, "2026-10", sample=True, formats=("pdf",))
    page = web.get("/reports").text
    assert "security-2026-10.pdf" in page and "sample-security-2026-10.pdf" in page and "sample data" in page
    r = web.get("/reports/file/security-2026-10.pdf")
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    assert r.headers["content-disposition"].startswith("attachment")
    h = web.get("/reports/file/security-2026-10.html")
    assert h.headers["content-security-policy"] == A.REPORT_CSP and "attachment" in h.headers["content-disposition"]
    assert web.get("/export/security/2026-10.pdf").content.startswith(b"%PDF")
    assert "No threats detected" in web.get("/export/security/2026-10.html").text
    assert web.get("/export/security/2026-13.pdf").status_code == 404


@pytest.mark.parametrize("name", ["..%2Fsentinel.db", "../sentinel.db", "%2e%2e%2fsentinel.db", "sentinel.db",
                                  "x.exe", ".hidden.pdf", "a/b.pdf", "A.PDF", "x" * 200 + ".pdf"])
def test_report_download_refuses_traversal(web: TestClient, cfg: Config, name: str):
    r = web.get(f"/reports/file/{name}")
    assert r.status_code == 404
    assert b"SQLite" not in r.content


def test_report_download_refuses_symlink(web: TestClient, cfg: Config, tmp_path: Path):
    if os.name != "posix":
        pytest.skip("symlinks")
    secret = tmp_path / "secret.txt"
    secret.write_text("TOP-SECRET")
    cfg.reports_dir.mkdir(parents=True, exist_ok=True)
    (cfg.reports_dir / "security-2026-01.pdf").symlink_to(secret)
    r = web.get("/reports/file/security-2026-01.pdf")
    assert r.status_code == 404 and b"TOP-SECRET" not in r.content


def test_client_name_in_header(cfg: Config, db: Database, mock):
    cfg.client.name, cfg.client.plan = f"Acme {EVIL}", "Pro"
    c = login(TestClient(create_app(cfg, db, test_transports=lambda: mock), base_url="http://127.0.0.1"), cfg, db)
    page = c.get("/alerts").text
    assert "Acme &lt;script&gt;" in page and "<script>alert" not in page and "Pro" in page
