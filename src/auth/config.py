"""Dashboard authentication settings, read from environment variables. Fails closed.

    ONYX_AUTH_DB                   path to the user database (SQLite), OUTSIDE the repository (required)
    ONYX_SESSION_TIMEOUT_MINUTES   sign out after this much inactivity (default 15, 1-1440)
    ONYX_LOGIN_MAX_FAILURES        failed sign-ins in a row before a lockout (default 5, 1-100)
    ONYX_LOGIN_LOCKOUT_MINUTES     how long a lockout lasts (default 15, 1-1440)

:func:`load_auth_config` raises :class:`AuthConfigError` on anything missing or invalid, and the
dashboard then refuses to start. Nothing here falls back to "no login".
"""

from __future__ import annotations

import os
import sqlite3
import stat
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping

from src.config import PROJECT_ROOT

ENV_DB = "ONYX_AUTH_DB"
ENV_TIMEOUT = "ONYX_SESSION_TIMEOUT_MINUTES"
ENV_MAX_FAILURES = "ONYX_LOGIN_MAX_FAILURES"
ENV_LOCKOUT = "ONYX_LOGIN_LOCKOUT_MINUTES"
ROLES = ("viewer", "operator")


class AuthConfigError(RuntimeError):
    """The authentication configuration is missing or invalid: the dashboard must not start."""


@dataclass(frozen=True)
class AuthConfig:
    db: Path
    session_timeout_s: int
    max_failures: int
    lockout_s: int


def _int(env: Mapping[str, str], key: str, default: int, lo: int, hi: int) -> int:
    raw = env.get(key)
    if raw is None or raw.strip() == "":
        return default
    try:
        v = int(raw)
    except ValueError:
        raise AuthConfigError(f"{key}={raw!r} is not a whole number") from None
    if not lo <= v <= hi:
        raise AuthConfigError(f"{key}={v} is outside {lo}-{hi}")
    return v


def db_path(env: Mapping[str, str] | None = None) -> Path:
    """The configured user-database path, checked to be absolute and outside the repository."""
    env = os.environ if env is None else env
    raw = (env.get(ENV_DB) or "").strip()
    if not raw:
        raise AuthConfigError(f"{ENV_DB} is not set: set it to a user-database path outside the repository "
                              "(see .env.example) and create a user with `python main.py users add`")
    p = Path(raw).expanduser()
    if not p.is_absolute():
        raise AuthConfigError(f"{ENV_DB} must be an absolute path, got {raw!r}")
    p = p.resolve()
    root = PROJECT_ROOT.resolve()
    if p == root or root in p.parents:
        raise AuthConfigError(f"{ENV_DB} points inside the repository ({p}); user records must live outside it")
    return p


def check_permissions(p: Path) -> None:
    """The user database must be readable and writable by its owner only."""
    mode = stat.S_IMODE(p.stat().st_mode)
    if mode & 0o077:
        raise AuthConfigError(f"{p} has permissions {oct(mode)}; it must be 0600 (owner only): chmod 600 {p}")


def load_auth_config(env: Mapping[str, str] | None = None, *, require_users: bool = True) -> AuthConfig:
    """Read and validate the settings. With ``require_users`` the database must exist, be private and
    hold at least one active user with a valid role and an argon2 hash."""
    env = os.environ if env is None else env
    cfg = AuthConfig(db=db_path(env),
                     session_timeout_s=60 * _int(env, ENV_TIMEOUT, 15, 1, 1440),
                     max_failures=_int(env, ENV_MAX_FAILURES, 5, 1, 100),
                     lockout_s=60 * _int(env, ENV_LOCKOUT, 15, 1, 1440))
    if require_users:
        validate_db(cfg.db)
    return cfg


def validate_db(p: Path) -> None:
    """Fail closed unless the user database is present, private and well formed."""
    if not p.is_file():
        raise AuthConfigError(f"user database {p} does not exist: create a user with `python main.py users add`")
    check_permissions(p)
    try:
        con = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
        try:
            rows = con.execute("SELECT username, role, password_hash, disabled FROM users").fetchall()
        finally:
            con.close()
    except sqlite3.Error as e:
        raise AuthConfigError(f"user database {p} is not readable: {e}") from None
    for user, role, h, _ in rows:
        if role not in ROLES:
            raise AuthConfigError(f"user {user!r} has an unknown role {role!r}")
        if not str(h).startswith("$argon2id$"):
            raise AuthConfigError(f"user {user!r} has no valid argon2id password hash")
    if not any(not d for *_, d in rows):
        raise AuthConfigError(f"user database {p} has no active user: create one with `python main.py users add`")
