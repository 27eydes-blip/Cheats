"""Phase 3C item 2: tamper-evident audit log, config integrity, user accounts with roles,
TOTP two-factor login, recovery codes and a login lockout that survives restarts."""
from __future__ import annotations

import json
import re
import time

import pytest
from fastapi.testclient import TestClient

from sentinel import audit, cli, doctor, totp
from sentinel import config_integrity as CI
from sentinel import fleet_server as FS
from sentinel.alerts.engine import AlertEngine, ack_alerts
from sentinel.alerts.sources import audit_chain, config_changed
from sentinel.config import Config, load_config
from sentinel.dashboard import auth
from sentinel.dashboard.app import create_app
from sentinel.db import Database

ADMIN_PW = "admin password long enough"  # pragma: allowlist secret - test only
READER_PW = "reader password long enough"  # pragma: allowlist secret - test only


# ---- audit chain ---------------------------------------------------------------------------------
def filled(db: Database, n: int = 6) -> None:
    for i in range(n):
        audit.record(db, "alert", "system", id=i, title=f"alert {i}")


def test_chain_verifies_and_records_events(db: Database):
    filled(db)
    v = audit.verify(db)
    assert v.ok and v.entries == 6 and v.head_id == 6
    assert (db.path.parent / audit.KEY_FILE).stat().st_size == 32
    assert db.query_one("SELECT COUNT(*) n FROM settings WHERE value LIKE '%local.key%'")["n"] == 0


def test_tamper_edit_detected(db: Database):
    filled(db)
    db.execute("UPDATE audit_log SET detail=? WHERE id=3", (json.dumps({"id": 2, "title": "nothing to see"}),))
    v = audit.verify(db)
    assert not v.ok and v.first_bad == 3 and "changed" in v.problems[0]


def test_tamper_edit_with_recomputed_plain_hash_detected(db: Database):
    """Someone who can edit the database but not read local.key cannot repair the chain."""
    import hashlib

    filled(db)
    r = db.query_one("SELECT * FROM audit_log WHERE id=6")
    fake = hashlib.sha256((r["prev"] + "edited").encode()).hexdigest()
    db.execute("UPDATE audit_log SET actor='intruder', hash=? WHERE id=6", (fake,))
    assert not audit.verify(db).ok


def test_tamper_delete_detected(db: Database):
    filled(db)
    db.execute("DELETE FROM audit_log WHERE id=4")
    v = audit.verify(db)
    assert not v.ok and any("missing" in p for p in v.problems)


def test_tamper_reorder_detected(db: Database):
    filled(db)
    a = db.query_one("SELECT * FROM audit_log WHERE id=2")
    b = db.query_one("SELECT * FROM audit_log WHERE id=5")
    for src, dst in ((a, 5), (b, 2)):  # swap the contents of two entries, hashes included
        db.execute("UPDATE audit_log SET ts=?, event=?, actor=?, detail=?, prev=?, hash=? WHERE id=?",
                   (src["ts"], src["event"], src["actor"], src["detail"], src["prev"], src["hash"], dst))
    v = audit.verify(db)
    assert not v.ok and v.first_bad == 2


def test_tamper_truncate_detected(db: Database):
    filled(db)
    db.execute("DELETE FROM audit_log WHERE id>=5")
    v = audit.verify(db)
    assert not v.ok and any("truncated" in p for p in v.problems)


def test_tamper_wipe_and_anchor_removal_detected(db: Database):
    filled(db)
    db.execute("DELETE FROM audit_log")
    assert not audit.verify(db).ok  # anchor still says 6 entries existed
    filled(db, 2)  # someone writes a fresh chain...
    (db.path.parent / audit.HEAD_FILE).unlink()  # ...and deletes the anchor
    v = audit.verify(db)
    assert not v.ok and any("anchor" in p for p in v.problems)


def test_tamper_head_anchor_edit_detected(db: Database):
    filled(db)
    p = db.path.parent / audit.HEAD_FILE
    d = json.loads(p.read_text())
    d["id"] = 3
    p.write_text(json.dumps(d))
    assert not audit.verify(db).ok


def test_missing_key_reported(db: Database):
    filled(db)
    (db.path.parent / audit.KEY_FILE).unlink()
    v = audit.verify(db)
    assert not v.ok and "key" in v.problems[0]


def test_concurrent_writers_keep_one_chain(cfg: Config):
    """Two connections (two processes in production) appending at once still give one valid chain."""
    import threading

    a, b = Database(cfg.db_path), Database(cfg.db_path)

    def write(d: Database, tag: str) -> None:
        for i in range(25):
            audit.append(d, "alert", tag, {"i": i})

    ts = [threading.Thread(target=write, args=(d, t)) for d, t in ((a, "a"), (b, "b"))]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    v = audit.verify(a)
    assert v.ok and v.entries == 50, v.problems


def test_secrets_are_redacted_in_audit(db: Database, monkeypatch):
    monkeypatch.setenv("GLEYDE_SMTP_PASSWORD", "sk-TEST-audit-secret-1234567")
    audit.record(db, "alert", "system", detail="password is sk-TEST-audit-secret-1234567")
    assert "sk-TEST-audit-secret" not in json.dumps(audit.recent(db))


def test_broken_chain_is_a_critical_alert_and_doctor_fail(cfg: Config, db: Database):
    filled(db)
    assert audit_chain(cfg, db, time.time()) == []
    assert next(c for c in doctor.run(cfg, db) if c.id == "audit").status == doctor.PASS
    db.execute("UPDATE audit_log SET actor='x' WHERE id=2")
    out = audit_chain(cfg, db, time.time())
    assert out and out[0].source == "audit_broken"
    eng = AlertEngine(cfg, db, transports={})
    row, new = eng.raise_alert(out[0])
    assert new and row["severity"] == "critical"
    assert next(c for c in doctor.run(cfg, db) if c.id == "audit").status == doctor.FAIL
    assert audit_chain(cfg, db, time.time()) == []  # not raised again until the reminder interval


def test_cli_audit_verify(cfg: Config, db: Database, capsys, monkeypatch):
    filled(db)
    monkeypatch.setattr(cli, "load_config", lambda _p: cfg)
    assert cli.main(["audit", "verify"]) == 0
    db.execute("DELETE FROM audit_log WHERE id=3")
    assert cli.main(["audit", "verify", "--json"]) == 1
    assert json.loads(capsys.readouterr().out.split("\n", 1)[1])["ok"] is False


def test_events_are_audited(cfg: Config, db: Database, samples, monkeypatch):
    from cryptography.fernet import Fernet

    from sentinel.alerts.engine import AlertInput
    from sentinel.core import run_scan
    from sentinel.quarantine.vault import QuarantineVault

    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", Fernet.generate_key().decode())
    run_scan(cfg, db, samples["eicar.com"].parent)
    qid = db.query_one("SELECT id FROM quarantine")["id"]
    QuarantineVault(cfg, db).restore(qid, actor="tester")
    eng = AlertEngine(cfg, db, transports={})
    row, _ = eng.raise_alert(AlertInput("quarantine", "x", "t", []))
    ack_alerts(db, [row["id"]], "tester")
    events = [r["event"] for r in audit.recent(db, 500)]
    for e in ("quarantine", "restore", "alert", "ack"):
        assert e in events, e
    assert audit.verify(db).ok


# ---- config integrity --------------------------------------------------------------------------------
@pytest.fixture
def filecfg(tmp_path):
    p = tmp_path / "sentinel.toml"
    p.write_text(f'data_dir = "{(tmp_path / "state").as_posix()}"\n[scanner]\nodd_locations = []\n', encoding="utf-8")
    c = load_config(p)
    c.ensure_dirs()
    return c


def test_config_change_detected_and_accepted(filecfg: Config):
    db = Database(filecfg.db_path)
    assert CI.check(filecfg, db).status == CI.UNSET
    assert config_changed(filecfg, db, time.time()) == []  # first use: adopted and audited
    assert CI.check(filecfg, db).status == CI.OK
    with open(filecfg.source_path, "a", encoding="utf-8") as fh:
        fh.write("[quarantine]\nauto_quarantine = false\n")
    st = CI.check(filecfg, db)
    assert st.status == CI.CHANGED
    out = config_changed(filecfg, db, time.time())
    assert out and out[0].source == "config_changed"
    assert next(c for c in doctor.run(filecfg, db) if c.id == "config.integrity").status == doctor.FAIL
    CI.accept(filecfg, db, reason="test")
    assert CI.check(filecfg, db).status == CI.OK
    events = [r["event"] for r in audit.recent(db)]
    assert {"config_accept", "config_changed"} <= set(events)
    assert audit.verify(db).ok


def test_config_baseline_needs_the_key(filecfg: Config):
    """Editing the stored baseline in the database is not enough: it is keyed."""
    db = Database(filecfg.db_path)
    CI.accept(filecfg, db)
    with open(filecfg.source_path, "a", encoding="utf-8") as fh:
        fh.write("# changed\n")
    import hashlib

    d = json.loads(db.get_setting(CI.SETTING))
    d["mac"] = hashlib.sha256(filecfg.source_path.read_bytes()).hexdigest()
    db.set_setting(CI.SETTING, json.dumps(d))
    assert CI.check(filecfg, db).status == CI.CHANGED


# ---- TOTP ---------------------------------------------------------------------------------------------
def test_totp_rfc6238_vectors():
    import base64

    secret = base64.b32encode(b"12345678901234567890").decode()
    for t, code in ((59, "94287082"), (1111111109, "07081804"), (1111111111, "14050471"),
                    (1234567890, "89005924"), (2000000000, "69279037"), (20000000000, "65353130")):
        assert totp.code_at(secret, t, digits=8) == code


def test_totp_window_and_replay():
    s = totp.new_secret()
    now = 1_700_000_000
    c = totp.code_at(s, now)
    step = totp.match_step(s, c, now)
    assert step == now // 30
    assert totp.match_step(s, c, now + 30) == step  # one step of drift is fine
    assert totp.match_step(s, c, now + 120) is None
    assert totp.match_step(s, c, now, last_step=step) is None  # same code twice: refused
    assert totp.match_step(s, "abcdef", now) is None and totp.match_step(s, "12345", now) is None


# ---- accounts, roles, 2FA through the dashboard ---------------------------------------------------------
def csrf_of(html: str) -> str:
    return re.search(r'name="csrf_token" value="([^"]+)"', html).group(1)


def login(c: TestClient, user: str, pw: str, code: str = "") -> int:
    page = c.get("/login")
    r = c.post("/login", data={"username": user, "password": pw, "code": code, "csrf_token": csrf_of(page.text)},
               follow_redirects=False)
    return r.status_code


@pytest.fixture
def app_db(cfg: Config, db: Database):
    auth.set_password(db, ADMIN_PW)
    auth.add_user(db, "reader", READER_PW, "readonly")
    return create_app(cfg, db), db


def enroll(db: Database, user: str, now: float) -> tuple[str, list[str]]:
    secret, uri = auth.totp_begin(db, user)
    assert uri.startswith("otpauth://totp/") and secret in uri
    stored = db.query_one("SELECT totp_secret FROM users WHERE username=?", (user,))["totp_secret"]
    assert secret not in stored  # encrypted at rest
    codes = auth.totp_confirm(db, user, totp.code_at(secret, now), now=now)
    return secret, codes


def test_two_factor_success_and_failure(app_db):
    app, db = app_db
    secret, _ = enroll(db, "admin", time.time() - 60)
    c = TestClient(app, base_url="http://127.0.0.1")
    assert login(c, "admin", ADMIN_PW) == 401  # password alone is not enough
    assert login(c, "admin", ADMIN_PW, "000000" if totp.code_at(secret, time.time()) != "000000" else "111111") == 401
    assert login(c, "admin", "wrong password here", totp.code_at(secret, time.time())) == 401
    used = totp.code_at(secret, time.time())
    assert login(c, "admin", ADMIN_PW, used) == 303
    assert c.get("/", follow_redirects=False).status_code == 200
    # the same code cannot be used again (replay). Reuse the exact code: a fresh code_at() could fall in the
    # next 30-second step on a slow runner and be a new, valid code (seen on a Windows runner).
    c2 = TestClient(app, base_url="http://127.0.0.1")
    assert login(c2, "admin", ADMIN_PW, used) == 401
    events = [r["event"] for r in audit.recent(db, 100)]
    assert "login" in events and "login_failed" in events and "totp_enroll" in events


def test_recovery_codes_single_use_and_hashed(app_db):
    app, db = app_db
    _, codes = enroll(db, "admin", time.time())
    assert len(codes) == auth.RECOVERY_CODES and len(set(codes)) == len(codes)
    stored = [r["code_hash"] for r in db.query("SELECT code_hash FROM recovery_codes")]
    assert not any(c.replace("-", "") in "".join(stored) for c in codes)
    c = TestClient(app, base_url="http://127.0.0.1")
    assert login(c, "admin", ADMIN_PW, codes[0].lower()) == 303  # case and dash do not matter
    c2 = TestClient(app, base_url="http://127.0.0.1")
    assert login(c2, "admin", ADMIN_PW, codes[0]) == 401  # single use
    assert auth.recovery_codes_left(db, "admin") == auth.RECOVERY_CODES - 1
    assert "recovery_code_used" in [r["event"] for r in audit.recent(db)]


def test_unknown_user_and_wrong_password_look_the_same(app_db):
    app, _ = app_db
    c = TestClient(app, base_url="http://127.0.0.1")
    page = c.get("/login")
    a = c.post("/login", data={"username": "nobody", "password": ADMIN_PW, "csrf_token": csrf_of(page.text)})
    page = c.get("/login")
    b = c.post("/login", data={"username": "admin", "password": "not the password", "csrf_token": csrf_of(page.text)})
    assert a.status_code == b.status_code == 401
    assert "Wrong user name or password." in a.text and "Wrong user name or password." in b.text


def post_routes(app) -> list[str]:
    out = []
    for r in app.routes:
        if "POST" in getattr(r, "methods", set()) and r.path not in ("/login", "/logout"):
            out.append(re.sub(r"\{[^}]+\}", "1", r.path))
    return out


def test_readonly_role_refused_on_every_post_route(app_db):
    app, db = app_db
    routes = post_routes(app)
    assert len(routes) >= 5  # every POST route the dashboard has, found from the app itself
    reader = TestClient(app, base_url="http://127.0.0.1")
    assert login(reader, "reader", READER_PW) == 303
    assert reader.get("/alerts").status_code == 200  # read-only can read
    csrf = auth.get_session(db, reader.cookies.get(auth.SESSION_COOKIE)).csrf
    for path in routes:
        r = reader.post(path, data={"csrf_token": csrf, "domain": "example.com"}, follow_redirects=False)
        assert r.status_code == 403 and "read-only" in r.text, (path, r.status_code)
    admin = TestClient(app, base_url="http://127.0.0.1")
    assert login(admin, "admin", ADMIN_PW) == 303
    csrf = auth.get_session(db, admin.cookies.get(auth.SESSION_COOKIE)).csrf
    for path in routes:
        r = admin.post(path, data={"csrf_token": csrf, "domain": "example.com"}, follow_redirects=False)
        assert r.status_code != 403, (path, r.status_code, r.text[:100])


def test_readonly_role_on_fleet_server(cfg: Config):
    fdb = FS.fleet_db(cfg)
    auth.set_password(fdb, ADMIN_PW)
    auth.add_user(fdb, "reader", READER_PW, "readonly")
    app = FS.create_fleet_app(cfg, fdb, engine=None, secret_for=lambda _c: None)
    c = TestClient(app, base_url="http://127.0.0.1")
    assert login(c, "reader", READER_PW) == 303
    assert c.get("/").status_code == 200
    csrf = auth.get_session(fdb, c.cookies.get(auth.SESSION_COOKIE)).csrf
    for path in post_routes(app):
        if path == FS.CHECKIN_PATH:
            continue  # HMAC-authenticated machine endpoint, no session
        assert c.post(path, data={"csrf_token": csrf}).status_code == 403


def test_lockout_persists_across_restart(cfg: Config, db: Database):
    auth.set_password(db, ADMIN_PW)
    c = TestClient(create_app(cfg, db), base_url="http://127.0.0.1")
    for _ in range(5):
        assert login(c, "admin", "wrong wrong wrong wrong") == 401
    assert login(c, "admin", ADMIN_PW) == 429
    restarted = TestClient(create_app(cfg, Database(cfg.db_path)), base_url="http://127.0.0.1")  # new process
    assert login(restarted, "admin", ADMIN_PW) == 429


def test_lockout_bounded_under_clock_jumps(db: Database):
    t = [1_000_000.0]
    th = auth.LoginThrottle(db=db, clock=lambda: t[0], max_lockout=600)
    for _ in range(5):
        th.failure()
    assert 29 <= th.locked_for() <= 30
    t[0] -= 86400 * 365  # clock jumps back a year: still at most max_lockout
    assert th.locked_for() <= 600
    t[0] += 86400 * 730  # and forward: the lockout is over
    assert th.locked_for() == 0
    db.set_setting(auth.THROTTLE_KEY, "{broken")  # a damaged state fails closed, not open
    assert th.locked_for() > 0


def test_last_admin_cannot_be_removed_or_demoted(db: Database):
    auth.set_password(db, ADMIN_PW)
    with pytest.raises(auth.UserError):
        auth.remove_user(db, "admin")
    with pytest.raises(auth.UserError):
        auth.set_role(db, "admin", "readonly")


def test_role_change_signs_user_out(app_db):
    app, db = app_db
    c = TestClient(app, base_url="http://127.0.0.1")
    assert login(c, "reader", READER_PW) == 303
    auth.set_role(db, "reader", "admin")
    assert c.get("/", follow_redirects=False).status_code == 303


def test_legacy_single_password_becomes_admin(db: Database):
    from argon2 import PasswordHasher

    db.set_setting(auth.PASSWORD_KEY, PasswordHasher().hash(ADMIN_PW))
    assert auth.has_password(db) and auth.verify_password(db, ADMIN_PW)
    assert auth.get_user(db, "admin").admin and db.get_setting(auth.PASSWORD_KEY) is None


def test_cli_users(cfg: Config, db: Database, monkeypatch, capsys):
    monkeypatch.setattr(cli, "load_config", lambda _p: cfg)
    monkeypatch.setenv("NEW_PW", READER_PW)
    assert cli.main(["users", "add", "frontdesk", "--role", "readonly", "--password-env", "NEW_PW"]) == 0
    assert auth.get_user(db, "frontdesk").role == "readonly"
    assert cli.main(["users", "add", "Bad Name!", "--password-env", "NEW_PW"]) == 1
    assert cli.main(["users", "role", "frontdesk", "admin"]) == 0
    assert cli.main(["users", "list"]) == 0
    assert "frontdesk" in capsys.readouterr().out
    assert READER_PW not in json.dumps(audit.recent(db, 100))


def test_head_anchor_survives_windows_sharing_violations(db: Database, monkeypatch):
    """CI regression (Windows): replacing audit.head while another process had it open raised
    PermissionError and stopped the writer. A locked anchor now retries, then stays stale (still valid)."""
    import os as _os

    real = _os.replace
    calls = {"n": 0}

    def flaky(src, dst):
        calls["n"] += 1
        if calls["n"] % 3:  # two failures, then success
            raise PermissionError(13, "Access is denied")
        return real(src, dst)

    monkeypatch.setattr(audit.time, "sleep", lambda s: None)
    monkeypatch.setattr(audit.os, "replace", flaky)
    for i in range(5):
        audit.append(db, "alert", "t", {"i": i})
    assert audit.read_head(db)["id"] == 5 and audit.verify(db).ok

    monkeypatch.setattr(audit.os, "replace", lambda s, d: (_ for _ in ()).throw(PermissionError(13, "denied")))
    assert audit.append(db, "alert", "t", {}) == 6  # the entry is written; the anchor stays at #5
    v = audit.verify(db)
    assert v.ok and v.entries == 6 and audit.read_head(db)["id"] == 5
    assert not [p for p in db.path.parent.iterdir() if p.name.startswith(".audit-head-")]  # no temp left
