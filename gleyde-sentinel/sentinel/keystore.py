"""Where the quarantine vault key lives.

Lookup order:
1. ``$GLEYDE_QUARANTINE_KEY`` (a Fernet key): for servers, services and CI.
2. The OS keychain via ``keyring``: macOS Keychain, Windows Credential Manager,
   Secret Service (GNOME Keyring / KWallet) on Linux desktops.
3. Legacy ``<data_dir>/quarantine.key`` from Phase 1, read-only and with a
   warning, until ``sentinel key migrate`` moves it into the keychain.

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
from dataclasses import dataclass
from pathlib import Path

from cryptography.fernet import Fernet

from sentinel.config import ENV_QUARANTINE_KEY, Config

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
