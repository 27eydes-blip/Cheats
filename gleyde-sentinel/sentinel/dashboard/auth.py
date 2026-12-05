"""Dashboard authentication: argon2 password, server-side sessions, CSRF, Host checks."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
import time
from dataclasses import dataclass

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from sentinel.db import Database

SESSION_COOKIE = "gs_session"
LOGIN_CSRF_COOKIE = "gs_login_csrf"
CSRF_FIELD = "csrf_token"
CSRF_HEADER = "x-csrf-token"
ALLOWED_HOSTNAMES = ("127.0.0.1", "localhost")
MIN_PASSWORD_LENGTH = 12
PASSWORD_KEY = "dashboard_password_hash"  # nosec B105 - settings key name, not a secret

_hasher = PasswordHasher()  # argon2id with the library's current recommended parameters


class PasswordPolicyError(ValueError):
    pass


# ---- password ------------------------------------------------------------------
def has_password(db: Database) -> bool:
    return db.get_setting(PASSWORD_KEY) is not None


def set_password(db: Database, password: str) -> None:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise PasswordPolicyError(f"password must be at least {MIN_PASSWORD_LENGTH} characters")
    db.set_setting(PASSWORD_KEY, _hasher.hash(password))
    db.execute("DELETE FROM sessions")  # a new password logs everyone out


def verify_password(db: Database, password: str) -> bool:
    stored = db.get_setting(PASSWORD_KEY)
    if stored is None:
        return False
    try:
        _hasher.verify(stored, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False
    if _hasher.check_needs_rehash(stored):
        db.set_setting(PASSWORD_KEY, _hasher.hash(password))
    return True


# ---- sessions --------------------------------------------------------------------
@dataclass
class Session:
    token_hash: str
    csrf: str
    expires_epoch: float


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(db: Database, ttl_seconds: float) -> tuple[str, Session]:
    """Returns (cookie token, session). Only the token's hash is stored."""
    token = secrets.token_urlsafe(32)
    sess = Session(_hash_token(token), secrets.token_urlsafe(32), time.time() + ttl_seconds)
    db.execute("DELETE FROM sessions WHERE expires_epoch < ?", (time.time(),))
    db.execute("INSERT INTO sessions(token_hash, csrf, created_epoch, expires_epoch) VALUES (?,?,?,?)",
               (sess.token_hash, sess.csrf, time.time(), sess.expires_epoch))
    return token, sess


def get_session(db: Database, token: str | None) -> Session | None:
    if not token:
        return None
    row = db.query_one("SELECT * FROM sessions WHERE token_hash=?", (_hash_token(token),))
    if row is None or row["expires_epoch"] < time.time():
        return None
    return Session(row["token_hash"], row["csrf"], row["expires_epoch"])


def delete_session(db: Database, token: str | None) -> None:
    if token:
        db.execute("DELETE FROM sessions WHERE token_hash=?", (_hash_token(token),))


def tokens_equal(a: str | None, b: str | None) -> bool:
    return bool(a) and bool(b) and hmac.compare_digest(str(a), str(b))


# ---- request checks ----------------------------------------------------------------
def host_allowed(host_header: str | None) -> bool:
    """Accept only 127.0.0.1 / localhost (any port). Blocks DNS-rebinding attacks, where a
    malicious site points its own hostname at 127.0.0.1 to read the dashboard."""
    if not host_header:
        return False
    host = host_header.strip().lower()
    if host.startswith("["):
        return False  # IPv6 literal: the dashboard only listens on 127.0.0.1
    name, _, port = host.partition(":")
    if port and not port.isdigit():
        return False
    return name in ALLOWED_HOSTNAMES


def origin_allowed(origin: str | None) -> bool:
    """For state-changing requests: an Origin/Referer, when sent, must be this dashboard."""
    if origin is None:
        return True
    if origin == "null":
        return False
    for scheme in ("http://", "https://"):
        if origin.startswith(scheme):
            rest = origin[len(scheme):].split("/", 1)[0]
            return host_allowed(rest)
    return False


def safe_next(target: str | None) -> str:
    """Only same-site relative paths (no //host or scheme) are allowed as redirect targets."""
    # Browsers drop tabs and newlines inside URLs and read a backslash as a slash, so "/\t/evil"
    # would become "//evil": refuse every control or space character, and backslashes.
    if (not target or not target.startswith("/") or target.startswith("//") or "\\" in target
            or any(ord(ch) <= 0x20 or ord(ch) == 0x7f for ch in target)):
        return "/"
    return target


class LoginThrottle:
    """After ``max_failures`` bad passwords, refuse logins for ``lockout`` seconds (doubling)."""

    def __init__(self, max_failures: int = 5, lockout: float = 30.0) -> None:
        self.max_failures = max_failures
        self.lockout = lockout
        self._failures = 0
        self._strikes = 0
        self._until = 0.0
        self._lock = threading.Lock()

    def locked_for(self) -> float:
        with self._lock:
            return max(0.0, self._until - time.monotonic())

    def failure(self) -> None:
        with self._lock:
            self._failures += 1
            if self._failures >= self.max_failures:
                self._until = time.monotonic() + self.lockout * (2 ** self._strikes)
                self._strikes += 1
                self._failures = 0

    def success(self) -> None:
        with self._lock:
            self._failures = 0
            self._strikes = 0
            self._until = 0.0
