"""Phase 3D flaky-test hunt: the outbox's give-up must be atomic.

When the last delivery attempt fails, the delivery is marked 'failed' (its payload dropped) and the alert
goes back to the digest ("nothing is lost"). These were two separately committed writes, so a process
killed between them (service restart, update apply, reboot) or a failing second write left an alert that
was neither delivered nor queued for the digest, for good. A reader in another thread could also see the
half-done state: that is what made test_hung_mail_server_does_not_block_checks_or_heartbeats flaky
under CPU load (it read digest_pending between the two commits).
"""

from __future__ import annotations

import sqlite3
import threading
import time

import pytest

from sentinel.alerts import outbox
from sentinel.alerts.engine import AlertEngine, AlertInput
from sentinel.alerts.transports import MockTransport
from sentinel.config import Config
from sentinel.db import Database


class Refused(MockTransport):
    def send(self, msg):
        raise RuntimeError("550 refused")


def _one_shot(cfg: Config, db: Database, monkeypatch, transports) -> outbox.DeliveryWorker:
    """A worker with a single attempt (no retries), driven by hand."""
    w = outbox.DeliveryWorker(cfg, db, transports, backoff=(), send_timeout=5)
    monkeypatch.setattr(outbox, "ensure_worker", lambda *a, **k: w)
    return w


def _raise(cfg: Config, db: Database, transports) -> None:
    AlertEngine(cfg, db, transports=transports, queued=True).raise_alert(
        AlertInput("test", "k", "Canary touched", ["Path: /x"], "critical"))


def test_give_up_and_back_to_digest_land_together_or_not_at_all(cfg: Config, db: Database, monkeypatch):
    tr = {"email": Refused(), "sms": MockTransport()}
    w = _one_shot(cfg, db, monkeypatch, tr)
    _raise(cfg, db, tr)
    # The second write of the give-up fails, as if the process died or the disk filled right there.
    db.execute("CREATE TEMP TRIGGER die BEFORE UPDATE OF digest_pending ON alerts WHEN NEW.digest_pending=1"
               " BEGIN SELECT RAISE(ABORT, 'simulated crash'); END")
    with pytest.raises(sqlite3.DatabaseError, match="simulated crash"):
        w.process_due()
    row = db.query_one("SELECT * FROM alert_deliveries WHERE channel='email'")
    alert = db.query_one("SELECT digest_pending FROM alerts")
    # Never "failed, payload gone" while the alert is not queued for the digest.
    assert not (row["status"] == "failed" and alert["digest_pending"] == 0), row
    assert row["status"] != "failed" and row["payload"] is not None


def test_give_up_marks_failed_and_digest_together(cfg: Config, db: Database, monkeypatch):
    tr = {"email": Refused(), "sms": MockTransport()}
    w = _one_shot(cfg, db, monkeypatch, tr)
    _raise(cfg, db, tr)
    w.process_due()
    row = db.query_one("SELECT * FROM alert_deliveries WHERE channel='email'")
    assert row["status"] == "failed" and row["attempts"] == 1 and row["payload"] is None
    assert "550 refused" in row["error"]
    assert db.query_one("SELECT digest_pending FROM alerts")["digest_pending"] == 1


def test_reader_never_sees_a_failed_delivery_whose_alert_is_not_in_the_digest(cfg: Config, db: Database,
                                                                               monkeypatch):
    """The race the flaky test hit, made likely: a second thread polls the state while the worker gives up."""
    seen: list[tuple[str, int]] = []
    stop = threading.Event()

    def watch() -> None:
        while not stop.is_set():
            with db._lock:  # one consistent read of both tables
                d = db._conn.execute("SELECT status FROM alert_deliveries WHERE channel='email'").fetchone()
                a = db._conn.execute("SELECT digest_pending FROM alerts").fetchone()
            if d and a:
                seen.append((d[0], a[0]))

    # Widen the gap between separately committed writes, as a loaded machine does: pause after each one,
    # once the database lock is released, so the reader gets in.
    real_execute = db.execute

    def slow_execute(*a, **k):
        cur = real_execute(*a, **k)
        time.sleep(0.05)
        return cur

    tr = {"email": Refused(), "sms": MockTransport()}
    w = _one_shot(cfg, db, monkeypatch, tr)
    _raise(cfg, db, tr)
    t = threading.Thread(target=watch, daemon=True)
    t.start()
    try:
        monkeypatch.setattr(db, "execute", slow_execute)
        w.process_due()
        time.sleep(0.05)
    finally:
        stop.set()
        t.join(5)
    assert ("failed", 1) in seen
    assert ("failed", 0) not in seen
