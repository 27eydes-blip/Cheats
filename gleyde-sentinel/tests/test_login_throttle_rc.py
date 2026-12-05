"""Release-candidate security review, finding 4: the login lockout was ONE counter for everybody, and any
successful login reset it. A read-only user logging in once every 4 guesses brute-forced the admin with no
lockout (41 guesses, 0 lockouts in the PoC), and 5 failures for a name that does not exist locked the real
admin out (on the fleet server, which faces the network, from anywhere)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from sentinel.config import Config
from sentinel.dashboard import auth
from sentinel.dashboard.app import create_app
from sentinel.db import Database

ADMIN_PW = "admin password long enough"  # pragma: allowlist secret - test only
READER_PW = "reader password long enough"  # pragma: allowlist secret - test only


def login(c: TestClient, user: str, pw: str) -> int:
    page = c.get("/login")
    token = c.cookies.get(auth.LOGIN_CSRF_COOKIE) or ""
    assert page.status_code == 200
    return c.post("/login", data={"username": user, "password": pw, "csrf_token": token},
                  follow_redirects=False).status_code


def setup(cfg: Config, db: Database) -> TestClient:
    auth.set_password(db, ADMIN_PW)
    auth.add_user(db, "reader", READER_PW, "readonly")
    return TestClient(create_app(cfg, db), base_url="http://127.0.0.1")


def test_another_accounts_success_does_not_reset_the_admins_lockout(cfg: Config, db: Database):
    c = setup(cfg, db)
    statuses = []
    for i in range(12):
        if i % 4 == 3:
            assert login(c, "reader", READER_PW) == 303
            c.cookies.clear()
        statuses.append(login(c, "admin", f"guess {i} not the password"))
    assert 429 in statuses
    assert login(c, "admin", ADMIN_PW) == 429  # still locked, even with the right password


def test_failures_for_other_names_do_not_lock_the_admin_out(cfg: Config, db: Database):
    c = setup(cfg, db)
    for _ in range(10):
        login(c, "nobody", "wrong wrong wrong wrong")
    assert login(c, "admin", ADMIN_PW) == 303


def test_lockout_looks_the_same_for_real_and_unknown_names(cfg: Config, db: Database):
    c = setup(cfg, db)
    for name in ("admin", "nobody"):
        codes = [login(c, name, "wrong wrong wrong wrong") for _ in range(6)]
        assert codes == [401] * 5 + [429], (name, codes)
    assert login(c, "someone-else", "wrong wrong wrong wrong") == 401  # no shared bucket to probe


def test_buckets_are_bounded(db: Database):
    th = auth.LoginThrottle(db=db, max_buckets=50)
    for i in range(500):
        th.failure(auth.throttle_key(f"user{i}"))
    import json
    assert len(json.loads(db.get_setting(auth.THROTTLE_KEY))["buckets"]) <= 50


def test_fleet_server_buckets_by_client_address(db: Database):
    th = auth.LoginThrottle(db=db)
    for _ in range(5):
        th.failure(auth.throttle_key("admin", "203.0.113.7"))
    assert th.locked_for(auth.throttle_key("admin", "203.0.113.7")) > 0
    assert th.locked_for(auth.throttle_key("admin", "198.51.100.2")) == 0
