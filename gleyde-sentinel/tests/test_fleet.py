"""Phase 3B item 4: fleet check-in and the fleet server. All network calls are mocked: the
sender's post function is replaced, and the server runs in-process (TestClient)."""
from __future__ import annotations

import json
import re
import time

import pytest
from fastapi.testclient import TestClient

from sentinel import cli
from sentinel import fleet as F
from sentinel import fleet_server as FS
from sentinel.alerts.engine import AlertEngine
from sentinel.config import Config, load_config
from sentinel.dashboard import auth
from sentinel.db import Database

SECRET = "s" * 20 + "-fleet-test-secret-0123456789"
CID = "acme-dental"
PASSWORD = "correct horse battery"


def secret_for(cid: str) -> str | None:
    return SECRET if cid == CID else None


@pytest.fixture
def fcfg(cfg: Config) -> Config:
    cfg.client.name = "Acme Dental"
    cfg.client.machines = ["FRONTDESK-1"]
    cfg.fleet.enabled = True
    cfg.fleet.url = "https://fleet.example.invalid/api/checkin"
    cfg.ensure_dirs()
    return cfg


class Clock:
    def __init__(self) -> None:
        self.t = time.time()

    def __call__(self) -> float:
        return self.t


class FakeEngine:
    def __init__(self) -> None:
        self.raised = []

    def raise_alert(self, inp, result=None):
        self.raised.append(inp)
        return {}, True


@pytest.fixture
def server(fcfg: Config):
    db = FS.fleet_db(fcfg)
    clock, engine = Clock(), FakeEngine()
    app = FS.create_fleet_app(fcfg, db, engine=engine, clock=clock, secret_for=secret_for)
    client = TestClient(app, base_url="http://127.0.0.1")
    client.db, client.clock, client.engine = db, clock, engine  # type: ignore[attr-defined]
    return client


def payload(**over):
    p = {"version": "0.1.0", "ok": True, "watchers": {"canary": "up", "file_watcher": "not_deployed",
                                                     "scheduler": "up"},
         "last_scan": {"finished_at": "2026-12-05T01:00:00+00:00", "complete": True, "files_scanned": 100,
                       "files_flagged": 2, "files_quarantined": 1, "errors": 0},
         "open_alerts": {"count": 1, "by_severity": {"high": 1}}, "key": {"state": "ok", "source": "keychain"},
         "ruleset": {"version": "2026-11-30", "rules": 1234},
         "doctor": {"counts": {"PASS": 15, "WARN": 2, "FAIL": 0}, "fail": [], "warn": ["alerts.sms"]}}
    p.update(over)
    return p


def post(client, body: bytes, headers: dict[str, str]):
    return client.post(FS.CHECKIN_PATH, content=body, headers=headers)


# ---- sender ------------------------------------------------------------------------------------
def test_off_by_default_and_sends_nothing(cfg: Config, db: Database, monkeypatch):
    monkeypatch.setenv(F.ENV_SECRET, SECRET)
    called = []
    assert cfg.fleet.enabled is False
    assert F.maybe_checkin(cfg, db, post=lambda *a: called.append(a) or (200, "")) is None
    assert not F.checkin(cfg, db, post=lambda *a: called.append(a) or (200, "")).ok and not called
    assert F.run_in_background(cfg, cfg.db_path) is None


@pytest.mark.parametrize("url,ok", [
    ("https://fleet.example.com/api/checkin", True),
    ("http://127.0.0.1:8790/api/checkin", True),
    ("http://localhost/api/checkin", True),
    ("http://[::1]:8790/api/checkin", True),
    ("http://fleet.example.com/api/checkin", False),
    ("http://127.0.0.1.example.com/x", False),
    ("https://user:pw@fleet.example.com/", False),
    ("ftp://fleet.example.com/", False),
    ("", False),
])
def test_https_required_except_loopback(url, ok):
    assert (F.url_problem(url) is None) == ok


def test_config_refuses_plain_http_and_secrets(tmp_path):
    p = tmp_path / "sentinel.toml"
    p.write_text('[fleet]\nenabled = true\nurl = "http://fleet.example.com/api/checkin"\n')
    with pytest.raises(ValueError, match="https"):
        load_config(p)
    p.write_text('[fleet]\nsecret = "abc"\n')
    with pytest.raises(ValueError, match="environment"):
        load_config(p)
    p.write_text('[fleet_server]\nhost = "0.0.0.0"\n')
    with pytest.raises(ValueError, match="tls_certfile"):
        load_config(p)


def test_payload_carries_no_paths_names_or_contents(fcfg: Config, db: Database):
    secret_path = "/home/jane/Patients/Smith, John - x-ray.pdf"
    sid = db.start_scan(secret_path)
    db.add_scan_result(sid, secret_path, "ab" * 32, 10, 90, ["double extension"], note="quarantined")
    db.finish_scan(sid, 10, 1, 1, 0)
    AlertEngine(fcfg, db, transports={}).raise_alert(
        __import__("sentinel.alerts.engine", fromlist=["AlertInput"]).AlertInput(
            "quarantine", secret_path, f"Quarantined {secret_path}", [f"path: {secret_path}"]))
    p = F.build_payload(fcfg, db)
    text = json.dumps(p)
    for leak in ("/home", "jane", "Patients", "Smith", "x-ray", "pdf", str(fcfg.data_dir)):
        assert leak not in text, leak
    assert p["last_scan"]["files_quarantined"] == 1 and p["open_alerts"]["count"] >= 1
    assert set(p) == {"version", "ok", "watchers", "last_scan", "open_alerts", "key", "ruleset", "doctor", "audit"}


def test_sender_and_server_agree_end_to_end(fcfg: Config, db: Database, server, monkeypatch):
    monkeypatch.setenv(F.ENV_SECRET, SECRET)
    fcfg.fleet.client_id = CID
    sent = []

    def via_testclient(url, body, headers, timeout):
        sent.append((url, body, headers))
        r = post(server, body, headers)
        return r.status_code, r.text

    res = F.checkin(fcfg, db, post=via_testclient)
    assert res.ok, res.message
    url, body, headers = sent[0]
    assert url == fcfg.fleet.url and SECRET not in body.decode() and SECRET not in json.dumps(headers)
    [row] = FS.machines(server.db, time.time(), 45)
    assert (row["client_id"], row["machine"]) == (CID, "FRONTDESK-1") and not row["stale"]
    # the outcome is recorded for doctor, without the secret
    last = F.last_checkin(db)
    assert last["ok"] and SECRET not in json.dumps(last)
    # not due again until one interval has passed
    assert F.maybe_checkin(fcfg, db, post=via_testclient) is None
    server.clock.t = time.time() + 16 * 60
    assert F.maybe_checkin(fcfg, db, post=via_testclient, now=server.clock.t).ok


def test_sender_records_failures_redacted(fcfg: Config, db: Database, monkeypatch):
    monkeypatch.setenv(F.ENV_SECRET, SECRET)

    def boom(url, body, headers, timeout):
        raise OSError(f"connection refused (token={SECRET})")

    res = F.checkin(fcfg, db, post=boom)
    assert not res.ok and SECRET not in res.message
    assert SECRET not in (db.get_setting(F.LAST_SETTING) or "")
    monkeypatch.delenv(F.ENV_SECRET)
    assert "not set" in F.checkin(fcfg, db, post=boom).message
    monkeypatch.setenv(F.ENV_SECRET, "short")
    assert "too short" in F.checkin(fcfg, db, post=boom).message


# ---- server: verification ----------------------------------------------------------------------
def signed(clock_t: float, cid: str = CID, secret: str = SECRET, machine: str = "PC-1", nonce=None, **over):
    return F.sign(secret, cid, machine, over.pop("p", payload()), now=clock_t, nonce=nonce)


def test_good_checkin_is_stored(server):
    body, h = signed(server.clock.t)
    r = post(server, body, h)
    assert r.status_code == 200 and r.json() == {"ok": True}
    [row] = FS.machines(server.db, server.clock.t, 45)
    assert row["payload"]["key"] == {"state": "ok", "source": "keychain"}


def test_bad_signature_and_unknown_client_look_the_same(server):
    body, h = signed(server.clock.t)
    tampered = body.replace(b'"files_quarantined":1', b'"files_quarantined":0')
    assert tampered != body
    r1 = post(server, tampered, h)
    r2 = post(server, *signed(server.clock.t, secret="w" * 40))
    r3 = post(server, *signed(server.clock.t, cid="someone-else"))
    r4 = post(server, body, {**h, F.SIG_HEADER: ""})
    for r in (r1, r2, r3, r4):
        assert r.status_code == 401 and r.json()["error"] == "signature check failed"
    assert FS.machines(server.db, server.clock.t, 45) == []


def test_bad_client_header(server):
    body, h = signed(server.clock.t)
    for bad in ("", "../etc", "A" * 50, "acme dental", "acme\ndental"):
        r = post(server, body, {**h, F.CLIENT_HEADER: bad})
        assert r.status_code in (400, 401)
    # the header must match the client id inside the signed body
    body2, h2 = signed(server.clock.t)
    msg = json.loads(body2)
    msg["client_id"] = "other"
    forged = json.dumps(msg).encode()
    assert post(server, forged, {**h2, F.SIG_HEADER: F.signature(SECRET, forged)}).status_code == 400


def test_replay_is_refused(server):
    body, h = signed(server.clock.t)
    assert post(server, body, h).status_code == 200
    r = post(server, body, h)
    assert r.status_code == 409 and "replay" in r.json()["error"]


@pytest.mark.parametrize("offset", [-301, 301, -86400, 10**9])
def test_clock_skew_is_refused(server, offset):
    r = post(server, *signed(server.clock.t + offset))
    assert r.status_code == 401 and "timestamp" in r.json()["error"]


def test_clock_skew_inside_the_window_is_fine(server):
    assert post(server, *signed(server.clock.t - 299)).status_code == 200
    assert post(server, *signed(server.clock.t + 299)).status_code == 200


def test_nonces_are_forgotten_only_after_the_window(server):
    body, h = signed(server.clock.t, nonce="n" * 24)
    assert post(server, body, h).status_code == 200
    server.clock.t += 2 * 300 + 1  # the old message is now outside the skew window anyway
    assert post(server, body, h).status_code == 401


def test_oversized_bodies_are_refused(server):
    big = payload(junk="x" * 20000)
    body, h = signed(server.clock.t, p=big)
    assert len(body) > 16384
    r = post(server, body, h)
    assert r.status_code == 413
    # a lying Content-Length is caught while reading (streamed in chunks)
    def chunks():
        for _ in range(40):
            yield b"x" * 1024
    r = server.post(FS.CHECKIN_PATH, content=chunks(), headers={**h})
    assert r.status_code == 413


def test_garbage_bodies(server):
    for body in (b"", b"not json", b"[]", b'{"v": 2}', "ÿ".encode("latin-1")):
        h = {F.CLIENT_HEADER: CID, F.SIG_HEADER: F.signature(SECRET, body)}
        assert post(server, body, h).status_code == 400


HOSTILE = "<script>alert(1)</script>\u202e\x00\x1b[31m" + "A" * 500


def test_hostile_field_values_are_neutralised(server):
    hostile = payload(
        version=HOSTILE, ok="yes", watchers={"canary": HOSTILE, "evil": "up"}, extra={"x": HOSTILE},
        last_scan={"finished_at": HOSTILE, "files_scanned": -5, "files_flagged": 10**15, "complete": "true",
                   "target": "/home/jane/secret.pdf"},
        open_alerts={"count": "many", "by_severity": {"critical": HOSTILE}},
        key={"state": HOSTILE, "source": HOSTILE}, ruleset={"version": HOSTILE, "rules": [1, 2]},
        doctor={"counts": {"FAIL": True}, "fail": [HOSTILE, {"a": 1}, "key"], "warn": "x"})
    body, h = signed(server.clock.t, machine=HOSTILE, p=hostile)
    assert post(server, body, h).status_code == 200
    [row] = FS.machines(server.db, server.clock.t, 45)
    stored = json.dumps(row)
    assert "<script>" not in stored and "\u202e" not in stored and "\x1b" not in stored and "\x00" not in stored
    assert "secret.pdf" not in stored and "extra" not in row["payload"] and "evil" not in row["payload"]["watchers"]
    p = row["payload"]
    assert p["ok"] is False and p["watchers"]["canary"] == "unknown" and p["key"]["state"] == "unknown"
    assert p["last_scan"]["files_scanned"] == 0 and p["last_scan"]["files_flagged"] == 10**9
    assert p["last_scan"]["complete"] is False and p["doctor"]["fail"] == ["key"] and p["doctor"]["warn"] == []
    assert len(row["machine"]) <= 80
    login(server)
    assert "<script>alert" not in server.get("/").text
    # defence in depth: even a row that skipped the sanitiser is escaped on the page
    FS.store(server.db, CID, "<b>raw</b>", server.clock.t, {**FS.F.sanitize_payload({}), "version": "<i>v</i>"},
             server.clock.t)
    html = server.get("/").text
    assert "<b>raw</b>" not in html and "&lt;b&gt;raw&lt;/b&gt;" in html and "&lt;i&gt;v&lt;/i&gt;" in html


# ---- server: page, login, CSRF, Host -----------------------------------------------------------
def csrf_from(html: str) -> str:
    m = re.search(r'name="csrf_token" value="([^"]+)"', html)
    assert m
    return m.group(1)


def login(client) -> None:
    if not auth.has_password(client.db):
        auth.set_password(client.db, PASSWORD)
    page = client.get("/login")
    r = client.post("/login", data={"password": PASSWORD, "csrf_token": csrf_from(page.text)},
                    follow_redirects=False)
    assert r.status_code == 303


def test_fleet_page_needs_login(server):
    r = server.get("/", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/login"
    login(server)
    assert server.get("/").status_code == 200


def test_login_and_logout_need_csrf(server):
    auth.set_password(server.db, PASSWORD)
    server.get("/login")
    assert server.post("/login", data={"password": PASSWORD}, follow_redirects=False).status_code == 403
    login(server)
    assert server.post("/logout", data={}, follow_redirects=False).status_code == 403
    page = server.get("/")
    r = server.post("/logout", data={"csrf_token": csrf_from(page.text)},
                    headers={"origin": "https://evil.example"}, follow_redirects=False)
    assert r.status_code == 403


def test_host_header_is_checked(fcfg: Config, server):
    body, h = signed(server.clock.t)
    r = server.post(FS.CHECKIN_PATH, content=body, headers={**h, "host": "evil.example"})
    assert r.status_code == 400
    fcfg.fleet_server.allowed_hosts = ["fleet.example.com"]
    r = server.post(FS.CHECKIN_PATH, content=body, headers={**h, "host": "fleet.example.com"})
    assert r.status_code == 200


def test_security_headers(server):
    r = server.get("/login")
    assert r.headers["x-frame-options"] == "DENY" and "frame-ancestors 'none'" in r.headers["content-security-policy"]


# ---- stale machines ----------------------------------------------------------------------------
def test_stale_machine_turns_red_and_alerts_once(fcfg: Config, server):
    assert post(server, *signed(server.clock.t, machine="PC-1")).status_code == 200
    assert post(server, *signed(server.clock.t, machine="PC-2")).status_code == 200
    later = server.clock.t + 46 * 60
    assert post(server, *signed(later - 60, machine="PC-2")).status_code in (200, 401)  # skew vs server clock
    server.clock.t = later - 60
    assert post(server, *signed(server.clock.t, machine="PC-2")).status_code == 200
    server.clock.t = later
    newly = FS.check_stale(fcfg, server.db, server.engine, now=later)
    assert newly == [f"{CID}/PC-1"]
    assert server.engine.raised[0].source == "fleet_stale" and "PC-1" in server.engine.raised[0].title
    assert FS.check_stale(fcfg, server.db, server.engine, now=later + 600) == []  # once per silence
    login(server)
    html = server.get("/").text
    assert 'class="stale"' in html and "1 not checking in" in html
    # it comes back: the flag clears and a recovery alert goes out
    assert post(server, *signed(later, machine="PC-1")).status_code == 200
    assert server.engine.raised[-1].source == "recovered"
    assert all(not r["stale"] for r in FS.machines(server.db, later, 45))


def test_stale_alert_goes_through_the_real_engine(fcfg: Config, server):
    assert post(server, *signed(server.clock.t)).status_code == 200
    engine = AlertEngine(fcfg, server.db, transports={})
    FS.check_stale(fcfg, server.db, engine, now=server.clock.t + 3600)
    [a] = server.db.query("SELECT * FROM alerts WHERE source='fleet_stale'")
    assert a["severity"] == "high"


# ---- doctor and CLI ----------------------------------------------------------------------------
def test_doctor_reports_fleet_state(fcfg: Config, db: Database, monkeypatch):
    from sentinel import doctor

    def fleet_check():
        return next(c for c in doctor.run(fcfg, db) if c.id == "fleet")

    fcfg.fleet.enabled = False
    assert fleet_check().status == doctor.PASS
    fcfg.fleet.enabled = True
    monkeypatch.delenv(F.ENV_SECRET, raising=False)
    assert fleet_check().status == doctor.FAIL
    monkeypatch.setenv(F.ENV_SECRET, SECRET)
    assert fleet_check().status == doctor.WARN  # never sent
    F.checkin(fcfg, db, post=lambda *a: (503, "down"))
    c = fleet_check()
    assert c.status == doctor.WARN and "503" in c.detail
    F.checkin(fcfg, db, post=lambda *a: (200, "{}"))
    assert fleet_check().status == doctor.PASS


def test_cli_print_and_new_secret(fcfg: Config, monkeypatch, capsys):
    monkeypatch.setattr(cli, "load_config", lambda _: fcfg)
    assert cli.main(["fleet", "checkin", "--print"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["client_id"] == "acme-dental" and out["machine"] == "FRONTDESK-1"
    assert cli.main(["fleet", "new-secret"]) == 0
    text = capsys.readouterr().out
    assert "GLEYDE_FLEET_SECRET_ACME_DENTAL" in text
