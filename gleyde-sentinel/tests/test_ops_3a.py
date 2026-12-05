"""Phase 3A item 2: honest counts, alert acknowledgment, the alert outbox (a hung mail
server never delays a check), and clean-stop markers in the uptime history.
Nothing is ever sent: transports are mocks, and conftest forces dry-run."""
from __future__ import annotations

import json
import threading
import time
from pathlib import Path

import pytest

from sentinel import cli
from sentinel.alerts import outbox
from sentinel.alerts.engine import AlertEngine, AlertInput, ack_alerts, open_alerts
from sentinel.alerts.transports import Message, MockTransport
from sentinel.canary import health
from sentinel.config import Config
from sentinel.db import Database


class HangingTransport:
    """A mail server that accepts the connection and never answers."""
    name = "hang"
    real = True

    def __init__(self) -> None:
        self.release = threading.Event()
        self.calls = 0
        self.threads: list[int] = []

    def send(self, msg: Message) -> None:
        self.calls += 1
        self.threads.append(threading.get_ident())
        self.release.wait(30)


@pytest.fixture
def hang():
    t = HangingTransport()
    yield t
    t.release.set()


def crit(key: str = "k") -> AlertInput:
    return AlertInput("test", key, f"Canary touched {key}", ["Path: /x"], "critical")


# ---- outbox ------------------------------------------------------------------------------------
def test_hung_mail_server_does_not_block_checks_or_heartbeats(cfg: Config, db: Database, hang, monkeypatch):
    tr = {"email": hang, "sms": MockTransport()}
    w = outbox.ensure_worker(cfg, db, tr, send_timeout=0.3, backoff=(0.0, 0.0, 0.0), poll=0.05)
    eng = AlertEngine(cfg, db, transports=tr, queued=True)
    # The only ways the calling thread could wait for the mail server: send on it, or block on the worker
    # (flush, or stop() joining a worker that is mid-send). Record both instead of timing the calls: a
    # 1-second wall-clock bound here also measured disk latency (on a saturated disk one SQLite commit
    # took 1.3 s), and failed once that way with no mail server involved.
    waited: list[str] = []
    main = threading.get_ident()
    watching = [True]
    for name in ("flush", "stop"):
        real = getattr(outbox.DeliveryWorker, name)

        def spy(self, *a, _real=real, _name=name, **k):
            if watching[0] and threading.get_ident() == main:
                waited.append(_name)
            return _real(self, *a, **k)

        monkeypatch.setattr(outbox.DeliveryWorker, name, spy)
    t0 = time.monotonic()
    eng.raise_alert(crit())
    eng.check()
    health.beat(db, 3, "test", "now")
    elapsed = time.monotonic() - t0
    watching[0] = False  # teardown stops the worker from this thread; that is not part of the check
    assert waited == [], f"raising and checking waited on the alert worker: {waited}"
    # Backstop for any other blocking: well under the 30 s the server hangs for.
    assert elapsed < 10.0, f"raising and checking took {elapsed:.1f}s with the mail server hung"
    assert db.query_one("SELECT COUNT(*) n FROM heartbeats")["n"] == 1
    # the worker gives up on the hung send after send_timeout; with the channel still hung it
    # does not pile up more stuck threads, and after the last attempt the alert goes to the digest
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        row = db.query_one("SELECT * FROM alert_deliveries WHERE channel='email'")
        if row["status"] == "failed":
            break
        time.sleep(0.05)
    assert row["status"] == "failed" and row["attempts"] == 4
    assert "timed out" in row["error"] or "still hung" in row["error"]
    assert row["payload"] is None
    assert hang.calls == 1  # never a second thread on a hung channel
    assert main not in hang.threads  # the mail server is only ever called from the worker's send thread
    assert db.query_one("SELECT digest_pending FROM alerts")["digest_pending"] == 1
    sms = db.query_one("SELECT status FROM alert_deliveries WHERE channel='sms'")
    assert sms["status"] == "dry-run"  # the other channel is not held up
    assert w.alive


def test_failed_send_is_retried_then_succeeds(cfg: Config, db: Database, monkeypatch):
    class Flaky(MockTransport):
        def send(self, msg):
            if not self.sent and not getattr(self, "failed", False):
                self.failed = True
                raise RuntimeError("421 try again later")
            super().send(msg)

    tr = {"email": Flaky(), "sms": MockTransport()}
    t = [1000.0]
    w = outbox.DeliveryWorker(cfg, db, tr, clock=lambda: t[0], send_timeout=2)
    monkeypatch.setattr(outbox, "ensure_worker", lambda *a, **k: w)  # never started: driven by hand
    eng = AlertEngine(cfg, db, transports=tr, queued=True, clock=lambda: t[0])
    eng.raise_alert(crit())
    db.execute("UPDATE alert_deliveries SET next_epoch=0")
    w.process_due()
    row = db.query_one("SELECT * FROM alert_deliveries WHERE channel='email'")
    assert row["status"] == "queued" and row["attempts"] == 1 and "retrying" in row["error"]
    assert row["next_epoch"] == pytest.approx(1060.0)
    w.process_due()  # not due yet
    assert db.query_one("SELECT attempts FROM alert_deliveries WHERE id=?", (row["id"],))["attempts"] == 1
    t[0] = 1061.0
    w.process_due()
    row = db.query_one("SELECT * FROM alert_deliveries WHERE id=?", (row["id"],))
    assert row["status"] == "dry-run" and row["attempts"] == 2 and row["payload"] is None
    assert len(tr["email"].sent) == 1


def test_queue_survives_restart_and_stale_sending_is_requeued(cfg: Config, db: Database):
    tr = {"email": MockTransport(), "sms": MockTransport()}
    db.execute("INSERT INTO alert_deliveries(alert_id, channel, kind, transport, at, epoch, status, error, payload,"
               " attempts, next_epoch) VALUES (NULL, 'email', 'immediate', 'mock', 'x', 0, 'sending', '', ?, 0, 1)",
               (outbox.encode(Message("email", "s", "b", ["a@example.invalid"])),))
    w = outbox.DeliveryWorker(cfg, db, tr)
    assert w.requeue_stale() == 1
    w.process_due()
    assert db.query_one("SELECT status FROM alert_deliveries WHERE id=1")["status"] == "dry-run"


def test_queued_payload_is_redacted(cfg: Config, db: Database, monkeypatch):
    secret = "sk-TEST-outbox-secret-0987654321"
    monkeypatch.setenv("GLEYDE_SENDGRID_API_KEY", secret)
    tr = {"email": MockTransport(), "sms": MockTransport()}
    w = outbox.DeliveryWorker(cfg, db, tr)
    monkeypatch.setattr(outbox, "ensure_worker", lambda *a, **k: w)  # keep the payload queued
    eng = AlertEngine(cfg, db, transports=tr, queued=True)
    eng.raise_alert(AlertInput("test", "s", f"leak {secret}", [f"token={secret}"], "critical"))
    assert db.query("SELECT payload FROM alert_deliveries WHERE payload IS NOT NULL")
    for r in db.query("SELECT payload FROM alert_deliveries"):
        assert secret not in (r["payload"] or "")


def test_default_engine_is_queued_and_cli_settles(cfg: Config, db: Database, monkeypatch, capsys):
    eng = AlertEngine(cfg, db)
    assert eng.queued
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    assert cli.main(["alerts", "test"]) == 0
    rows = db.query("SELECT status FROM alert_deliveries")
    assert rows and all(r["status"] == "dry-run" for r in rows)


# ---- acknowledgment ----------------------------------------------------------------------------
def test_ack_cli_status_and_reopen(cfg: Config, db: Database, monkeypatch, capsys):
    from sentinel.status import collect_status

    eng = AlertEngine(cfg, db, transports={"email": MockTransport(), "sms": MockTransport()})
    a, _ = eng.raise_alert(crit("one"))
    b, _ = eng.raise_alert(crit("two"))
    eng.raise_alert(AlertInput("test", "i", "fyi", [], "info"))
    assert collect_status(cfg, db)["open_alerts"]["count"] == 2
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    assert cli.main(["alerts", "ack", str(a["id"])]) == 0
    assert "acknowledged" in capsys.readouterr().out
    st = collect_status(cfg, db)["open_alerts"]
    assert st["count"] == 1 and st["latest"][0]["id"] == b["id"] and "unacknowledged" in st["definition"]
    row = db.query_one("SELECT acked_at, acked_by FROM alerts WHERE id=?", (a["id"],))
    assert row["acked_at"] and row["acked_by"].startswith("cli:")
    assert cli.main(["alerts", "ack", "9999"]) != 0
    # the same thing happening again opens it again
    eng.clock = lambda: time.time() + 10
    eng.raise_alert(crit("one"))
    assert {r["id"] for r in open_alerts(db)} == {a["id"], b["id"]}
    assert cli.main(["alerts", "ack", "--all-open"]) == 0
    assert open_alerts(db) == [] and ack_alerts(db, [a["id"]], "x") == []


def test_dashboard_ack_needs_csrf(cfg: Config, db: Database):
    from fastapi.testclient import TestClient

    from sentinel.dashboard.app import create_app
    from tests.test_dashboard import csrf_from, login

    eng = AlertEngine(cfg, db, transports={"email": MockTransport(), "sms": MockTransport()})
    a, _ = eng.raise_alert(AlertInput("test", "x", "<script>alert(1)</script>", ["<b>p</b>"], "high"))
    c = login(TestClient(create_app(cfg, db), base_url="http://127.0.0.1"), cfg, db)
    page = c.get("/alerts?severity=open")
    assert page.status_code == 200 and "Acknowledge" in page.text and "<script>alert(1)" not in page.text
    r = c.post(f"/alerts/{a['id']}/ack", data={}, follow_redirects=False)
    assert r.status_code in (400, 403)
    r = c.post(f"/alerts/{a['id']}/ack", data={"csrf_token": "forged"}, follow_redirects=False)
    assert r.status_code in (400, 403)
    assert open_alerts(db)
    r = c.post(f"/alerts/{a['id']}/ack", data={"csrf_token": csrf_from(page.text)}, follow_redirects=False)
    assert r.status_code == 303 and open_alerts(db) == []
    assert db.query_one("SELECT acked_by FROM alerts")["acked_by"].startswith("dashboard")
    assert c.post("/alerts/999/ack", data={"csrf_token": csrf_from(c.get('/alerts').text)}).status_code == 404
    assert "acknowledged" in c.get("/alerts").text


# ---- honest file counts ------------------------------------------------------------------------
def test_files_checked_counts_unique_files(cfg: Config, db: Database, tmp_path: Path):
    from sentinel.core import run_scan
    from sentinel.security_report import _counts
    from sentinel.db import utcnow

    d = tmp_path / "share"
    d.mkdir()
    for i in range(3):
        (d / f"f{i}.txt").write_text(f"hello {i}")
    run_scan(cfg, db, d, quarantine=False)
    run_scan(cfg, db, d, quarantine=False)
    c = _counts(db, utcnow()[:7])
    assert c["scans"] == 2 and c["files"] == 3 and c["file_checks"] == 6


# ---- uptime: clean stops -----------------------------------------------------------------------
H = 3600.0


def test_planned_restart_is_not_an_outage(db: Database):
    t0 = 1_000_000.0
    health.record_uptime(db, "canary", t0, pid=1)
    health.record_uptime(db, "canary", t0 + 10 * H, pid=1)  # one long run (beats every <= max_gap)
    db.execute("UPDATE uptime SET end_epoch=? WHERE pid=1", (t0 + 10 * H,))
    health.mark_stopped(db, "canary", now=t0 + 10 * H, pid=1)
    health.record_uptime(db, "canary", t0 + 10 * H + 600, pid=2)  # restarted 10 minutes later
    db.execute("UPDATE uptime SET end_epoch=? WHERE pid=2", (t0 + 20 * H,))
    u = health.uptime_between(db, "canary", t0, t0 + 20 * H, now=t0 + 20 * H)
    assert u.outages == 0 and u.planned == 1 and u.percent == 100.0


def test_crash_gap_is_an_outage(db: Database):
    t0 = 1_000_000.0
    db.execute("INSERT INTO uptime(name, pid, start_epoch, end_epoch) VALUES ('canary', 1, ?, ?)", (t0, t0 + 10 * H))
    db.execute("INSERT INTO uptime(name, pid, start_epoch, end_epoch) VALUES ('canary', 2, ?, ?)",
               (t0 + 10 * H + 600, t0 + 20 * H))
    u = health.uptime_between(db, "canary", t0, t0 + 20 * H, now=t0 + 20 * H)
    assert u.outages == 1 and u.planned == 0 and u.percent < 100.0


def test_long_clean_stop_counts_as_down_not_outage(db: Database):
    t0 = 1_000_000.0
    db.execute("INSERT INTO uptime(name, pid, start_epoch, end_epoch, stopped_clean) VALUES ('canary', 1, ?, ?, 1)",
               (t0, t0 + 10 * H))
    db.execute("INSERT INTO uptime(name, pid, start_epoch, end_epoch) VALUES ('canary', 2, ?, ?)",
               (t0 + 15 * H, t0 + 20 * H))
    u = health.uptime_between(db, "canary", t0, t0 + 20 * H, now=t0 + 20 * H)
    assert u.outages == 0 and u.stopped == 1 and u.percent == pytest.approx(75.0)


def test_watchers_mark_clean_stop(cfg: Config, db: Database, tmp_path: Path):
    from sentinel.canary import CanaryWatcher, deploy

    deploy(cfg, db, tmp_path / "share")
    w = CanaryWatcher(cfg, db, attribute_processes=False)
    w.start()
    w.stop()
    row = db.query_one("SELECT stopped_clean FROM uptime ORDER BY id DESC LIMIT 1")
    assert row is not None and row["stopped_clean"] == 1
