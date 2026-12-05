from __future__ import annotations

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sentinel import cli
from sentinel.config import Config, load_config
from sentinel.dashboard import auth
from sentinel.dashboard.app import create_app
from tests.test_dashboard import PASSWORD, csrf_from, login

LOCAL = "http://127.0.0.1"


@pytest.fixture
def app(cfg: Config, db):
    return create_app(cfg, db)


@pytest.fixture
def anon(app) -> TestClient:
    return TestClient(app, base_url=LOCAL)


@pytest.fixture
def client(app, cfg, db) -> TestClient:
    return login(TestClient(app, base_url=LOCAL), cfg, db)


# ---- Host header / DNS rebinding -----------------------------------------------
@pytest.mark.parametrize("host", ["evil.example", "evil.example:8765", "127.0.0.1.evil.example",
                                  "[::1]:8765", "0.0.0.0:8765", "localhost:abc", ""])
def test_foreign_host_header_rejected(anon, host):
    r = anon.get("/login", headers={"host": host})
    assert r.status_code == 400


@pytest.mark.parametrize("host", ["127.0.0.1", "127.0.0.1:8765", "localhost", "LOCALHOST:8765"])
def test_local_host_header_accepted(anon, host):
    assert anon.get("/login", headers={"host": host}).status_code == 200


def test_rebinding_blocked_even_with_valid_session(client):
    assert client.get("/").status_code == 200
    assert client.get("/", headers={"host": "attacker.example:8765"}).status_code == 400


# ---- login required ---------------------------------------------------------------
@pytest.mark.parametrize("url", ["/", "/scans", "/quarantine", "/canary", "/intel", "/export/canary.pdf"])
def test_pages_require_login(anon, url):
    r = anon.get(url, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("/login?next=")


def test_password_stored_as_argon2_hash(cfg, db):
    auth.set_password(db, PASSWORD)
    stored = db.query_one("SELECT password_hash FROM users WHERE username='admin'")["password_hash"]
    assert stored.startswith("$argon2id$") and PASSWORD not in stored
    assert auth.verify_password(db, PASSWORD) and not auth.verify_password(db, PASSWORD + "x")


def test_short_password_rejected(db):
    with pytest.raises(auth.PasswordPolicyError):
        auth.set_password(db, "short")


def test_login_without_password_set(anon):
    page = anon.get("/login")
    assert "--set-password" in page.text
    r = anon.post("/login", data={"password": "anything-long-enough", "csrf_token": "x"})
    assert r.status_code == 403  # CSRF fails first (no matching cookie)


def test_wrong_password(anon, db):
    auth.set_password(db, PASSWORD)
    page = anon.get("/login")
    r = anon.post("/login", data={"password": "nope nope nope", "csrf_token": csrf_from(page.text)})
    assert r.status_code == 401 and "Wrong user name or password" in r.text
    assert auth.SESSION_COOKIE not in r.cookies


def test_session_cookie_flags(anon, db):
    auth.set_password(db, PASSWORD)
    page = anon.get("/login")
    r = anon.post("/login", data={"password": PASSWORD, "csrf_token": csrf_from(page.text)},
                  follow_redirects=False)
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    token = r.cookies[auth.SESSION_COOKIE]
    row = db.query_one("SELECT * FROM sessions")
    assert row["token_hash"] != token  # only a hash is stored


def test_lockout_after_repeated_failures(anon, db):
    auth.set_password(db, PASSWORD)
    for _ in range(5):
        page = anon.get("/login")
        anon.post("/login", data={"password": "wrong wrong wrong", "csrf_token": csrf_from(page.text)})
    page = anon.get("/login")
    r = anon.post("/login", data={"password": PASSWORD, "csrf_token": csrf_from(page.text)})
    assert r.status_code == 429 and "Too many" in r.text


def test_open_redirect_blocked(anon, db):
    auth.set_password(db, PASSWORD)
    for bad in ("//evil.example/", "https://evil.example/", "/\\evil.example"):
        page = anon.get("/login")
        r = anon.post("/login", data={"password": PASSWORD, "csrf_token": csrf_from(page.text), "next": bad},
                      follow_redirects=False)
        assert r.headers["location"] == "/"
        anon.cookies.clear()
    page = anon.get("/login?next=/canary")
    r = anon.post("/login", data={"password": PASSWORD, "csrf_token": csrf_from(page.text), "next": "/canary"},
                  follow_redirects=False)
    assert r.headers["location"] == "/canary"


def test_session_expiry(client, db):
    db.execute("UPDATE sessions SET expires_epoch=?", (time.time() - 1,))
    assert client.get("/", follow_redirects=False).status_code == 303


def test_new_password_signs_everyone_out(client, db):
    auth.set_password(db, "another long password")
    assert client.get("/", follow_redirects=False).status_code == 303


# ---- CSRF ----------------------------------------------------------------------
def test_login_requires_csrf(anon, db):
    auth.set_password(db, PASSWORD)
    anon.get("/login")
    r = anon.post("/login", data={"password": PASSWORD})
    assert r.status_code == 403
    r = anon.post("/login", data={"password": PASSWORD, "csrf_token": "forged"})
    assert r.status_code == 403


def test_logout_requires_csrf(client):
    assert client.post("/logout", follow_redirects=False).status_code == 403
    assert client.post("/logout", data={"csrf_token": "forged"}).status_code == 403
    assert client.get("/").status_code == 200  # still logged in
    token = csrf_from(client.get("/").text)
    assert client.post("/logout", data={"csrf_token": token}, follow_redirects=False).status_code == 303
    assert client.get("/", follow_redirects=False).status_code == 303


def test_csrf_header_accepted(client):
    token = csrf_from(client.get("/").text)
    r = client.post("/logout", headers={"x-csrf-token": token}, follow_redirects=False)
    assert r.status_code == 303


def test_cross_origin_post_refused_even_with_token(client):
    token = csrf_from(client.get("/").text)
    r = client.post("/logout", data={"csrf_token": token}, headers={"origin": "https://evil.example"})
    assert r.status_code == 403


def test_every_post_route_is_csrf_protected(app, client):
    """Guard against future POST routes forgetting CSRF: it is a global dependency."""
    post_routes = [r.path for r in app.routes if "POST" in getattr(r, "methods", set())]
    assert post_routes  # login, logout
    for path in post_routes:
        assert client.post(path, data={}).status_code == 403, path


# ---- headers / binding -----------------------------------------------------------
def test_security_headers(client):
    h = client.get("/").headers
    assert "frame-ancestors 'none'" in h["content-security-policy"]
    assert h["x-frame-options"] == "DENY" and h["x-content-type-options"] == "nosniff"
    assert h["cache-control"] == "no-store"


def test_config_refuses_non_loopback_host(tmp_path: Path):
    f = tmp_path / "sentinel.toml"
    f.write_text('[dashboard]\nhost = "0.0.0.0"\n')
    with pytest.raises(ValueError, match="127.0.0.1"):
        load_config(f)


def test_cli_has_no_host_option():
    with pytest.raises(SystemExit):
        cli.build_parser().parse_args(["dashboard", "--host", "0.0.0.0"])


def test_cli_first_run_needs_terminal(cfg, monkeypatch, capsys):
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    monkeypatch.setattr("sys.stdin.isatty", lambda: False)
    assert cli.main(["dashboard"]) == cli.EXIT_ERROR
    assert "--set-password" in capsys.readouterr().err


def test_cli_set_password(cfg, db, monkeypatch):
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    monkeypatch.setattr("sys.stdin.isatty", lambda: True)
    answers = iter(["short", "a much longer password", "a much longer password"])
    monkeypatch.setattr("getpass.getpass", lambda prompt="": next(answers))
    assert cli.main(["dashboard", "--set-password"]) == 0
    assert auth.verify_password(db, "a much longer password")
