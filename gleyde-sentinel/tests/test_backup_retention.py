"""Phase 3C item 3: encrypted backup (create, verify, restore) and data retention."""
from __future__ import annotations

import json
import os
import time
from pathlib import Path

import pytest
from cryptography.fernet import Fernet

from sentinel import audit, backup as B, cli, retention
from sentinel.alerts.engine import AlertEngine, AlertInput, ack_alerts
from sentinel.config import Config, load_config
from sentinel.core import run_scan
from sentinel.db import Database
from sentinel.quarantine.vault import QuarantineVault
from sentinel.scanner.checks import EICAR

PASS = "correct horse battery staple backup"  # pragma: allowlist secret - test only
VAULT_KEY = Fernet.generate_key().decode()


@pytest.fixture
def live(tmp_path, monkeypatch):
    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", VAULT_KEY)
    p = tmp_path / "sentinel.toml"
    p.write_text(f'data_dir = "{(tmp_path / "state").as_posix()}"\n[scanner]\nodd_locations = []\n', encoding="utf-8")
    cfg = load_config(p)
    cfg.ensure_dirs()
    db = Database(cfg.db_path)
    share = tmp_path / "share"
    share.mkdir()
    (share / "a.txt").write_text("ordinary")
    (share / "bad.com").write_bytes(EICAR)
    run_scan(cfg, db, share)
    from sentinel.dashboard import auth

    auth.set_password(db, "dashboard password long")
    return cfg, db, share


def test_backup_roundtrip(live, tmp_path):
    cfg, db, share = live
    out = tmp_path / "b.gsbak"
    m = B.create(cfg, db, out, PASS)
    assert {"config/sentinel.toml", "data/sentinel.db", "data/local.key", "vault-index.json"} <= set(m["files"])
    r = B.verify(out, PASS)
    assert r["ok"] and r["audit"]["ok"] and r["audit"]["entries"] > 0, r
    # lose the state, then restore it
    qid = db.query_one("SELECT id FROM quarantine")["id"]
    db.execute("DELETE FROM quarantine")
    db.close()
    res = B.restore(cfg, out, PASS)
    assert Path(res["moved_aside"]).is_dir()
    db2 = Database(cfg.db_path)
    assert db2.query_one("SELECT id FROM quarantine")["id"] == qid
    assert audit.verify(db2).ok
    assert "backup_restore" in [e["event"] for e in audit.recent(db2)]
    (share / "bad.com").unlink()
    QuarantineVault(cfg, db2).restore(qid)  # the vault file was never moved: restore works
    assert (share / "bad.com").read_bytes() == EICAR


def test_backup_never_holds_plaintext_keys_or_data(live, tmp_path):
    cfg, db, _ = live
    out = tmp_path / "b.gsbak"
    B.create(cfg, db, out, PASS, with_vault=True)
    raw = out.read_bytes()
    local_key = (cfg.data_dir / audit.KEY_FILE).read_bytes()
    for secret in (local_key, VAULT_KEY.encode(), PASS.encode(), b"SQLite format 3", b"bad.com", b"sentinel.toml",
                   EICAR):
        assert secret not in raw
    contents = B.open_backup(out, PASS)
    assert not any(VAULT_KEY.encode() in v for v in contents.files.values())  # the vault key is never inside
    assert any(n.startswith("vault/") for n in contents.files)


def test_wrong_passphrase_and_tampering(live, tmp_path):
    cfg, db, _ = live
    out = tmp_path / "b.gsbak"
    B.create(cfg, db, out, PASS)
    with pytest.raises(B.BackupError, match="wrong passphrase"):
        B.verify(out, PASS + "x")
    raw = bytearray(out.read_bytes())
    raw[len(raw) // 2] ^= 0x01
    bad = tmp_path / "bad.gsbak"
    bad.write_bytes(bytes(raw))
    with pytest.raises(B.BackupError):
        B.verify(bad, PASS)
    bad.write_bytes(b"not a backup")
    with pytest.raises(B.BackupError, match="not a Gleyde"):
        B.verify(bad, PASS)


def test_restore_refuses_while_services_run(live, tmp_path):
    cfg, db, _ = live
    out = tmp_path / "b.gsbak"
    B.create(cfg, db, out, PASS)
    from sentinel.canary import health

    health.beat(db, 1, "poll", "now")
    with pytest.raises(B.BackupError, match="stop the services"):
        B.restore(cfg, out, PASS)


def test_cli_backup(live, tmp_path, monkeypatch, capsys):
    cfg, db, _ = live
    monkeypatch.setattr(cli, "load_config", lambda _p: cfg)
    monkeypatch.delenv(B.ENV_PASSPHRASE, raising=False)
    assert cli.main(["backup", "create", "--out", str(tmp_path / "x.gsbak")]) == 1  # no passphrase
    monkeypatch.setenv(B.ENV_PASSPHRASE, PASS)
    assert cli.main(["backup", "create", "--out", str(tmp_path / "x.gsbak")]) == 0
    assert cli.main(["backup", "verify", str(tmp_path / "x.gsbak")]) == 0
    assert PASS not in capsys.readouterr().out


# ---- retention ---------------------------------------------------------------------------------------
def test_purge_old_history_keeps_chain_and_quarantine(live):
    cfg, db, share = live
    old = time.time() - 400 * 86400
    from datetime import datetime, timezone

    iso = datetime.fromtimestamp(old, timezone.utc).isoformat(timespec="seconds")
    sid = db.start_scan("/old")
    db.add_scan_result(sid, "/old/x", "ab" * 32, 1, 0, [])
    db.finish_scan(sid, 1, 0, 0, 0)
    db.execute("UPDATE scans SET started_at=? WHERE id=?", (iso, sid))
    eng = AlertEngine(cfg, db, transports={})
    row, _ = eng.raise_alert(AlertInput("quarantine", "old", "old alert", []))
    ack_alerts(db, [row["id"]], "t")
    db.execute("UPDATE alerts SET last_epoch=? WHERE id=?", (old, row["id"]))
    open_row, _ = eng.raise_alert(AlertInput("canary", "still-open", "open alert", []))
    db.execute("UPDATE alerts SET last_epoch=? WHERE id=?", (old, open_row["id"]))
    cfg.reports_dir.mkdir(parents=True, exist_ok=True)
    rep = cfg.reports_dir / "old.pdf"
    rep.write_bytes(b"%PDF")
    os.utime(rep, (old - 400 * 86400, old - 400 * 86400))
    n_quarantine = db.query_one("SELECT COUNT(*) n FROM quarantine")["n"]
    before = audit.verify(db).entries

    dry = retention.purge(cfg, db, dry_run=True)
    assert dry["scans"] == 1 and dry["alerts"] == 1 and dry["report_files"] == 1
    assert db.query_one("SELECT COUNT(*) n FROM scans WHERE id=?", (sid,))["n"] == 1  # dry run changed nothing
    counts = retention.purge(cfg, db)
    assert counts == dry
    assert db.query_one("SELECT COUNT(*) n FROM scans WHERE id=?", (sid,))["n"] == 0
    assert db.query_one("SELECT COUNT(*) n FROM scan_results WHERE scan_id=?", (sid,))["n"] == 0
    assert db.query_one("SELECT COUNT(*) n FROM alerts WHERE id=?", (open_row["id"],))["n"] == 1  # open: kept
    assert db.query_one("SELECT COUNT(*) n FROM quarantine")["n"] == n_quarantine  # never purged
    assert not rep.exists()
    v = audit.verify(db)
    assert v.ok and v.entries == before + 1
    entry = audit.recent(db, 1)[0]
    assert entry["event"] == "purge" and json.loads(entry["detail"])["counts"]["scans"] == 1


def test_maybe_purge_runs_daily(live):
    cfg, db, _ = live
    t = time.time()
    assert retention.maybe_purge(cfg, db, t) is not None
    assert retention.maybe_purge(cfg, db, t + 3600) is None
    assert retention.maybe_purge(cfg, db, t + 90000) is not None
    cfg.retention.enabled = False
    assert retention.maybe_purge(cfg, db, t + 900000) is None


def test_retention_config_validated(tmp_path):
    p = tmp_path / "s.toml"
    p.write_text("[retention]\nscan_history_days = \"forever\"\n")
    with pytest.raises(ValueError, match="retention"):
        load_config(p)


def test_purge_trims_clean_results_of_kept_scans(live):
    """Soak-test regression: a scan kept because it quarantined a file kept all its clean-file rows for ever."""
    cfg, db, share = live
    old = time.time() - 400 * 86400
    from datetime import datetime, timezone

    iso = datetime.fromtimestamp(old, timezone.utc).isoformat(timespec="seconds")
    sid = db.start_scan("/old")
    for i in range(5):
        db.add_scan_result(sid, f"/old/clean{i}", f"{i:02d}" * 32, 1, 0, [])
    db.add_scan_result(sid, "/old/bad", "ee" * 32, 1, 100, ["eicar"])
    db.finish_scan(sid, 6, 1, 1, 0)
    db.execute("UPDATE scans SET started_at=? WHERE id=?", (iso, sid))
    db.execute("INSERT INTO quarantine(scan_id, sha256, original_path, vault_name, size, score, reasons,"
               " original_mode, original_mtime, original_atime, quarantined_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
               (sid, "ee" * 32, "/old/bad", "v", 1, 100, "[]", 0o644, old, old, iso))
    counts = retention.purge(cfg, db)
    assert counts["scan_results"] == 5
    assert db.query_one("SELECT COUNT(*) n FROM scans WHERE id=?", (sid,))["n"] == 1
    left = db.query("SELECT path FROM scan_results WHERE scan_id=?", (sid,))
    assert [r["path"] for r in left] == ["/old/bad"]
    assert audit.verify(db).ok
