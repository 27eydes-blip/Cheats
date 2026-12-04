"""User records, password checks and persistent lockouts for the dashboard.

Passwords are stored only as salted argon2id hashes (argon2-cffi defaults, random 16-byte salt per
hash). Failed sign-ins are counted per username in the same SQLite file, so a lockout survives a
restart. Every sign-in, failure, lockout and user change is written to the append-only audit log
(``control_events``); passwords and hashes are never logged.
"""

from __future__ import annotations

import os
import re
import sqlite3
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from src.auth.config import ROLES, AuthConfig
from src.logging_utils.audit_log import AuditLog

USERNAME = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
MIN_PASSWORD = 12
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK (role IN ('viewer', 'operator')),
    password_hash TEXT NOT NULL,
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS login_failures (
    username TEXT PRIMARY KEY,
    failures INTEGER NOT NULL,
    last_failure_utc TEXT NOT NULL,
    locked_until REAL
);
"""
_PH = PasswordHasher()                      # argon2id, salted
_DUMMY = _PH.hash("onyx-meridian-timing-equaliser")


def clock() -> float:
    """Current time in seconds (patched in tests)."""
    return time.time()


def _utc(ts: float | None = None) -> str:
    return datetime.fromtimestamp(clock() if ts is None else ts, timezone.utc).isoformat()


class AuthError(ValueError):
    """A user-management request was refused (bad name, weak password, unknown user ...)."""


@dataclass(frozen=True)
class LoginResult:
    ok: bool
    username: str
    role: str | None = None
    reason: str = ""                        # "ok" | "bad_credentials" | "locked"
    locked_until: float | None = None


def hash_password(password: str) -> str:
    """Salted argon2id hash."""
    return _PH.hash(password)


def check_new_password(password: str) -> None:
    if len(password) < MIN_PASSWORD:
        raise AuthError(f"password must be at least {MIN_PASSWORD} characters")
    if password.strip() != password or not password.strip():
        raise AuthError("password must not start or end with spaces")


def safe_name(username: str) -> str:
    """A username as it may be written to the audit log (attacker-supplied text is cut and quoted)."""
    return username if USERNAME.match(username or "") else repr((username or "")[:64])


class AuthStore:
    """The user database plus the audit log it reports to."""

    def __init__(self, cfg: AuthConfig, audit: AuditLog, *, create: bool = False) -> None:
        self.cfg, self.audit = cfg, audit
        p = Path(cfg.db)
        if create and not p.exists():
            p.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            fd = os.open(p, os.O_CREAT | os.O_WRONLY, 0o600)     # private from the first byte
            os.close(fd)
        self.conn = sqlite3.connect(p)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA)
        self.conn.commit()
        os.chmod(p, 0o600)

    def close(self) -> None:
        self.conn.close()

    def _log(self, event: str, actor: str, message: str, **values: Any) -> None:
        self.audit.log_control(event=event, actor=actor, values=values, message=message)

    # ------------------------------------------------------------ user management (CLI)
    def user(self, username: str) -> dict[str, Any] | None:
        r = self.conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        return dict(r) if r else None

    def users(self) -> list[dict[str, Any]]:
        out = []
        for r in self.conn.execute("SELECT username, role, disabled, created_at_utc, updated_at_utc FROM users "
                                   "ORDER BY username"):
            d = dict(r)
            d["locked_until"] = self.locked_until(d["username"])
            out.append(d)
        return out

    def add_user(self, username: str, password: str, role: str, actor: str) -> None:
        if not USERNAME.match(username or ""):
            raise AuthError("username must be 1-64 characters: letters, digits, '.', '_' or '-'")
        if role not in ROLES:
            raise AuthError(f"role must be one of {ROLES}")
        if self.user(username):
            raise AuthError(f"user {username!r} already exists (use `users reset-password` or `users set-role`)")
        check_new_password(password)
        now = _utc()
        self.conn.execute("INSERT INTO users (username, role, password_hash, disabled, created_at_utc, updated_at_utc)"
                          " VALUES (?, ?, ?, 0, ?, ?)", (username, role, hash_password(password), now, now))
        self.conn.commit()
        self._log("auth_user_created", actor, f"user {username} created with role {role}", username=username, role=role)

    def _need(self, username: str) -> dict[str, Any]:
        u = self.user(username)
        if u is None:
            raise AuthError(f"no user {username!r}")
        return u

    def reset_password(self, username: str, password: str, actor: str) -> None:
        self._need(username)
        check_new_password(password)
        self.conn.execute("UPDATE users SET password_hash = ?, updated_at_utc = ? WHERE username = ?",
                          (hash_password(password), _utc(), username))
        self.conn.execute("DELETE FROM login_failures WHERE username = ?", (username,))
        self.conn.commit()
        self._log("auth_password_reset", actor, f"password reset for {username} (lockout cleared)", username=username)

    def set_role(self, username: str, role: str, actor: str) -> None:
        old = self._need(username)["role"]
        if role not in ROLES:
            raise AuthError(f"role must be one of {ROLES}")
        self.conn.execute("UPDATE users SET role = ?, updated_at_utc = ? WHERE username = ?", (role, _utc(), username))
        self.conn.commit()
        self._log("auth_role_changed", actor, f"{username}: role {old} -> {role}", username=username, old=old, new=role)

    def set_disabled(self, username: str, disabled: bool, actor: str) -> None:
        self._need(username)
        self.conn.execute("UPDATE users SET disabled = ?, updated_at_utc = ? WHERE username = ?",
                          (int(disabled), _utc(), username))
        self.conn.commit()
        self._log("auth_user_disabled" if disabled else "auth_user_enabled", actor,
                  f"user {username} {'disabled' if disabled else 'enabled'}", username=username)

    def unlock(self, username: str, actor: str) -> None:
        self.conn.execute("DELETE FROM login_failures WHERE username = ?", (username,))
        self.conn.commit()
        self._log("auth_unlocked", actor, f"lockout cleared for {safe_name(username)}", username=safe_name(username))

    # ------------------------------------------------------------------ sign-in
    def locked_until(self, username: str) -> float | None:
        r = self.conn.execute("SELECT locked_until FROM login_failures WHERE username = ?", (username,)).fetchone()
        return r["locked_until"] if r and r["locked_until"] and r["locked_until"] > clock() else None

    def current_role(self, username: str) -> str | None:
        """The role as stored right now (None if the user is gone or disabled). Used for every check."""
        u = self.user(username)
        return None if u is None or u["disabled"] else u["role"]

    def authenticate(self, username: str, password: str) -> LoginResult:
        """Check a sign-in. Locked names are refused without checking the password. Unknown and
        disabled names get the same answer and the same work as a wrong password."""
        name = (username or "").strip()
        shown = safe_name(name)
        key = name if USERNAME.match(name) else "<invalid>"
        now = clock()
        row = self.conn.execute("SELECT * FROM login_failures WHERE username = ?", (key,)).fetchone()
        if row and row["locked_until"]:
            if row["locked_until"] > now:
                self._log("auth_login_refused_locked", shown, f"sign-in refused: {shown} is locked until "
                          f"{_utc(row['locked_until'])}", locked_until_utc=_utc(row["locked_until"]))
                return LoginResult(False, name, reason="locked", locked_until=row["locked_until"])
            self.conn.execute("DELETE FROM login_failures WHERE username = ?", (key,))   # lockout expired
            self.conn.commit()
            row = None
        u = self.user(name) if key == name else None
        ok = False
        try:
            if u is not None and not u["disabled"]:
                ok = _PH.verify(u["password_hash"], password or "")
            else:
                _PH.verify(_DUMMY, password or "")
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            ok = False
        if ok:
            self.conn.execute("DELETE FROM login_failures WHERE username = ?", (key,))
            if _PH.check_needs_rehash(u["password_hash"]):
                self.conn.execute("UPDATE users SET password_hash = ? WHERE username = ?", (hash_password(password), name))
            self.conn.commit()
            self._log("auth_login_success", name, f"{name} signed in ({u['role']})", role=u["role"])
            return LoginResult(True, name, role=u["role"], reason="ok")
        failures = (row["failures"] if row else 0) + 1
        locked = now + self.cfg.lockout_s if failures >= self.cfg.max_failures else None
        self.conn.execute("INSERT INTO login_failures (username, failures, last_failure_utc, locked_until) "
                          "VALUES (?, ?, ?, ?) ON CONFLICT(username) DO UPDATE SET failures = excluded.failures, "
                          "last_failure_utc = excluded.last_failure_utc, locked_until = excluded.locked_until",
                          (key, failures, _utc(now), locked))
        self.conn.commit()
        self._log("auth_login_failed", shown, f"failed sign-in for {shown} ({failures} in a row)", failures=failures)
        if locked:
            self._log("auth_lockout", shown, f"{shown} locked for {self.cfg.lockout_s // 60} min after {failures} "
                      "failed sign-ins", failures=failures, locked_until_utc=_utc(locked))
            return LoginResult(False, name, reason="locked", locked_until=locked)
        return LoginResult(False, name, reason="bad_credentials")
