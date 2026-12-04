"""Helpers for dashboard tests: a private user database outside the repository, and sign-in."""

from __future__ import annotations

from pathlib import Path

from src.auth.config import load_auth_config
from src.auth.store import AuthStore
from src.logging_utils.audit_log import AuditLog

PW = "correct horse battery staple"
USERS = {"op": "operator", "viewer": "viewer", "dashboard-test": "operator"}


def setup_users(tmp_path: Path, monkeypatch, users: dict[str, str] | None = None, **env: str) -> Path:
    """Create the user database under ``tmp_path/auth`` (outside the repo) and point the env at it."""
    db = tmp_path / "auth" / "auth.sqlite"
    monkeypatch.setenv("ONYX_AUTH_DB", str(db))
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    s = AuthStore(load_auth_config(require_users=False), AuditLog(":memory:", track_run=False), create=True)
    for name, role in (users or USERS).items():
        if s.user(name) is None:                     # callable twice in one test
            s.add_user(name, PW, role, "test")
    s.close()
    return db


def store(audit_db: Path | str = ":memory:") -> AuthStore:
    return AuthStore(load_auth_config(), AuditLog(audit_db, run_id="t", track_run=False))


def sign_in(at, user: str = "op", password: str = PW):
    """Fill the sign-in form of a (not yet signed-in) AppTest page and submit it."""
    at.text_input(key="auth_username").input(user)
    at.text_input(key="auth_password").input(password)
    next(b for b in at.button if b.label == "Sign in").click()
    return at.run()


def signed_in(at, user: str = "op"):
    """Run a page and sign in (the page then renders as that user)."""
    return sign_in(at.run(), user)


def use_audit(monkeypatch, path) -> None:
    """Point the dashboard's audit log at ``path`` (a temp file or the session copy of the real log)."""
    if path is not None:
        monkeypatch.setenv("ONYX_AUDIT_DB", str(path))
