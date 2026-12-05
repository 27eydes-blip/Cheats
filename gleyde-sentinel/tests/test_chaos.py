"""Phase 3C item 3: chaos tests. Real child processes are killed at exact points (see sentinel.chaos),
and the disk filling up, clock jumps, a corrupted database and a missing vault key are simulated.
After each one, the system must recover without losing quarantined files or sending an alert twice,
or fail with a clear message that doctor shows."""
from __future__ import annotations

import errno
import json
import os
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

import pytest
from cryptography.fernet import Fernet

from sentinel import audit, chaos, doctor
from sentinel.alerts.engine import AlertEngine, AlertInput
from sentinel.alerts.outbox import STALE_SENDING, DeliveryWorker
from sentinel.alerts.transports import MockTransport
from sentinel.config import Config
from sentinel.core import run_scan
from sentinel.db import Database
from sentinel.quarantine.vault import QuarantineError, QuarantineVault
from sentinel.scanner.checks import EICAR

KEY = Fernet.generate_key().decode()


@pytest.fixture(autouse=True)
def vault_key(monkeypatch):
    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", KEY)


def child(cfg: Config, tmp: Path, point: str, body: str, after: int = 1, timeout: float = 60.0) -> None:
    """Run ``body`` in a fresh Python process that stops at ``point``; kill it there (no clean-up runs)."""
    mark = tmp / f"mark-{point}"
    mark.unlink(missing_ok=True)
    script = (
        "import sys, json\n"
        "from pathlib import Path\n"
        "from sentinel.config import Config\n"
        "from sentinel.db import Database\n"
        f"cfg = Config(data_dir=Path({str(cfg.data_dir)!r}))\n"
        "cfg.scanner.odd_locations = []\n"
        "cfg.scanner.workers = 0\n"
        "db = Database(cfg.db_path)\n" + body)
    env = {**os.environ, chaos.ENV_POINT: point, chaos.ENV_MARK: str(mark), chaos.ENV_AFTER: str(after),
           "GLEYDE_QUARANTINE_KEY": KEY, "GLEYDE_ALERTS_DRY_RUN": "1"}
    proc = subprocess.Popen([sys.executable, "-c", script], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    deadline = time.monotonic() + timeout
    while not mark.exists():
        if proc.poll() is not None:
            out, err = proc.communicate()
            raise AssertionError(f"child ended before {point}: {err.decode()[-2000:]}")
        if time.monotonic() > deadline:
            proc.kill()
            raise AssertionError(f"child never reached {point}")
        time.sleep(0.05)
    proc.kill()  # SIGKILL / TerminateProcess: no finally blocks, no atexit
    proc.wait(10)


def tree(root: Path, n_clean: int = 30, n_bad: int = 3) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    for i in range(n_clean):
        (root / f"doc{i:03}.txt").write_text(f"ordinary text {i}\n" * 20)
    for i in range(n_bad):
        (root / f"bad{i}.com").write_bytes(EICAR)
    return root


def vault_files(cfg: Config) -> set[str]:
    return {p.name for p in cfg.quarantine_dir.glob("*.bin")}


# ---- kill mid-scan ------------------------------------------------------------------------------------
def test_kill_mid_scan(cfg: Config, db: Database, tmp_path: Path):
    root = tree(tmp_path / "share")
    child(cfg, tmp_path, "scan.mid", f"from sentinel.core import run_scan\nrun_scan(cfg, db, {str(root)!r})\n",
          after=10)
    row = db.query_one("SELECT * FROM scans ORDER BY id DESC LIMIT 1")
    assert row["finished_at"] is None  # killed: never finished
    s = run_scan(cfg, db, root)  # the next scan cleans up and works
    old = db.query_one("SELECT * FROM scans WHERE id=?", (row["id"],))
    assert old["finished_at"] is not None and old["interrupted"] == 1
    assert len(s.quarantined) == 3 and len(vault_files(cfg)) == 1  # three copies of one file, one vault entry
    from sentinel.status import collect_status

    assert collect_status(cfg, db)["last_scan"]["complete"] is True


# ---- kill mid-quarantine -----------------------------------------------------------------------------------
QUARANTINE = ("from sentinel.quarantine.vault import QuarantineVault\n"
              "QuarantineVault(cfg, db).quarantine({path!r}, 100, ['eicar'])\n")


@pytest.mark.parametrize("point", ["quarantine.after_vault", "quarantine.after_record", "quarantine.after_unlink"])
def test_kill_mid_quarantine(cfg: Config, db: Database, tmp_path: Path, point: str):
    f = tmp_path / "share" / "invoice.com"
    f.parent.mkdir()
    f.write_bytes(EICAR)
    child(cfg, tmp_path, point, QUARANTINE.format(path=str(f)))
    # the file exists in exactly one of two places: still at its path, or in the vault
    in_vault = len(vault_files(cfg)) == 1
    original_there = f.exists() and f.read_bytes() == EICAR
    assert in_vault or original_there
    s = run_scan(cfg, db, f.parent)  # recovery runs first, then the file is (re)handled
    rows = db.query("SELECT * FROM quarantine WHERE status='quarantined'")
    assert len(rows) == 1, rows  # never two live records for one file
    v = QuarantineVault(cfg, db)
    if f.exists():
        assert f.read_bytes() != EICAR  # a placeholder now
    f.unlink(missing_ok=True)
    v.restore(rows[0]["id"])
    assert f.read_bytes() == EICAR  # nothing was lost
    assert audit.verify(db).ok
    assert s is not None


def test_recover_removes_stale_temp_files(cfg: Config, db: Database):
    v = QuarantineVault(cfg, db)
    tmp = cfg.quarantine_dir / ".sentinel-abc123"
    tmp.write_bytes(b"half written")
    os.utime(tmp, (time.time() - 3600, time.time() - 3600))
    assert v.recover()["temp_removed"] == 1 and not tmp.exists()


# ---- kill mid-alert-send -------------------------------------------------------------------------------
SEND = ("from sentinel.alerts.engine import AlertEngine, AlertInput\n"
        "from sentinel.alerts.outbox import DeliveryWorker\n"
        "from sentinel.alerts.transports import MockTransport\n"
        "cfg.client.email_to = ['ops@example.invalid']\n"
        "cfg.alerts.routes = {'critical': ['email']}\n"
        "t = {'email': MockTransport()}\n"
        "AlertEngine(cfg, db, transports=t, queued=True).raise_alert(AlertInput('canary', 'k', 'Decoy opened', []))\n"
        "DeliveryWorker(cfg, db, transports=t).process_due()\n"
        "import time\n"
        "time.sleep(60)  # the outbox worker thread may be the one at the crash point\n")


def test_kill_mid_alert_send_never_double_sends(cfg: Config, db: Database, tmp_path: Path):
    child(cfg, tmp_path, "outbox.in_flight", SEND)
    row = db.query_one("SELECT * FROM alert_deliveries")
    assert row["status"] == "in_flight"
    sent = MockTransport()
    later = time.time() + STALE_SENDING + 60
    w = DeliveryWorker(cfg, db, transports={"email": sent}, clock=lambda: later)
    w.requeue_stale()
    w.process_due()
    assert sent.sent == []  # not sent a second time
    assert db.query_one("SELECT status FROM alert_deliveries")["status"] == "unknown"
    c = next(c for c in doctor.run(cfg, db) if c.id == "alerts.unknown")
    assert c.status == doctor.WARN and "may not have arrived" in c.detail


def test_kill_before_handing_to_transport_is_resent(cfg: Config, db: Database):
    """Claimed but never given to the transport: safe to send (once)."""
    from sentinel.alerts.outbox import encode
    from sentinel.alerts.transports import Message

    old = time.time() - STALE_SENDING - 60
    db.execute("INSERT INTO alert_deliveries(alert_id, channel, kind, transport, at, epoch, status, error, bucket,"
               " payload, attempts, next_epoch) VALUES (NULL, 'email', 'immediate', '-', '', ?, 'sending', '',"
               " 'critical', ?, 0, ?)", (old, encode(Message("email", "s", "b", ["ops@example.invalid"])), old))
    sent = MockTransport()
    w = DeliveryWorker(cfg, db, transports={"email": sent})
    w.requeue_stale()
    w.process_due()
    w.process_due()
    assert len(sent.sent) == 1


# ---- kill mid-database-write ---------------------------------------------------------------------------
def test_kill_mid_database_write(cfg: Config, db: Database, tmp_path: Path):
    body = ("from sentinel import chaos\n"
            "db._conn.execute('BEGIN')\n"
            "for i in range(5000):\n"
            "    db._conn.execute(\"INSERT INTO settings(key, value) VALUES (?, 'x')\", (f'chaos{i}',))\n"
            "    if i == 2500: chaos.point('db.mid')\n"
            "db._conn.commit()\n")
    db.set_setting("before", "kept")
    child(cfg, tmp_path, "db.mid", body)
    fresh = Database(cfg.db_path)
    assert fresh.query_one("PRAGMA integrity_check")["integrity_check"] == "ok"
    assert fresh.get_setting("before") == "kept"
    assert fresh.query_one("SELECT COUNT(*) n FROM settings WHERE key LIKE 'chaos%'")["n"] == 0  # all or nothing
    assert next(c for c in doctor.run(cfg, fresh) if c.id == "database").status == doctor.PASS


# ---- disk full ------------------------------------------------------------------------------------------------
def test_disk_full_during_quarantine_keeps_the_original(cfg: Config, db: Database, tmp_path: Path, monkeypatch):
    f = tmp_path / "x.com"
    f.write_bytes(EICAR)

    def full(*_a, **_k):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(QuarantineVault, "_atomic_write", staticmethod(full))
    with pytest.raises((QuarantineError, OSError)):
        QuarantineVault(cfg, db).quarantine(f, 100, ["eicar"])
    assert f.read_bytes() == EICAR  # untouched
    assert db.query_one("SELECT COUNT(*) n FROM quarantine")["n"] == 0


def test_disk_full_is_a_doctor_fail(cfg: Config, db: Database, monkeypatch):
    import shutil
    from collections import namedtuple

    du = namedtuple("du", "total used free")
    monkeypatch.setattr(shutil, "disk_usage", lambda _p: du(10 ** 11, 10 ** 11 - 10 ** 6, 10 ** 6))
    c = next(c for c in doctor.run(cfg, db) if c.id == "disk")
    assert c.status == doctor.FAIL and c.fix


def test_disk_full_database_write_fails_clearly(cfg: Config, db: Database, tmp_path: Path, monkeypatch):
    root = tree(tmp_path / "share", 3, 0)
    real = Database.add_scan_result

    def full(self, *a, **k):
        raise sqlite3.OperationalError("database or disk is full")

    monkeypatch.setattr(Database, "add_scan_result", full)
    with pytest.raises(sqlite3.OperationalError, match="disk is full"):
        run_scan(cfg, db, root)
    monkeypatch.setattr(Database, "add_scan_result", real)
    s = run_scan(cfg, db, root)  # space is back: the next scan closes the broken one and works
    assert len(s.results) == 3
    assert db.query_one("SELECT COUNT(*) n FROM scans WHERE finished_at IS NULL")["n"] == 0


# ---- clock jumps ---------------------------------------------------------------------------------------------
def test_clock_back_does_not_skip_scheduled_scans(cfg: Config, db: Database, tmp_path: Path):
    from sentinel.schedule import Scheduler

    t = [time.time()]
    runs = []
    s = Scheduler(cfg, db, clock=lambda: t[0], runner=lambda *a, **k: runs.append(1))
    s.add("nightly", str(tmp_path), "every:21600")
    t[0] -= 3 * 86400  # the clock jumps back three days
    s.tick()
    nxt = s.get("nightly")["next_due_epoch"]
    assert nxt - t[0] <= 6 * 3600 + 1  # still within one interval of "now"


def test_clock_forward_runs_once_not_a_backlog(cfg: Config, db: Database, tmp_path: Path):
    from sentinel.schedule import Scheduler

    t = [time.time()]
    calls = []

    def runner(*a, **k):
        from sentinel.schedule import OK, RunOutcome

        calls.append(1)
        return RunOutcome(OK)

    s = Scheduler(cfg, db, clock=lambda: t[0], runner=runner)
    s.add("hourly", str(tmp_path), "every:3600")
    t[0] += 30 * 86400  # a month forward
    s.tick()
    s.tick()
    assert len(db.query("SELECT * FROM schedule_runs")) == 1


def test_clock_jumps_do_not_resend_alerts(cfg: Config, db: Database):
    t = [time.time()]
    m = MockTransport()
    cfg.client.email_to = ["ops@example.invalid"]
    eng = AlertEngine(cfg, db, transports={"email": m}, clock=lambda: t[0])
    eng.raise_alert(AlertInput("canary", "same", "Decoy opened", []))
    t[0] -= 7200  # back two hours: the same alert is still the same alert
    _, new = eng.raise_alert(AlertInput("canary", "same", "Decoy opened", []))
    assert not new


def test_audit_chain_is_independent_of_the_clock(db: Database, monkeypatch):
    import sentinel.audit as A

    times = iter(["2030-01-01T00:00:00+00:00", "1999-01-01T00:00:00+00:00", "2030-01-02T00:00:00+00:00"])
    monkeypatch.setattr(A, "utcnow", lambda: next(times))
    for i in range(3):
        audit.record(db, "alert", "system", i=i)
    assert audit.verify(db).ok


# ---- corrupted database ------------------------------------------------------------------------------------------
def test_garbage_database_fails_clearly(cfg: Config, tmp_path: Path):
    cfg.ensure_dirs()
    cfg.db_path.write_bytes(os.urandom(8192))
    checks = doctor.run(cfg)
    c = next(c for c in checks if c.id == "database")
    assert c.status == doctor.FAIL and "cannot open" in c.detail and c.fix
    with pytest.raises(sqlite3.DatabaseError):
        Database(cfg.db_path)


def test_damaged_pages_are_a_doctor_fail(cfg: Config, db: Database):
    for i in range(3000):
        db.execute("INSERT INTO settings(key, value) VALUES (?, ?)", (f"k{i}", "v" * 200))
    db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    db.close()
    raw = bytearray(cfg.db_path.read_bytes())
    for off in range(len(raw) // 2, len(raw) // 2 + 20000, 97):
        raw[off] ^= 0xFF
    cfg.db_path.write_bytes(bytes(raw))
    try:
        checks = doctor.run(cfg)
    except sqlite3.DatabaseError as exc:  # must not happen: doctor reports instead of crashing
        pytest.fail(f"doctor crashed on a damaged database: {exc}")
    c = next(c for c in checks if c.id == "database")
    assert c.status == doctor.FAIL


# ---- vault key removed ------------------------------------------------------------------------------------------------
def test_vault_key_removed_then_restored(cfg: Config, db: Database, tmp_path: Path, monkeypatch):
    root = tree(tmp_path / "share", 2, 1)
    run_scan(cfg, db, root)
    qid = db.query_one("SELECT id FROM quarantine")["id"]
    monkeypatch.delenv("GLEYDE_QUARANTINE_KEY")
    (root / "bad9.com").write_bytes(EICAR)
    s = run_scan(cfg, db, root)  # no key: flagged, not quarantined, and the scan still completes
    assert (root / "bad9.com").read_bytes() == EICAR and s.flagged
    c = next(c for c in doctor.run(cfg, db) if c.id == "key")
    assert c.status == doctor.FAIL
    with pytest.raises(QuarantineError):
        QuarantineVault(cfg, db).restore(qid)
    assert len(vault_files(cfg)) == 1  # nothing in the vault was touched
    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", KEY)  # key back
    (root / "bad0.com").unlink()
    QuarantineVault(cfg, db).restore(qid)
    assert (root / "bad0.com").read_bytes() == EICAR


def test_read_worker_threads_retire_when_idle(monkeypatch):
    """Soak-test regression: every scanner kept a read thread for ever; the service builds one per scan."""
    import threading
    import time as _t

    from sentinel.scanner import engine as eng

    monkeypatch.setattr(eng._ReadWorker, "IDLE_EXIT", 0.2)
    before = sum(t.name == "sentinel-read" for t in threading.enumerate())
    workers = [eng._ReadWorker() for _ in range(10)]
    assert [w.run(lambda i=i: i * 2, 5) for i, w in enumerate(workers)] == [i * 2 for i in range(10)]
    deadline = _t.monotonic() + 5
    while sum(t.name == "sentinel-read" for t in threading.enumerate()) > before and _t.monotonic() < deadline:
        _t.sleep(0.05)
    assert sum(t.name == "sentinel-read" for t in threading.enumerate()) <= before
    assert workers[0].run(lambda: "again", 5) == "again"  # restarts on demand


def test_failed_statement_does_not_wedge_audit(tmp_path):
    """Soak-test regression: a failed INSERT left sqlite's implicit transaction open, so the next audit write
    failed with 'cannot start a transaction within a transaction'."""
    import sqlite3

    import pytest as _pytest

    from sentinel import audit
    from sentinel.db import Database

    db = Database(tmp_path / "s.db")
    with _pytest.raises(sqlite3.IntegrityError):
        db.execute("INSERT INTO quarantine(sha256) VALUES ('x')")
    assert not db._conn.in_transaction
    db._conn.execute("INSERT INTO settings(key, value) VALUES ('k', 'v')")  # leave one open on purpose
    assert audit.append(db, "alert", "t", {}) == 1
    assert audit.verify(db).ok
