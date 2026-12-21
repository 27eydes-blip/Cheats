"""The report-signing key: Ed25519, one per machine, separate from the update-signing key.

Handled like the vault's service key (sentinel/keystore.py): it lives in the administrator-only key folder
(``/etc/gleyde-sentinel/`` or ``%ProgramData%\\Gleyde Sentinel Keys\\``), outside the data folder, so it is never
in a Sentinel backup. The services read it without a passphrase (they run unattended), which is why the folder is
locked to root / SYSTEM and Administrators. A *backup copy* is always passphrase-encrypted.

Rotation writes a "key_rotation" daily record signed by the OLD key that names the NEW key, so a verifier can follow
the change; then the new key replaces the old one. Retired public keys are kept in ``report-keys.json``.
"""

from __future__ import annotations

import base64
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from sentinel import keystore
from sentinel.proof import model as M

KEY_FILE = "report-signing.key"
HISTORY_FILE = "report-keys.json"
MIN_PASSPHRASE = 12


class ProofKeyError(Exception):
    pass


def key_path() -> Path:
    return keystore.service_key_path().parent / KEY_FILE


def history_path() -> Path:
    return keystore.service_key_path().parent / HISTORY_FILE


def pub_b64(key: Ed25519PrivateKey) -> str:
    raw = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return base64.b64encode(raw).decode()


def fingerprint(key: Ed25519PrivateKey) -> str:
    return M.key_fp(base64.b64decode(pub_b64(key)))


def load() -> Ed25519PrivateKey | None:
    """The machine's key, or None if there is none or this user cannot read it (not an administrator).
    Raises ProofKeyError if the file is readable by others: that key can no longer be trusted to be private."""
    p = key_path()
    try:
        st = p.stat()
    except OSError:
        return None
    if os.name == "posix" and (st.st_uid not in (0, os.geteuid()) or st.st_mode & 0o077):
        raise ProofKeyError(f"{p} must be owned by root and readable only by root (chmod 600 {p}); "
                            "if others could read it, rotate it: sentinel proof key rotate")
    try:
        data = p.read_bytes()
    except OSError:
        return None
    key = serialization.load_pem_private_key(data, password=None)
    if not isinstance(key, Ed25519PrivateKey):
        raise ProofKeyError(f"{p} is not an Ed25519 key")
    return key


def _write(key: Ed25519PrivateKey) -> Path:
    p = key_path()
    keystore._secure_folder(p.parent)  # noqa: SLF001 - same folder rules as the vault's service key
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption())
    tmp = p.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, pem)
        os.fsync(fd)
    finally:
        os.close(fd)
    os.replace(tmp, p)
    return p


def history() -> list[dict[str, Any]]:
    try:
        return json.loads(history_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def _add_history(key: Ed25519PrivateKey, retired: bool = False) -> None:
    h = [x for x in history() if x.get("fp") != fingerprint(key)]
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    h.append({"fp": fingerprint(key), "public_key": pub_b64(key), "created": now})
    if retired:
        h[-1]["retired"] = now
    history_path().write_text(json.dumps(h, indent=1), encoding="utf-8")


def generate(db: Any = None, now: float | None = None) -> Ed25519PrivateKey:
    """Make the machine's report key. If an earlier key existed and was lost, the switch is recorded openly.

    The "key_replaced" record is signed by the NEW key (the old one is gone), so the verifier accepts the switch but
    the report lists it as a reason for attention: nothing ties the new key to the old one except the hash chain.
    """
    if not keystore.is_privileged():
        raise ProofKeyError("making the report key needs root / Administrator")
    if key_path().exists():
        raise ProofKeyError(f"{key_path()} already exists; to replace it use: sentinel proof key rotate")
    earlier = [x for x in history() if not x.get("retired")]
    key = Ed25519PrivateKey.generate()
    if earlier and db is not None:
        from sentinel.proof import chain

        chain.append(db, {"kind": "key_replaced", "new_key_fp": fingerprint(key), "new_public_key": pub_b64(key),
                          "replaced_key_fp": earlier[-1]["fp"]}, now=now, key=key)
    if earlier:
        h = history()
        stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
        for x in h:
            x.setdefault("retired", stamp)
        history_path().write_text(json.dumps(h, indent=1), encoding="utf-8")
    _write(key)
    _add_history(key)
    return key


def rotate(db: Any, now: float | None = None) -> tuple[Ed25519PrivateKey, Ed25519PrivateKey]:
    """New key. The old key signs a record naming the new one, then the new key takes over."""
    from sentinel.proof import chain

    if not keystore.is_privileged():
        raise ProofKeyError("rotating the report key needs root / Administrator")
    old = load()
    if old is None:
        raise ProofKeyError("there is no report key to rotate: sentinel proof key generate")
    new = Ed25519PrivateKey.generate()
    chain.append(db, {"kind": "key_rotation", "new_key_fp": fingerprint(new), "new_public_key": pub_b64(new)},
                 now=now, key=old)
    _write(new)
    hist = history()
    for x in hist:
        if x.get("fp") == fingerprint(old):
            x["retired"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    history_path().write_text(json.dumps(hist, indent=1), encoding="utf-8")
    _add_history(new)
    return old, new


def backup(out: Path, passphrase: str) -> Path:
    """An encrypted copy for a safe place (USB key in a safe). Never written next to the live key."""
    if len(passphrase) < MIN_PASSPHRASE:
        raise ProofKeyError(f"backup passphrase must be at least {MIN_PASSPHRASE} characters")
    key = load()
    if key is None:
        raise ProofKeyError("no readable report key (run as root / Administrator)")
    if out.exists():
        raise ProofKeyError(f"{out} already exists")
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.BestAvailableEncryption(passphrase.encode()))
    fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(pem)
    return out


def restore(src: Path, passphrase: str) -> Ed25519PrivateKey:
    """Put a backed-up key back (a rebuilt machine keeps its identity). Refuses to overwrite a different key."""
    if not keystore.is_privileged():
        raise ProofKeyError("restoring the report key needs root / Administrator")
    try:
        key = serialization.load_pem_private_key(src.read_bytes(), password=passphrase.encode())
    except (ValueError, TypeError):
        raise ProofKeyError("could not open the backup (wrong passphrase?)") from None
    if not isinstance(key, Ed25519PrivateKey):
        raise ProofKeyError("the backup is not an Ed25519 key")
    cur = load()
    if cur is not None and fingerprint(cur) != fingerprint(key):
        raise ProofKeyError(f"a different report key ({fingerprint(cur)}) is installed; refusing to replace it")
    _write(key)
    _add_history(key)
    return key
