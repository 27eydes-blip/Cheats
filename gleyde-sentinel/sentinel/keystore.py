"""Where the quarantine vault key lives.

Lookup order:
1. ``$GLEYDE_QUARANTINE_KEY`` (a Fernet key): for servers, services and CI.
2. The service key file (Phase 3D): written by ``sentinel setup`` / ``sentinel key install-service``
   when the key came from the environment, so the background services (which get no environment
   variables) use THE SAME key. Readable only by root / SYSTEM and Administrators, and kept away
   from the vault: ``/etc/gleyde-sentinel/quarantine.key`` (Linux, macOS),
   ``%ProgramData%/Gleyde Sentinel Keys/quarantine.key`` (Windows).
3. The OS keychain via ``keyring``: macOS Keychain, Windows Credential Manager,
   Secret Service (GNOME Keyring / KWallet) on Linux desktops.
4. Legacy ``<data_dir>/quarantine.key`` from Phase 1, read-only and with a
   warning, until ``sentinel key migrate`` moves it into the keychain.

Found on real machines (Phase 3D): without (2), Linux services had no key at all (no keychain for a
headless root), and on Windows and macOS the services silently created a NEW key in the SYSTEM/root
keychain, so the key the installer was given was not the key protecting the vault.

A new key is only created automatically in the keychain. With no usable
keychain and no environment variable, Sentinel stops and says how to set one;
it never writes a key next to the vault again.

The keychain entry is per data directory, so two installs on one machine do not
share (or overwrite) a key.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import subprocess  # nosec B404 - icacls with a fixed argv, to lock down the service key file on Windows
import sys
from dataclasses import dataclass
from pathlib import Path

from cryptography.fernet import Fernet

from sentinel.config import (ENV_QUARANTINE_KEY, ENV_SENDGRID_KEY, ENV_SMTP_PASSWORD, ENV_SMTP_USER,
                             ENV_TWILIO_SID, ENV_TWILIO_TOKEN, Config)

KEYRING_SERVICE = "gleyde-sentinel"
FINGERPRINT_SETTING = "vault_key_fingerprint"


class KeyUnavailable(Exception):
    pass


@dataclass
class KeyInfo:
    key: bytes
    source: str  # "env" | "keyring" | "legacy-file"
    warning: str | None = None


def account_name(cfg: Config) -> str:
    digest = hashlib.sha256(str(cfg.data_dir.resolve()).encode()).hexdigest()[:16]
    return f"quarantine-key:{digest}"


def legacy_key_path(cfg: Config) -> Path:
    return cfg.data_dir / "quarantine.key"


def fingerprint(key: bytes) -> str:
    return hmac.new(key, b"gleyde-sentinel vault key fingerprint", hashlib.sha256).hexdigest()[:16]


def _validate(key: bytes, source: str) -> bytes:
    try:
        Fernet(key)
    except (ValueError, TypeError) as exc:
        raise KeyUnavailable(f"the key from {source} is not a valid Fernet key (32 url-safe base64 bytes)") from exc
    return key


# ---- service key file ----------------------------------------------------------
def service_key_path() -> Path:
    if sys.platform.startswith("win"):
        return Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "Gleyde Sentinel Keys" / "quarantine.key"
    return Path("/etc/gleyde-sentinel/quarantine.key")


def is_privileged() -> bool:
    if sys.platform.startswith("win"):
        try:
            import ctypes

            return bool(ctypes.windll.shell32.IsUserAnAdmin())  # type: ignore[attr-defined]
        except Exception:  # noqa: BLE001
            return False
    return os.geteuid() == 0


def _service_key() -> bytes | None:
    path = service_key_path()
    try:
        st = path.stat()
    except OSError:
        return None
    if os.name == "posix":
        if st.st_uid not in (0, os.geteuid()) or st.st_mode & 0o077:
            raise KeyUnavailable(f"{path} must be owned by root and readable only by root "
                                 f"(chown root {path}; chmod 600 {path})")
    try:
        data = path.read_bytes().strip()
    except PermissionError:
        return None  # not root: the services can read it, this user cannot
    except OSError:
        return None
    return _validate(data, str(path)) if data else None


def _secure_folder(folder: Path) -> None:
    """The folder of the service key and credentials: root / SYSTEM and Administrators only."""
    folder.mkdir(parents=True, exist_ok=True)
    if os.name == "posix":
        os.chmod(folder, 0o700)
    if sys.platform.startswith("win"):
        # SYSTEM and Administrators only, nothing inherited from ProgramData (where Users may read).
        # Set on the folder BEFORE the key is written, so the new file inherits it from the start.
        # A folder an ordinary user created in advance would still be theirs (owner can rewrite the ACL):
        # take ownership and drop explicit entries first.
        for argv in (["icacls", str(folder), "/setowner", "*S-1-5-32-544", "/T", "/C"],
                     ["icacls", str(folder), "/reset", "/T", "/C"]):
            subprocess.run(argv, capture_output=True, check=False, timeout=60)  # nosec B603 B607
        r = subprocess.run(["icacls", str(folder), "/inheritance:r", "/grant:r", "*S-1-5-18:(OI)(CI)F",
                            "*S-1-5-32-544:(OI)(CI)F"], capture_output=True, check=False,
                           timeout=60)  # nosec B603 B607
        if r.returncode:
            raise KeyUnavailable(f"could not restrict {folder}: icacls exit {r.returncode}")


def write_service_key(key: bytes) -> Path:
    """Store ``key`` where the services read it. Root / Administrators only; refuses to overwrite a
    DIFFERENT key (that would lock the vault's existing files away from the services)."""
    _validate(key, "the key to store")
    if not is_privileged():
        raise KeyUnavailable("storing the key for the services needs root / Administrator")
    path = service_key_path()
    existing = _service_key()
    if existing is not None:
        if hmac.compare_digest(existing, key):
            return path
        raise KeyUnavailable(f"{path} already holds a different key (fingerprint {fingerprint(existing)}); "
                             "remove it first only if no quarantined file needs it")
    _secure_folder(path.parent)
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, key + b"\n")
        os.fsync(fd)
    finally:
        os.close(fd)
    os.replace(tmp, path)
    return path


# ---- alert credentials for the services --------------------------------------
# The services get no environment variables, so the SMTP / SendGrid / Twilio credentials reach them the same way
# the vault key does: a root / SYSTEM-and-Administrators-only file next to the service key, written by
# `sentinel alerts install-credentials` from the installer's environment. Never setx /M, launchctl setenv or a
# unit's Environment= line: other local accounts can read those (security review, release candidate, finding 7).
CREDENTIAL_VARS = (ENV_SMTP_USER, ENV_SMTP_PASSWORD, ENV_SENDGRID_KEY, ENV_TWILIO_SID, ENV_TWILIO_TOKEN)


def credentials_path() -> Path:
    return service_key_path().parent / "credentials.env"


def service_credentials() -> dict[str, str]:
    """NAME=VALUE lines from the credentials file; only the known names. {} when absent or unreadable
    (an ordinary user cannot read it; the services can). Refused if anyone but root could have written it."""
    path = credentials_path()
    try:
        st = path.stat()
    except OSError:
        return {}
    if os.name == "posix" and (st.st_uid not in (0, os.geteuid()) or st.st_mode & 0o077):
        raise KeyUnavailable(f"{path} must be owned by root and readable only by root "
                             f"(chown root {path}; chmod 600 {path})")
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return {}
    out: dict[str, str] = {}
    for line in text.splitlines():
        name, sep, value = line.partition("=")
        if sep and name.strip() in CREDENTIAL_VARS and value.strip():
            out[name.strip()] = value.strip()
    return out


def load_service_credentials() -> list[str]:
    """Put the file's credentials into this process's environment, never over a variable already set.
    Returns the names loaded. Called before alert transports are built and before redaction, so the values
    are used and masked exactly like environment variables."""
    try:
        creds = service_credentials()
    except KeyUnavailable:
        return []
    loaded = [k for k, v in creds.items() if not os.environ.get(k)]
    for k in loaded:
        os.environ[k] = creds[k]
    return loaded


def write_service_credentials(values: dict[str, str]) -> Path:
    """Merge ``values`` (known names only) into the credentials file. Root / Administrators only."""
    bad = [k for k in values if k not in CREDENTIAL_VARS]
    if bad:
        raise KeyUnavailable(f"not an alert credential: {', '.join(bad)}")
    if any("\n" in v or "\r" in v for v in values.values()):
        raise KeyUnavailable("a credential cannot contain a line break")
    if not is_privileged():
        raise KeyUnavailable("storing credentials for the services needs root / Administrator")
    path = credentials_path()
    merged = {**service_credentials(), **{k: v for k, v in values.items() if v}}
    _secure_folder(path.parent)
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, "".join(f"{k}={v}\n" for k, v in sorted(merged.items())).encode("utf-8"))
        os.fsync(fd)
    finally:
        os.close(fd)
    os.replace(tmp, path)
    return path


# ---- keyring -----------------------------------------------------------------
def keyring_backend() -> object | None:
    """The usable keyring backend, or None (not installed, or only the 'fail' backend)."""
    try:
        import keyring
        from keyring.backends import fail
    except ImportError:
        return None
    try:
        kr = keyring.get_keyring()
    except Exception:
        return None
    if isinstance(kr, fail.Keyring) or getattr(kr, "priority", 1) <= 0:
        return None
    return kr


def keyring_available() -> bool:
    return keyring_backend() is not None


def _keyring_get(cfg: Config) -> bytes | None:
    if keyring_backend() is None:
        return None
    import keyring
    try:
        value = keyring.get_password(KEYRING_SERVICE, account_name(cfg))
    except Exception:  # locked keychain, D-Bus errors, ...
        return None
    return value.encode() if value else None


def _keyring_set(cfg: Config, key: bytes) -> None:
    import keyring
    try:
        keyring.set_password(KEYRING_SERVICE, account_name(cfg), key.decode())
    except Exception as exc:
        raise KeyUnavailable(f"could not store the key in the OS keychain: {exc}") from exc
    if _keyring_get(cfg) != key:
        raise KeyUnavailable("the OS keychain did not return the key that was just stored")


# ---- public API ----------------------------------------------------------------
def find_key(cfg: Config) -> KeyInfo | None:
    env = os.environ.get(ENV_QUARANTINE_KEY)
    if env:
        return KeyInfo(_validate(env.strip().encode(), ENV_QUARANTINE_KEY), "env")
    svc = _service_key()
    if svc:
        return KeyInfo(svc, "service-file")
    stored = _keyring_get(cfg)
    if stored:
        return KeyInfo(_validate(stored, "the OS keychain"), "keyring")
    legacy = legacy_key_path(cfg)
    if legacy.is_file():
        key = _validate(legacy.read_bytes().strip(), str(legacy))
        return KeyInfo(key, "legacy-file",
                       f"vault key is stored next to the vault in {legacy}; run 'sentinel key migrate'")
    return None


def get_key(cfg: Config, create: bool = True) -> KeyInfo:
    info = find_key(cfg)
    if info is not None:
        return info
    if not create:
        raise KeyUnavailable("no quarantine key configured")
    if keyring_available():
        key = Fernet.generate_key()
        _keyring_set(cfg, key)
        return KeyInfo(key, "keyring")
    raise KeyUnavailable(
        "no quarantine key: no OS keychain is available here and "
        f"{ENV_QUARANTINE_KEY} is not set. Create one with 'sentinel key generate' and put it in "
        f"{ENV_QUARANTINE_KEY} (e.g. in the service's environment); keep a backup copy offline."
    )


def check_fingerprint(db: object, key: bytes) -> None:
    """Bind the vault to one key: refuse a different key instead of failing at restore time."""
    current = fingerprint(key)
    stored = db.get_setting(FINGERPRINT_SETTING)  # type: ignore[attr-defined]
    if stored is None:
        db.set_setting(FINGERPRINT_SETTING, current)  # type: ignore[attr-defined]
    elif not hmac.compare_digest(stored, current):
        raise KeyUnavailable(
            f"wrong quarantine key: this vault was created with key {stored}, the configured key is {current}"
        )


def migrate_legacy(cfg: Config) -> str:
    """Move a Phase-1 key file into the OS keychain and remove the file."""
    legacy = legacy_key_path(cfg)
    if not legacy.is_file():
        raise KeyUnavailable(f"no legacy key file at {legacy}")
    key = _validate(legacy.read_bytes().strip(), str(legacy))
    if not keyring_available():
        raise KeyUnavailable(
            f"no OS keychain available: set {ENV_QUARANTINE_KEY} to the contents of {legacy}, "
            "check 'sentinel key status', then delete the file"
        )
    existing = _keyring_get(cfg)
    if existing and existing != key:
        raise KeyUnavailable("the OS keychain already holds a different key for this data directory")
    _keyring_set(cfg, key)
    size = legacy.stat().st_size
    with open(legacy, "r+b") as fh:  # overwrite before unlinking (best effort on SSDs/COW filesystems)
        fh.write(os.urandom(size))
        fh.flush()
        os.fsync(fh.fileno())
    legacy.unlink()
    return fingerprint(key)


# ---- "quarantine blocked" state (CLI status, dashboard, alerts) ----------------
BLOCKED_SETTING = "quarantine_blocked"


def quarantine_blocker(cfg: Config, db: object | None = None) -> str | None:
    """Why a quarantine would be refused in THIS process right now, or None.

    Never creates a key. A missing key is fine when an OS keychain is available
    (one is created there on first quarantine)."""
    try:
        info = find_key(cfg)
    except KeyUnavailable as exc:
        return str(exc)
    if info is None:
        if keyring_available():
            return None
        return (f"no quarantine key: no OS keychain here and {ENV_QUARANTINE_KEY} is not set; flagged files "
                "will NOT be quarantined (create one: sentinel key generate)")
    if db is not None:
        stored = db.get_setting(FINGERPRINT_SETTING)  # type: ignore[attr-defined]
        if stored and not hmac.compare_digest(stored, fingerprint(info.key)):
            return f"wrong quarantine key: the vault was created with key {stored}"
    return None


def record_blocked(db: object, message: str, by: str, refused: int = 0) -> None:
    """Remember that quarantine is refused (by the scanner or a watcher) so other
    processes (status, dashboard, alerts) can show it."""
    import json
    from sentinel.db import utcnow

    raw = db.get_setting(BLOCKED_SETTING)  # type: ignore[attr-defined]
    try:
        cur = json.loads(raw) if raw else {}
    except ValueError:
        cur = {}
    now = utcnow()
    db.set_setting(BLOCKED_SETTING, json.dumps({  # type: ignore[attr-defined]
        "message": message.splitlines()[0][:500], "by": by, "since": cur.get("since", now), "last": now,
        "refused": int(cur.get("refused", 0)) + refused}))


def clear_blocked(db: object) -> None:
    if db.get_setting(BLOCKED_SETTING) is not None:  # type: ignore[attr-defined]
        db.execute("DELETE FROM settings WHERE key=?", (BLOCKED_SETTING,))  # type: ignore[attr-defined]


def blocked_state(db: object) -> dict | None:
    import json

    raw = db.get_setting(BLOCKED_SETTING)  # type: ignore[attr-defined]
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return None
