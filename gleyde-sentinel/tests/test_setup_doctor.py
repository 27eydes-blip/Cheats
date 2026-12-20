"""Phase 3B item 1: `sentinel setup` and `sentinel doctor`. Nothing is installed on this machine:
service installs go through a recording runner, alerts are dry-run."""
from __future__ import annotations

import gc
import json
import os
import time
import tomllib
from pathlib import Path

import pytest

from sentinel import cli, doctor, keystore
from sentinel import setup as SU
from sentinel.config import Config, load_config
from sentinel.db import Database

PW = "correct-horse-battery-staple"


@pytest.fixture
def folders(tmp_path: Path):
    docs = tmp_path / "Documents"
    share = tmp_path / "Shared Files"
    docs.mkdir()
    share.mkdir()
    return docs, share


def answers(tmp_path: Path, folders, **over) -> SU.Answers:
    docs, share = folders
    a = SU.Answers(config_path=str(tmp_path / "cfg" / "sentinel.toml"), client_name="Acme Dental",
                   machine_name="front-desk", protect=[str(docs), str(share)], canary_dirs=[str(share)],
                   email_to=["ops@example.invalid"], report_to=["owner@example.invalid"], install_services=False)
    for k, v in over.items():
        setattr(a, k, v)
    return a


# ---- setup -----------------------------------------------------------------------------------
def test_setup_writes_everything(tmp_path, folders):
    a = answers(tmp_path, folders)
    cfg, steps = SU.apply(a, password=PW, out=lambda m: None)
    assert all(s.ok for s in steps), steps
    assert cfg.client.name == "Acme Dental" and cfg.client.machines == ["front-desk"]
    assert cfg.reports.email_monthly and cfg.reports.email_to == ["owner@example.invalid"]
    db = Database(cfg.db_path)
    names = {r["name"]: r for r in db.query("SELECT * FROM schedules")}
    assert set(names) == {"nightly-Documents", "weekly-Documents", "nightly-Shared-Files", "weekly-Shared-Files"}
    assert names["nightly-Documents"]["profile"] == "quick" and names["weekly-Documents"]["profile"] == "full"
    assert len(db.active_canaries()) == 3 and all("Shared Files" in c["path"] for c in db.active_canaries())
    from sentinel.dashboard import auth

    assert auth.verify_password(db, PW)
    assert keystore.find_key(cfg).source == "keyring"  # conftest's in-memory keychain
    assert db.query("SELECT status FROM alert_deliveries WHERE kind='test'")  # live test ran (dry-run)


def test_setup_config_round_trips_hostile_values(tmp_path, folders):
    with pytest.raises(SU.SetupError, match="one line"):
        SU.apply(answers(tmp_path, folders, client_name='Evil\n[alerts]\nemail_transport = "smtp"'), password=None,
                 out=lambda m: None)
    a = answers(tmp_path, folders, client_name='Evil "Co" \\ <script> = "smtp" # x', plan="Pro ✓")
    cfg, _ = SU.apply(a, password=None, out=lambda m: None, test_alerts=False)
    raw = tomllib.loads(Path(a.config_path).read_text(encoding="utf-8"))
    assert raw["client"]["name"] == a.client_name and raw["alerts"]["email_transport"] == "dry-run"
    assert cfg.client.plan == "Pro ✓"


def test_setup_refuses_to_overwrite_without_force(tmp_path, folders):
    a = answers(tmp_path, folders)
    SU.apply(a, password=PW, out=lambda m: None, test_alerts=False)
    with pytest.raises(SU.SetupError, match="already exists"):
        SU.apply(a, password=PW, out=lambda m: None)
    a.client_name = "Acme Dental 2"
    cfg, steps = SU.apply(a, password=None, force=True, out=lambda m: None, test_alerts=False)
    assert cfg.client.name == "Acme Dental 2"
    assert "Acme Dental" in Path(a.config_path + ".bak").read_text(encoding="utf-8")
    assert any("already has decoy files" in s.detail for s in steps)  # re-run is safe
    assert any(s.name == "schedules" and "already present" in s.detail for s in steps)


@pytest.mark.parametrize("over,msg", [({"client_name": ""}, "client name"), ({"protect": []}, "folder"),
                                      ({"protect": ["/nope/missing"]}, "not found"),
                                      ({"email_transport": "smtp"}, "smtp_host"),
                                      ({"sms_to": ["call me"]}, "phone"), ({"quick_daily": "25:99"}, "schedule")])
def test_setup_validation(tmp_path, folders, over, msg):
    with pytest.raises(SU.SetupError, match=msg):
        SU.apply(answers(tmp_path, folders, **over), password=PW, out=lambda m: None)


def test_answers_file_refuses_secrets(tmp_path, folders):
    f = tmp_path / "a.toml"
    f.write_text('[setup]\nclient_name = "x"\nsmtp_password = "hunter2"\n')
    with pytest.raises(SU.SetupError, match="secrets never go in this file"):
        SU.load_answers(f)


def test_noninteractive_cli(tmp_path, folders, monkeypatch, capsys):
    docs, share = folders
    f = tmp_path / "answers.toml"
    f.write_text(f'[setup]\nconfig_path = "out/sentinel.toml"\nclient_name = "Acme"\nprotect = ["{docs.as_posix()}"]\n'
                 'install_services = false\n')
    monkeypatch.setenv(SU.ENV_DASHBOARD_PASSWORD, PW)
    rc = cli.main(["setup", "--non-interactive", "--answers", str(f)])
    out = capsys.readouterr().out
    assert "Health check (sentinel doctor)" in out and PW not in out
    cfg = load_config(tmp_path / "out" / "sentinel.toml")
    assert cfg.client.name == "Acme"
    assert rc == 0  # every setup step done (the doctor may still warn: services not installed)
    assert cli.main(["setup", "--answers", str(f)]) == 1  # not a terminal and not --non-interactive


def test_noninteractive_without_keychain_never_prints_a_key(tmp_path, folders, monkeypatch, capsys):
    monkeypatch.setattr(keystore, "keyring_available", lambda: False)
    a = answers(tmp_path, folders)
    _, steps = SU.apply(a, password=PW, out=print, test_alerts=False)
    key_step = next(s for s in steps if s.name == "quarantine key")
    assert not key_step.ok and "GLEYDE_QUARANTINE_KEY" in key_step.detail
    assert "gAAAA" not in capsys.readouterr().out


def test_interview_and_env_key(tmp_path, folders, monkeypatch):
    docs, share = folders
    replies = iter(["Acme Dental", "", f"{docs}, {share}", "01:15", "sat@04:00", "n", "dental", str(share), "3", "y",
                    "ops@example.invalid", "smtp", "alerts@acme.example", "smtp.example.invalid", "465",
                    "+15551230000", "+15559870000", "y", "", "y"])
    secrets = iter(["short", "long-enough-password", "long-enough-password"])
    said: list[str] = []
    p = SU.Prompter(lambda q: next(replies), lambda q: next(secrets), said.append)
    a, pw = SU.interview(p, str(tmp_path / "sentinel.toml"))
    assert pw == "long-enough-password" and a.client_name == "Acme Dental"
    assert a.protect == [str(docs.resolve()), str(share.resolve())] and a.quick_daily == "01:15"
    assert a.smtp_port == 465 and a.smtp_security == "ssl" and a.sms_transport == "twilio"
    assert a.report_to == ["ops@example.invalid"] and any("GLEYDE_SMTP_PASSWORD" in s for s in said)
    assert a.office_type == "dental" and a.canary_dirs == [str(share)]
    assert a.response_level == 3 and a.response_dry_run
    assert any("Patient Billing.xlsx" in s for s in said)  # the owner sees what the decoys will be called
    monkeypatch.setattr(keystore, "keyring_available", lambda: False)
    shown: list[str] = []
    a.install_services = False
    a.email_transport = "dry-run"  # keep the live test local
    a.sms_transport = "dry-run"
    _, steps = SU.apply(a, password=pw, out=lambda m: None, key_shown=shown.append, test_alerts=False)
    assert len(shown) == 1 and len(shown[0]) == 44
    assert any(s.name == "quarantine key" and s.ok for s in steps)
    assert shown[0] not in Path(a.config_path).read_text(encoding="utf-8")


def test_services_installed_through_the_runner(tmp_path, folders, monkeypatch):
    from sentinel import service as SV

    ran, wrote = [], []
    monkeypatch.setattr(SV, "install", lambda plan, runner=None, root=None: wrote.append(plan))
    a = answers(tmp_path, folders, install_services=True, file_watcher=True)
    _, steps = SU.apply(a, password=PW, out=lambda m: None, test_alerts=False, runner=ran.append)
    assert [p.kind for p in wrote] == ["canary", "scheduler", "files"]
    assert all(s.ok for s in steps if s.name.endswith("service"))


def test_env_instructions_per_platform():
    """The key goes to the root/Administrators-only service key file, never to a variable others can read."""
    for plat in ("windows", "macos", "linux"):
        first, warning = SU.env_instructions(platform=plat)
        assert "sentinel key install-service" in first
        assert "do not use" in warning
        assert "setx /M" not in first and "launchctl setenv" not in first and "Environment=" not in first


# ---- doctor ----------------------------------------------------------------------------------
def by_id(checks):
    return {c.id: c for c in checks}


def healthy_install(tmp_path, folders) -> tuple[Config, Database]:
    from sentinel.canary import health
    from sentinel import schedule as S

    cfg, _ = SU.apply(answers(tmp_path, folders), password=PW, out=lambda m: None)
    db = Database(cfg.db_path)
    health.beat(db, 3, "inotify", "now")
    health.beat(db, 4, "scheduler", "now", name=health.SCHEDULER)
    keystore.check_fingerprint(db, keystore.get_key(cfg).key)
    sch = S.Scheduler(cfg, db)
    del sch
    return cfg, db


def test_doctor_healthy_has_no_failures(tmp_path, folders):
    cfg, db = healthy_install(tmp_path, folders)
    checks = doctor.run(cfg, db)
    fails = [c for c in checks if c.status == doctor.FAIL]
    assert fails == [], fails
    c = by_id(checks)
    assert c["key"].status == doctor.PASS and c["database"].status == doctor.PASS
    assert c["dashboard.bind"].status == doctor.PASS and c["heartbeats"].status == doctor.PASS
    assert c["alerts.email"].status == doctor.WARN  # dry-run is a warning, not a pass


def test_doctor_on_a_broken_install(tmp_path, folders, monkeypatch):

    secret = "sk-TEST-doctor-secret-123456789"
    monkeypatch.setenv("GLEYDE_SMTP_PASSWORD", secret)
    cfg, db = healthy_install(tmp_path, folders)
    now = time.time()
    # 1. wrong key: the vault was made with another one
    db.set_setting(keystore.FINGERPRINT_SETTING, "0123456789abcdef")
    # 2. services stopped answering 2 hours ago
    db.execute("UPDATE heartbeats SET updated_epoch=?", (now - 7200,))
    # 3. the last scheduled scan failed and one schedule is overdue
    db.execute("UPDATE schedules SET next_due_epoch=? WHERE name='nightly-Documents'", (now - 7 * 86400,))
    db.execute("INSERT INTO schedule_runs(schedule_id, name, target, profile, trigger, started_at, finished_at,"
               " status, message, missed_count) VALUES (1, 'x', '/t', 'quick', 'scheduled', '2026-01-01T00:00:00',"
               " '2026-01-01T00:00:01', 'failed', 'target not found', 0)")
    # 4. the last alert failed, with the password in the server's error
    db.execute("INSERT INTO alert_deliveries(alert_id, channel, kind, transport, at, epoch, status, error)"
               f" VALUES (NULL, 'email', 'immediate', 'smtp', 'x', ?, 'failed', '535 auth failed for {secret}')",
               (now,))
    # 5. config writable by everyone, database readable by everyone
    if os.name == "posix":
        os.chmod(cfg.source_path, 0o666)
        os.chmod(cfg.db_path, 0o644)
    # 6. almost no disk, 7. a heartbeat from the future, 8. no dashboard password
    monkeypatch.setattr(doctor.shutil, "disk_usage", lambda p: type("U", (), {"free": 50 * 1024 ** 2})())
    db.execute("UPDATE heartbeats SET updated_epoch=? WHERE name='scheduler'", (now + 3 * 86400,))
    db.execute("DELETE FROM users")
    cfg.dashboard.host = "0.0.0.0"

    checks = doctor.run(cfg, db, now=now)
    c = by_id(checks)
    assert c["key"].status == doctor.FAIL and "wrong quarantine key" in c["key"].detail and c["key"].fix
    assert c["heartbeats"].status == doctor.FAIL
    assert c["service.canary"].status == doctor.FAIL and "not running" in c["service.canary"].detail
    assert c["scheduler.last_run"].status == doctor.FAIL and "overdue" in c["scheduler.last_run"].detail
    assert c["alerts.last"].status == doctor.FAIL and secret not in c["alerts.last"].detail
    assert c["disk"].status == doctor.FAIL and c["clock"].status == doctor.WARN
    assert c["dashboard.bind"].status == doctor.FAIL and c["dashboard.password"].status == doctor.WARN
    if os.name == "posix":
        assert c["permissions"].status == doctor.FAIL and "chmod 644" in c["permissions"].fix
    for chk in checks:
        assert chk.status == doctor.PASS or chk.fix, f"{chk.id} has no fix"
    blob = json.dumps(doctor.as_json(checks))
    assert secret not in blob and doctor.as_json(checks)["status"] == doctor.FAIL


def test_doctor_detects_a_corrupt_database(tmp_path, folders):
    cfg, db = healthy_install(tmp_path, folders)
    for i in range(300):
        db.execute("INSERT INTO settings(key, value) VALUES (?, ?)", (f"pad{i}", "x" * 500))
    db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    db._conn.close()  # type: ignore[attr-defined]
    raw = bytearray(cfg.db_path.read_bytes())
    page = 4096
    assert len(raw) > page * 6
    for off in range(page * 3 + 100, page * 5, 7):
        raw[off] = 0x5A
    cfg.db_path.write_bytes(bytes(raw))
    gc.collect()  # close connections other objects left open (Windows locks open files)
    for name in ("sentinel.db-wal", "sentinel.db-shm"):
        try:
            (cfg.data_dir / name).unlink(missing_ok=True)
        except PermissionError:  # still open elsewhere on Windows; the WAL is empty after TRUNCATE
            pass
    try:
        bad = Database(cfg.db_path)
    except Exception:  # noqa: BLE001 - so broken it cannot even open
        pytest.fail("the damaged database should still open; integrity_check must find the damage")
    c = by_id(doctor.run(cfg, bad))
    assert c["database"].status == doctor.FAIL


def test_doctor_when_the_database_cannot_open(cfg, monkeypatch):
    def nope(path):
        raise RuntimeError("file is not a database")

    monkeypatch.setattr(doctor, "Database", nope)
    checks = doctor.run(cfg)
    c = by_id(checks)
    assert c["database"].status == doctor.FAIL and "file is not a database" in c["database"].detail
    assert c["disk"].status in (doctor.PASS, doctor.WARN)  # the checks that need no database still run


def test_doctor_check_that_crashes_is_a_fail_not_a_crash(cfg, db, monkeypatch):
    def boom(*a):
        raise RuntimeError("kaboom")

    monkeypatch.setattr(doctor, "CHECKS", [boom, doctor.check_disk])
    checks = doctor.run(cfg, db)
    assert checks[0].status == doctor.FAIL and "kaboom" in checks[0].detail and checks[1].id == "disk"


def test_doctor_cli_json_and_exit_code(tmp_path, folders, monkeypatch, capsys):
    cfg, db = healthy_install(tmp_path, folders)
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    rc = cli.main(["doctor", "--json"])
    data = json.loads(capsys.readouterr().out)
    assert data["schema"] == 1 and {c["status"] for c in data["checks"]} <= {"PASS", "WARN", "FAIL"}
    assert rc == (1 if data["counts"]["FAIL"] else 0)
    assert cli.main(["doctor"]) == rc
    text = capsys.readouterr().out
    assert "passed" in text and "\033[" not in text  # no colour codes when not a terminal


def test_doctor_explains_a_missing_config_instead_of_crashing(tmp_path, monkeypatch, capsys):
    # Right after the installer runs, GLEYDE_SENTINEL_CONFIG names a file setup has not written yet.
    monkeypatch.setenv("GLEYDE_SENTINEL_CONFIG", str(tmp_path / "state" / "sentinel.toml"))
    rc = cli.main(["doctor", "--json"])
    data = json.loads(capsys.readouterr().out)
    assert rc == 1 and data["ok"] is False
    (only,) = data["checks"]
    assert only["id"] == "config" and only["status"] == "FAIL" and "sentinel setup" in only["fix"]
    assert not (tmp_path / "state").exists()  # doctor creates nothing


def test_doctor_explains_a_broken_config(tmp_path, capsys):
    bad = tmp_path / "sentinel.toml"
    bad.write_text("[client\nname = 'x'\n")
    assert cli.main(["--config", str(bad), "doctor"]) == 1
    out = capsys.readouterr().out
    assert "FAIL" in out and "valid TOML" in out
