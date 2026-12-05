"""Encrypted backups (Phase 3C item 3): ``sentinel backup create | verify | restore``.

What goes in (everything inside one encrypted archive):
- the config file;
- a consistent snapshot of ``sentinel.db`` (and ``fleet.db`` if this machine runs the fleet server), taken
  with SQLite's online backup API, so the services can keep running;
- the audit head anchor;
- ``local.key``, which the audit chain, the config hash and the two-factor secrets depend on. It is only ever
  stored inside the encrypted archive;
- the vault index: every quarantine record with the size and SHA-256 of its encrypted vault file. With
  ``--with-vault`` the encrypted vault files themselves are added too.

What never goes in: the quarantine (vault) key. It stays in the OS keychain or the service environment,
and has to be backed up separately and kept offline. A backup cannot decrypt quarantined files by itself.
No credential is included either: credentials live in environment variables only.

Encryption: a key derived with scrypt (n=2^17, r=8, p=1, 16-byte random salt; backups made before the
release candidate used n=2^15 and still open) from the passphrase in
``GLEYDE_BACKUP_PASSPHRASE``, then Fernet (AES-128-CBC with HMAC-SHA256, so encrypt-then-MAC). The
passphrase is never written anywhere. A wrong passphrase, or a backup changed by even one byte, fails
verification.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import shutil
import socket
import sqlite3
import tarfile
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

from sentinel import __version__, audit
from sentinel.config import Config
from sentinel.db import Database, utcnow

MAGIC = b"GLEYDE-SENTINEL-BACKUP-1\n"
ENV_PASSPHRASE = "GLEYDE_BACKUP_PASSPHRASE"  # nosec B105 - name of an environment variable
MIN_PASSPHRASE = 12
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2 ** 17, 8, 1
# The header is read before anything is authenticated: only these exact settings are accepted, so a crafted
# header cannot make a verify or restore spend seconds and gigabytes (security review, finding 9).
KNOWN_KDF = {(2 ** 15, 8, 1), (2 ** 17, 8, 1)}
MAX_HEADER = 4096


class BackupError(Exception):
    pass


@dataclass
class Contents:
    manifest: dict[str, Any]
    files: dict[str, bytes] = field(default_factory=dict)


def passphrase_from_env() -> str:
    p = os.environ.get(ENV_PASSPHRASE, "")
    if len(p) < MIN_PASSPHRASE:
        raise BackupError(f"set {ENV_PASSPHRASE} to a passphrase of at least {MIN_PASSPHRASE} characters "
                          "(it is never stored; keep it somewhere safe, separate from the backups)")
    return p


def _key(passphrase: str, salt: bytes, n: int = SCRYPT_N, r: int = SCRYPT_R, p: int = SCRYPT_P) -> bytes:
    if (n, r, p) not in KNOWN_KDF:
        raise BackupError("backup header has unsupported key-derivation parameters")
    return base64.urlsafe_b64encode(Scrypt(salt=salt, length=32, n=n, r=r, p=p).derive(passphrase.encode()))


def _snapshot(src: Path) -> bytes:
    """A consistent copy of a live SQLite database (online backup API)."""
    with tempfile.TemporaryDirectory() as td:
        dst = Path(td) / "snap.db"
        s = sqlite3.connect(str(src))
        d = sqlite3.connect(str(dst))
        try:
            s.backup(d)
        finally:
            d.close()
            s.close()
        return dst.read_bytes()


def _sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def create(cfg: Config, db: Database, out: Path, passphrase: str, with_vault: bool = False) -> dict[str, Any]:
    files: dict[str, bytes] = {}
    if cfg.source_path and Path(cfg.source_path).is_file():
        files["config/sentinel.toml"] = Path(cfg.source_path).read_bytes()
    # The head anchor is read BEFORE the snapshot: an entry written in between makes the snapshot
    # longer than the anchor (fine), never shorter (which would look like truncation).
    for name in (audit.KEY_FILE, audit.HEAD_FILE):
        p = cfg.data_dir / name
        if p.is_file():
            files[f"data/{name}"] = p.read_bytes()
    files["data/sentinel.db"] = _snapshot(cfg.db_path)
    fleet = cfg.data_dir / "fleet.db"
    if fleet.is_file():
        files["data/fleet.db"] = _snapshot(fleet)
    index = []
    for r in db.query("SELECT id, sha256, vault_name, status, quarantined_at FROM quarantine"):
        vp = cfg.quarantine_dir / r["vault_name"]
        entry = {**r, "present": vp.is_file()}
        if vp.is_file():
            blob = vp.read_bytes()
            entry.update(size=len(blob), vault_sha256=_sha(blob))
            if with_vault and r["status"] == "quarantined":
                files[f"vault/{r['vault_name']}"] = blob
        index.append(entry)
    files["vault-index.json"] = json.dumps(index, indent=1).encode()
    manifest = {"format": 1, "version": __version__, "created_at": utcnow(), "host": socket.gethostname(),
                "config_path": str(cfg.source_path or ""), "with_vault": with_vault,
                "files": {k: {"size": len(v), "sha256": _sha(v)} for k, v in files.items()},
                "note": "The quarantine (vault) key is NOT in this backup. Keep it separately."}
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for name, data in [("manifest.json", json.dumps(manifest, indent=1).encode()), *files.items()]:
            ti = tarfile.TarInfo(name)
            ti.size, ti.mtime, ti.mode = len(data), int(time.time()), 0o600
            tf.addfile(ti, io.BytesIO(data))
    salt = os.urandom(16)
    header = json.dumps({"kdf": "scrypt", "n": SCRYPT_N, "r": SCRYPT_R, "p": SCRYPT_P,
                         "salt": base64.b64encode(salt).decode()}).encode()
    token = Fernet(_key(passphrase, salt)).encrypt(buf.getvalue())
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".backup-", dir=str(out.parent))
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(MAGIC + header + b"\n" + token)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, out)
    finally:
        Path(tmp).unlink(missing_ok=True)
    audit.record(db, "backup_create", "cli", file=str(out), files=len(files), with_vault=with_vault,
                 sha256=_sha(out.read_bytes()))
    return manifest


def open_backup(path: Path, passphrase: str) -> Contents:
    raw = Path(path).read_bytes()
    if not raw.startswith(MAGIC):
        raise BackupError("not a Gleyde Sentinel backup file")
    rest = raw[len(MAGIC):]
    nl = rest.find(b"\n", 0, MAX_HEADER)
    if nl < 0:
        raise BackupError("damaged backup header")
    try:
        h = json.loads(rest[:nl])
        salt = base64.b64decode(h["salt"])
        key = _key(passphrase, salt, int(h["n"]), int(h["r"]), int(h["p"]))
    except (ValueError, KeyError, TypeError) as exc:
        raise BackupError("damaged backup header") from exc
    try:
        plain = Fernet(key).decrypt(rest[nl + 1:])
    except InvalidToken as exc:
        raise BackupError("wrong passphrase, or the backup file was changed or damaged") from exc
    files: dict[str, bytes] = {}
    try:
        tf = tarfile.open(fileobj=io.BytesIO(plain), mode="r:")
    except tarfile.TarError as exc:  # authenticated but not a tar: report it like any damaged backup
        raise BackupError("damaged backup contents") from exc
    with tf:
        for m in tf:
            if not m.isreg() or m.name.startswith("/") or ".." in Path(m.name).parts:
                raise BackupError(f"unexpected entry in backup: {m.name!r}")
            fh = tf.extractfile(m)
            files[m.name] = fh.read() if fh else b""
    manifest = json.loads(files.pop("manifest.json", b"{}") or b"{}")
    return Contents(manifest, files)


def verify(path: Path, passphrase: str) -> dict[str, Any]:
    """Decrypt, check every file against the manifest, check the database snapshot opens and passes
    SQLite's integrity check, and check its audit chain with the key from the backup."""
    c = open_backup(path, passphrase)
    problems = []
    listed = c.manifest.get("files", {})
    for name, meta in listed.items():
        data = c.files.get(name)
        if data is None:
            problems.append(f"{name}: listed but missing")
        elif _sha(data) != meta.get("sha256"):
            problems.append(f"{name}: content does not match the manifest")
    for extra in set(c.files) - set(listed):
        problems.append(f"{extra}: not in the manifest")
    audit_state: dict[str, Any] = {}
    if "data/sentinel.db" in c.files:
        with tempfile.TemporaryDirectory() as td:
            for name in ("data/sentinel.db", f"data/{audit.KEY_FILE}", f"data/{audit.HEAD_FILE}"):
                if name in c.files:
                    (Path(td) / Path(name).name).write_bytes(c.files[name])
            try:
                d = Database(Path(td) / "sentinel.db")
                ok = d.query_one("PRAGMA integrity_check")
                if not ok or list(ok.values())[0] != "ok":
                    problems.append("database snapshot fails SQLite's integrity check")
                v = audit.verify(d)
                audit_state = {"ok": v.ok, "entries": v.entries}
                if not v.ok:
                    problems.append("audit chain in the backup does not verify: " + "; ".join(v.problems[:2]))
                d.close()
            except sqlite3.DatabaseError as exc:
                problems.append(f"database snapshot cannot be opened: {exc}")
    else:
        problems.append("no database in the backup")
    return {"ok": not problems, "problems": problems, "created_at": c.manifest.get("created_at"),
            "host": c.manifest.get("host"), "version": c.manifest.get("version"),
            "files": sorted(listed), "with_vault": c.manifest.get("with_vault"), "audit": audit_state}


def services_running(cfg: Config, db: Database, within: float = 120.0) -> list[str]:
    rows = db.query("SELECT name FROM heartbeats WHERE stopped_at IS NULL AND updated_epoch > ?",
                    (time.time() - within,))
    return [r["name"] for r in rows]


def restore(cfg: Config, path: Path, passphrase: str, force: bool = False,
            config_to: Path | None = None) -> dict[str, Any]:
    """Verify first, then put the backup's files in place. The current files are moved aside to
    ``data_dir/pre-restore-<time>/`` (nothing is deleted)."""
    result = verify(path, passphrase)
    if not result["ok"]:
        raise BackupError("backup does not verify: " + "; ".join(result["problems"][:3]))
    c = open_backup(path, passphrase)
    cfg.ensure_dirs()
    if cfg.db_path.exists() and not force:
        live = Database(cfg.db_path)
        running = services_running(cfg, live)
        live.close()
        if running:
            raise BackupError(f"stop the services first ({', '.join(running)} running), or use --force")
    aside = cfg.data_dir / f"pre-restore-{time.strftime('%Y%m%d-%H%M%S')}"
    aside.mkdir()
    moved = []
    for name in ("sentinel.db", "sentinel.db-wal", "sentinel.db-shm", "fleet.db", "fleet.db-wal", "fleet.db-shm",
                 audit.KEY_FILE, audit.HEAD_FILE):
        p = cfg.data_dir / name
        if p.exists():
            shutil.move(str(p), str(aside / name))
            moved.append(name)
    written = []
    for name, data in c.files.items():
        if name.startswith("data/"):
            dst = cfg.data_dir / Path(name).name
        elif name.startswith("vault/"):
            dst = cfg.quarantine_dir / Path(name).name
            if dst.exists():
                continue
        elif name == "config/sentinel.toml":
            target = config_to or (Path(cfg.source_path) if cfg.source_path else None)
            if target is None:
                target = cfg.data_dir / "restored-sentinel.toml"
            if target.exists():
                shutil.copy2(target, aside / "sentinel.toml")
            dst = target
        else:
            continue
        fd, tmp = tempfile.mkstemp(prefix=".restore-", dir=str(dst.parent))
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.chmod(tmp, 0o600 if not name.startswith("config/") else 0o644)
        os.replace(tmp, dst)
        written.append(str(dst))
    db = Database(cfg.db_path)
    audit.record(db, "backup_restore", "cli", file=str(path), created_at=c.manifest.get("created_at"),
                 moved_aside=str(aside))
    missing = [r["vault_name"] for r in db.query("SELECT vault_name FROM quarantine WHERE status='quarantined'")
               if not (cfg.quarantine_dir / r["vault_name"]).exists()]
    db.close()
    return {"written": written, "moved_aside": str(aside), "previous": moved, "vault_files_missing": missing}
