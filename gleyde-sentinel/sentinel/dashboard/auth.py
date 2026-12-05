"""Dashboard and fleet-server authentication: per-user accounts (admin or read-only), argon2
passwords, optional TOTP two-factor login with single-use recovery codes, server-side sessions,
a login lockout that survives restarts, CSRF and Host checks."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
import threading
import time
from dataclasses import dataclass
from typing import Any

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from cryptography.fernet import Fernet, InvalidToken

from sentinel import audit, totp
from sentinel.db import Database, utcnow

SESSION_COOKIE = "gs_session"
LOGIN_CSRF_COOKIE = "gs_login_csrf"
CSRF_FIELD = "csrf_token"
CSRF_HEADER = "x-csrf-token"
ALLOWED_HOSTNAMES = ("127.0.0.1", "localhost")
MIN_PASSWORD_LENGTH = 12
PASSWORD_KEY = "dashboard_password_hash"  # nosec B105 - settings key name (before 3C: one shared password)
ROLES = ("admin", "readonly")
DEFAULT_USER = "admin"
USERNAME_RE = re.compile(r"[a-z0-9][a-z0-9._-]{0,31}")
RECOVERY_CODES = 10
THROTTLE_KEY = "login_throttle"

_hasher = PasswordHasher()  # argon2id with the library's current recommended parameters


class PasswordPolicyError(ValueError):
    pass


# ---- users and passwords ---------------------------------------------------------------
class UserError(ValueError):
    pass


@dataclass
class User:
    id: int
    username: str
    role: str
    totp_enabled: bool

    @property
    def admin(self) -> bool:
        return self.role == "admin"


def _user(row: dict[str, Any]) -> User:
    return User(row["id"], row["username"], row["role"], bool(row["totp_enabled"]))


def _migrate_legacy(db: Database) -> None:
    """Before 3C there was one shared password in settings: it becomes the ``admin`` account."""
    legacy = db.get_setting(PASSWORD_KEY)
    if legacy is None:
        return
    if db.query_one("SELECT id FROM users WHERE username=?", (DEFAULT_USER,)) is None:
        db.execute("INSERT INTO users(username, password_hash, role, created_at) VALUES (?,?,?,?)",
                   (DEFAULT_USER, legacy, "admin", utcnow()))
    db.execute("DELETE FROM settings WHERE key=?", (PASSWORD_KEY,))


def _check_password(password: str) -> None:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise PasswordPolicyError(f"password must be at least {MIN_PASSWORD_LENGTH} characters")


def has_password(db: Database) -> bool:
    """True when at least one enabled account exists (someone can log in)."""
    _migrate_legacy(db)
    return db.query_one("SELECT id FROM users WHERE disabled=0 LIMIT 1") is not None


def get_user(db: Database, username: str) -> User | None:
    _migrate_legacy(db)
    row = db.query_one("SELECT * FROM users WHERE username=? AND disabled=0", (username,))
    return _user(row) if row else None


def list_users(db: Database) -> list[dict[str, Any]]:
    _migrate_legacy(db)
    return db.query("SELECT id, username, role, totp_enabled, created_at FROM users WHERE disabled=0 ORDER BY username")


def add_user(db: Database, username: str, password: str, role: str = "readonly", actor: str = "cli") -> User:
    _migrate_legacy(db)
    if not USERNAME_RE.fullmatch(username or ""):
        raise UserError("user names: lower-case letters, digits, . _ -, at most 32 characters")
    if role not in ROLES:
        raise UserError(f"role must be one of {', '.join(ROLES)}")
    _check_password(password)
    if db.query_one("SELECT id FROM users WHERE username=?", (username,)):
        raise UserError(f"user {username} already exists")
    db.execute("INSERT INTO users(username, password_hash, role, created_at) VALUES (?,?,?,?)",
               (username, _hasher.hash(password), role, utcnow()))
    audit.record(db, "user_add", actor, user=username, role=role)
    return get_user(db, username)  # type: ignore[return-value]


def remove_user(db: Database, username: str, actor: str = "cli") -> None:
    u = get_user(db, username)
    if u is None:
        raise UserError(f"no user {username}")
    if u.admin and db.query_one("SELECT COUNT(*) n FROM users WHERE role='admin' AND disabled=0")["n"] <= 1:
        raise UserError("cannot remove the last admin")
    db.execute("DELETE FROM recovery_codes WHERE user_id=?", (u.id,))
    db.execute("DELETE FROM users WHERE id=?", (u.id,))
    db.execute("DELETE FROM sessions WHERE username=?", (username,))
    audit.record(db, "user_remove", actor, user=username)


def set_role(db: Database, username: str, role: str, actor: str = "cli") -> None:
    u = get_user(db, username)
    if u is None:
        raise UserError(f"no user {username}")
    if role not in ROLES:
        raise UserError(f"role must be one of {', '.join(ROLES)}")
    if u.admin and role != "admin" and \
            db.query_one("SELECT COUNT(*) n FROM users WHERE role='admin' AND disabled=0")["n"] <= 1:
        raise UserError("cannot demote the last admin")
    db.execute("UPDATE users SET role=? WHERE id=?", (role, u.id))
    db.execute("DELETE FROM sessions WHERE username=?", (username,))
    audit.record(db, "user_change", actor, user=username, role=role)


def set_user_password(db: Database, username: str, password: str, actor: str = "cli") -> None:
    _check_password(password)
    u = get_user(db, username)
    if u is None:
        raise UserError(f"no user {username}")
    db.execute("UPDATE users SET password_hash=? WHERE id=?", (_hasher.hash(password), u.id))
    db.execute("DELETE FROM sessions WHERE username=?", (username,))  # a new password logs that user out
    audit.record(db, "user_change", actor, user=username, change="password")


def set_password(db: Database, password: str) -> None:
    """The ``admin`` account's password (created if missing). A new password logs everyone out."""
    _check_password(password)
    _migrate_legacy(db)
    if get_user(db, DEFAULT_USER) is None:
        add_user(db, DEFAULT_USER, password, "admin")
    else:
        set_user_password(db, DEFAULT_USER, password)
    db.execute("DELETE FROM sessions")


_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def _verify_hash(row: dict[str, Any] | None, password: str) -> bool:
    try:
        _hasher.verify(row["password_hash"] if row else _DUMMY_HASH, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False
    return row is not None


def verify_password(db: Database, password: str, username: str = DEFAULT_USER) -> bool:
    _migrate_legacy(db)
    row = db.query_one("SELECT * FROM users WHERE username=? AND disabled=0", (username,))
    if not _verify_hash(row, password):
        return False
    if _hasher.check_needs_rehash(row["password_hash"]):  # type: ignore[index]
        db.execute("UPDATE users SET password_hash=? WHERE id=?", (_hasher.hash(password), row["id"]))  # type: ignore[index]
    return True


# ---- two-factor (TOTP) and recovery codes ---------------------------------------------------------
def _fernet(db: Database) -> Fernet:
    k = audit.subkey(db, "totp-secrets")
    if k is None:
        raise UserError("local key is missing or damaged: cannot use two-factor login")
    return Fernet(base64.urlsafe_b64encode(k))


def _recovery_hash(db: Database, code: str) -> str:
    k = audit.subkey(db, "recovery-codes") or b""
    norm = re.sub(r"[^A-Z0-9]", "", code.upper())
    return hmac.new(k, norm.encode(), hashlib.sha256).hexdigest()


def totp_begin(db: Database, username: str) -> tuple[str, str]:
    """Start enrolment: a new secret, stored encrypted and not yet enabled. Returns (secret, otpauth URI)."""
    u = get_user(db, username)
    if u is None:
        raise UserError(f"no user {username}")
    secret = totp.new_secret()
    db.execute("UPDATE users SET totp_secret=?, totp_enabled=0, totp_last=0 WHERE id=?",
               (_fernet(db).encrypt(secret.encode()).decode(), u.id))
    return secret, totp.otpauth_uri(secret, username)


def _secret(db: Database, row: dict[str, Any]) -> str | None:
    if not row.get("totp_secret"):
        return None
    try:
        return _fernet(db).decrypt(row["totp_secret"].encode()).decode()
    except (InvalidToken, UserError, ValueError):
        return None


def totp_confirm(db: Database, username: str, code: str, now: float | None = None, actor: str = "cli") -> list[str]:
    """Finish enrolment with a code from the app. Returns the recovery codes: shown ONCE, stored hashed."""
    row = db.query_one("SELECT * FROM users WHERE username=? AND disabled=0", (username,))
    secret = _secret(db, row) if row else None
    if row is None or secret is None:
        raise UserError("start enrolment first (sentinel users totp NAME)")
    step = totp.match_step(secret, code, now)
    if step is None:
        raise UserError("that code is not valid: check the phone's clock and try the next code")
    codes = [f"{secrets.token_hex(3).upper()}-{secrets.token_hex(3).upper()}" for _ in range(RECOVERY_CODES)]
    db.execute("DELETE FROM recovery_codes WHERE user_id=?", (row["id"],))
    for c in codes:
        db.execute("INSERT INTO recovery_codes(user_id, code_hash) VALUES (?,?)", (row["id"], _recovery_hash(db, c)))
    db.execute("UPDATE users SET totp_enabled=1, totp_last=? WHERE id=?", (step, row["id"]))
    db.execute("DELETE FROM sessions WHERE username=?", (username,))
    audit.record(db, "totp_enroll", actor, user=username)
    return codes


def totp_disable(db: Database, username: str, actor: str = "cli") -> None:
    u = get_user(db, username)
    if u is None:
        raise UserError(f"no user {username}")
    db.execute("UPDATE users SET totp_secret=NULL, totp_enabled=0, totp_last=0 WHERE id=?", (u.id,))
    db.execute("DELETE FROM recovery_codes WHERE user_id=?", (u.id,))
    db.execute("DELETE FROM sessions WHERE username=?", (username,))  # 2FA is often removed after a lost phone
    audit.record(db, "user_change", actor, user=username, change="two-factor off")


def recovery_codes_left(db: Database, username: str) -> int:
    u = get_user(db, username)
    if u is None:
        return 0
    return db.query_one("SELECT COUNT(*) n FROM recovery_codes WHERE user_id=? AND used_at IS NULL", (u.id,))["n"]


def _second_factor(db: Database, row: dict[str, Any], code: str, now: float | None) -> bool:
    secret = _secret(db, row)
    if secret is None:
        return False
    step = totp.match_step(secret, code, now, last_step=int(row["totp_last"] or 0))
    if step is not None:
        # compare-and-set: two logins racing with the same code cannot both win
        cur = db.execute("UPDATE users SET totp_last=? WHERE id=? AND totp_last<?", (step, row["id"], step))
        return cur.rowcount == 1
    if re.sub(r"[^A-Za-z0-9]", "", code or "") and len(re.sub(r"[^A-Za-z0-9]", "", code)) == 12:
        h = _recovery_hash(db, code)
        rc = db.query_one("SELECT id FROM recovery_codes WHERE user_id=? AND used_at IS NULL AND code_hash=?",
                          (row["id"], h))
        if rc:
            cur = db.execute("UPDATE recovery_codes SET used_at=? WHERE id=? AND used_at IS NULL", (utcnow(), rc["id"]))
            if cur.rowcount == 1:
                audit.record(db, "recovery_code_used", row["username"], user=row["username"],
                             left=recovery_codes_left(db, row["username"]))
                return True
    return False


@dataclass
class LoginResult:
    user: User | None
    error: str = ""
    need_code: bool = False


def authenticate(db: Database, username: str, password: str, code: str = "",
                 now: float | None = None) -> LoginResult:
    """Password, then the second factor if the account has one. The same message for an unknown
    user and a wrong password (no account enumeration)."""
    _migrate_legacy(db)
    username = (username or DEFAULT_USER).strip().lower()
    row = db.query_one("SELECT * FROM users WHERE username=? AND disabled=0", (username,))
    if not _verify_hash(row, password):
        return LoginResult(None, "Wrong user name or password.")
    if row["totp_enabled"]:  # type: ignore[index]
        if not code:
            return LoginResult(None, "Enter the 6-digit code from your authenticator app (or a recovery code).",
                               need_code=True)
        if not _second_factor(db, row, code, now):  # type: ignore[arg-type]
            return LoginResult(None, "Wrong or already used code.", need_code=True)
    if _hasher.check_needs_rehash(row["password_hash"]):  # type: ignore[index]
        db.execute("UPDATE users SET password_hash=? WHERE id=?", (_hasher.hash(password), row["id"]))  # type: ignore[index]
    return LoginResult(_user(row))  # type: ignore[arg-type]


def _actor(name: Any) -> str:
    return re.sub(r"[^a-z0-9._-]", "?", str(name or "").lower())[:32] or "?"


def throttle_key(username: Any, client: str = "") -> str:
    """One lockout bucket per account name (and per client address where there is more than one, i.e. on
    the fleet server). Names that are not accounts get their own buckets too, so the lockout behaves the
    same for real and unknown names and cannot be used to find out which accounts exist."""
    name = (str(username or DEFAULT_USER)).strip().lower()
    digest = hashlib.sha256(name.encode("utf-8", "surrogatepass")).hexdigest()[:24]
    return f"{client}|{digest}" if client else digest


def attempt_login(db: Database, throttle: "LoginThrottle", form: Any, app_name: str,
                  client: str = "") -> tuple[User | None, int, str]:
    """The whole login decision for a submitted form: (user, HTTP status, error). Shared by the
    dashboard and the fleet server. Every failure counts towards that account's lockout, including a
    right password with a wrong or missing second factor, so neither the password nor the code can be
    guessed freely. A successful login of one account does not reset another's (security review,
    release candidate, finding 4: a read-only user logging in between guesses kept the shared counter at
    zero while brute-forcing the admin)."""
    username = str(form.get("username") or DEFAULT_USER)
    key = throttle_key(username, client)
    wait = throttle.locked_for(key)
    if wait > 0:
        return None, 429, f"Too many failed attempts. Try again in {wait:.0f}s."
    if not has_password(db):
        return None, 403, "No password set yet."
    res = authenticate(db, username, str(form.get("password") or ""), str(form.get("code") or ""))
    if res.user is None:
        throttle.failure(key)
        audit.record(db, "login_failed", _actor(username), app=app_name,
                     reason="second factor" if res.need_code else "password")
        return None, 401, res.error
    throttle.success(key)
    audit.record(db, "login", res.user.username, app=app_name, role=res.user.role)
    return res.user, 303, ""


def require_admin(session: "Session | None", path: str) -> str | None:
    """Why a state-changing request is refused for this session, or None. Read-only accounts may
    only log in and out."""
    if path in ("/login", "/logout"):
        return None
    if session is None:
        return "login required"
    if not session.admin:
        return "read-only account: this action needs an admin"
    return None


# ---- sessions --------------------------------------------------------------------
@dataclass
class Session:
    token_hash: str
    csrf: str
    expires_epoch: float
    username: str = ""
    role: str = "readonly"  # sessions from before 3C (no role) get the safe default

    @property
    def admin(self) -> bool:
        return self.role == "admin"


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(db: Database, ttl_seconds: float, user: User | None = None) -> tuple[str, Session]:
    """Returns (cookie token, session). Only the token's hash is stored."""
    if user is None:  # callers from before 3C: the admin account
        user = get_user(db, DEFAULT_USER) or User(0, DEFAULT_USER, "admin", False)
    token = secrets.token_urlsafe(32)
    sess = Session(_hash_token(token), secrets.token_urlsafe(32), time.time() + ttl_seconds, user.username, user.role)
    db.execute("DELETE FROM sessions WHERE expires_epoch < ?", (time.time(),))
    db.execute("INSERT INTO sessions(token_hash, csrf, created_epoch, expires_epoch, username, role)"
               " VALUES (?,?,?,?,?,?)", (sess.token_hash, sess.csrf, time.time(), sess.expires_epoch,
                                         sess.username, sess.role))
    return token, sess


def get_session(db: Database, token: str | None) -> Session | None:
    if not token:
        return None
    row = db.query_one("SELECT * FROM sessions WHERE token_hash=?", (_hash_token(token),))
    if row is None or row["expires_epoch"] < time.time():
        return None
    return Session(row["token_hash"], row["csrf"], row["expires_epoch"], row.get("username") or "",
                   row.get("role") if row.get("role") in ROLES else "readonly")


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
    """Per bucket (see :func:`throttle_key`): after ``max_failures`` bad logins, refuse that bucket for
    ``lockout`` seconds, doubling each time up to ``max_lockout``. With a database the state is stored there,
    so restarting the service does not reset it. Wall-clock time is used (it must survive a restart), so a
    clock jump can shorten or lengthen a running lockout, but never beyond ``max_lockout`` from now.
    At most ``max_buckets`` are kept (the oldest idle ones are dropped), so unknown names cannot grow it."""

    LEGACY = "*"  # the single pre-release-candidate counter: still honoured for every bucket until it expires

    def __init__(self, max_failures: int = 5, lockout: float = 30.0, db: Database | None = None,
                 max_lockout: float = 3600.0, clock: Any = time.time, max_buckets: int = 2000) -> None:
        self.max_failures = max_failures
        self.lockout = lockout
        self.max_lockout = max_lockout
        self.max_buckets = max_buckets
        self.db = db
        self.clock = clock
        self._mem: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()

    @staticmethod
    def _entry(d: Any) -> dict[str, Any]:
        return {"failures": int(d.get("failures", 0)), "strikes": min(int(d.get("strikes", 0)), 20),
                "until": float(d.get("until", 0.0)), "at": float(d.get("at", 0.0))}

    def _load(self) -> dict[str, dict[str, Any]]:
        if self.db is None:
            return {k: dict(v) for k, v in self._mem.items()}
        raw = self.db.get_setting(THROTTLE_KEY)
        try:
            d = json.loads(raw) if raw else {}
            if "buckets" not in d:  # the old single-counter format
                return {self.LEGACY: self._entry(d)} if d else {}
            return {str(k): self._entry(v) for k, v in d["buckets"].items()}
        except (ValueError, TypeError, AttributeError):  # damaged: fail closed for everyone
            return {self.LEGACY: {"failures": self.max_failures, "strikes": 1,
                                  "until": self.clock() + self.lockout, "at": self.clock()}}

    def _save(self, d: dict[str, dict[str, Any]]) -> None:
        if len(d) > self.max_buckets:
            keep = sorted(d.items(), key=lambda kv: max(kv[1]["until"], kv[1]["at"]), reverse=True)
            d = dict(keep[: self.max_buckets])
        if self.db is None:
            self._mem = d
        else:
            self.db.set_setting(THROTTLE_KEY, json.dumps({"buckets": d}))

    def locked_for(self, key: str = LEGACY) -> float:
        with self._lock:
            d = self._load()
            until = max(d.get(key, {}).get("until", 0.0), d.get(self.LEGACY, {}).get("until", 0.0))
            return max(0.0, min(until - self.clock(), self.max_lockout))

    def failure(self, key: str = LEGACY) -> None:
        with self._lock:
            d = self._load()
            e = d.get(key) or {"failures": 0, "strikes": 0, "until": 0.0, "at": 0.0}
            e["failures"] += 1
            e["at"] = self.clock()
            if e["failures"] >= self.max_failures:
                e["until"] = self.clock() + min(self.lockout * (2 ** e["strikes"]), self.max_lockout)
                e["strikes"] += 1
                e["failures"] = 0
            d[key] = e
            self._save(d)

    def success(self, key: str = LEGACY) -> None:
        with self._lock:
            d = self._load()
            d.pop(key, None)
            self._save(d)
