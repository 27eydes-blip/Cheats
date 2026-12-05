"""Encrypted quarantine vault with stealth placeholders.

Quarantined files are encrypted with Fernet (AES-128-CBC + HMAC-SHA256), stored
as ``<sha256>.bin`` with mode 0600 (no execute bits) and recorded in SQLite.
A placeholder with the same name, size and timestamps is left at the original
path: it is a sparse zero-filled file with execute bits removed, so it cannot
run and holds none of the original content.
"""

from __future__ import annotations

import hashlib
import json
import os
import stat
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from sentinel import audit, chaos, keystore
from sentinel.config import Config
from sentinel.db import Database, fs_raw, utcnow
from sentinel.quarantine import placeholder

EXEC_BITS = stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH


class QuarantineError(Exception):
    pass


@dataclass
class QuarantineItem:
    id: int
    sha256: str
    original_path: str
    vault_name: str
    size: int
    score: int
    reasons: list[str]
    status: str
    quarantined_at: str
    restored_at: str | None
    scan_id: int | None

    @classmethod
    def from_row(cls, r: dict[str, Any]) -> "QuarantineItem":
        return cls(
            id=r["id"], sha256=r["sha256"], original_path=r["original_path"], vault_name=r["vault_name"],
            size=r["size"], score=r["score"], reasons=json.loads(r["reasons"]), status=r["status"],
            quarantined_at=r["quarantined_at"], restored_at=r["restored_at"], scan_id=r["scan_id"],
        )


def _read_regular(path: Path) -> bytes:
    """Read a regular file without following a symlink or blocking on a FIFO."""
    flags = (os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
             | getattr(os, "O_BINARY", 0))
    try:
        fd = os.open(path, flags)
    except OSError as exc:
        raise QuarantineError(f"cannot open {path}: {exc}") from exc
    with os.fdopen(fd, "rb") as fh:
        if not stat.S_ISREG(os.fstat(fh.fileno()).st_mode):
            raise QuarantineError(f"not a regular file: {path}")
        return fh.read()


def _file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


class QuarantineVault:
    def __init__(self, cfg: Config, db: Database) -> None:
        self.cfg = cfg
        self.db = db
        cfg.ensure_dirs()
        self.dir = cfg.quarantine_dir
        try:
            info = keystore.get_key(cfg)
            keystore.check_fingerprint(db, info.key)
        except keystore.KeyUnavailable as exc:
            raise QuarantineError(str(exc)) from exc
        self.key_source = info.source
        self.key_warning = info.warning
        self._fernet = Fernet(info.key)
        self.placeholder_key = placeholder.derive_key(info.key)

    # ---- quarantine ----------------------------------------------------
    def quarantine(self, path: str | Path, score: int, reasons: list[str],
                   scan_id: int | None = None) -> QuarantineItem:
        # Resolve the directories but not the final component: a symlink must be
        # refused, not followed to its target.
        given = Path(os.path.abspath(path))
        src = Path(os.path.realpath(given.parent)) / given.name
        try:
            st = os.lstat(src)
        except OSError as exc:
            raise QuarantineError(f"cannot stat {src}: {exc}") from exc
        if not stat.S_ISREG(st.st_mode):
            raise QuarantineError(f"not a regular file: {src}")
        if st.st_size > self.cfg.quarantine.max_file_size:
            raise QuarantineError(f"file too large to quarantine ({st.st_size} bytes): {src}")

        data = _read_regular(src)  # bytes only, never executed
        if placeholder.identify_bytes(data, self.placeholder_key) is not None:
            raise QuarantineError(f"refusing to quarantine a Sentinel placeholder: {src}")
        sha = hashlib.sha256(data).hexdigest()
        vault_name = f"{sha}.bin"
        vault_path = self.dir / vault_name
        if not vault_path.exists():
            self._atomic_write(vault_path, self._fernet.encrypt(data), 0o600)
        del data
        chaos.point("quarantine.after_vault")

        marker = placeholder.make_marker(self.placeholder_key, sha)
        placeholder_sha = (placeholder.placeholder_sha256(marker, st.st_size)
                           if self.cfg.quarantine.placeholder else None)
        cur = self.db.execute(
            "INSERT INTO quarantine(scan_id, sha256, original_path, vault_name, size, score, reasons,"
            " original_mode, original_mtime, original_atime, placeholder_sha256, status, quarantined_at,"
            " original_path_raw) VALUES (?,?,?,?,?,?,?,?,?,?,?, 'quarantined', ?, ?)",
            (scan_id, sha, str(src), vault_name, st.st_size, score, json.dumps(reasons),
             stat.S_IMODE(st.st_mode), st.st_mtime, st.st_atime, placeholder_sha, utcnow(), fs_raw(src)),
        )
        qid = int(cur.lastrowid or 0)
        chaos.point("quarantine.after_record")

        try:
            os.unlink(src)
        except OSError as exc:
            self.db.execute("DELETE FROM quarantine WHERE id=?", (qid,))
            self._drop_vault_file_if_unused(vault_name)
            raise QuarantineError(f"could not remove original {src}: {exc}") from exc

        chaos.point("quarantine.after_unlink")
        if self.cfg.quarantine.placeholder:
            self._write_placeholder(src, st, marker)
        audit.record(self.db, "quarantine", "system", id=qid, sha256=sha, path=str(src), score=score)
        return self.get(qid)

    def _write_placeholder(self, path: Path, st: os.stat_result, marker: bytes) -> None:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o600)
        try:
            os.write(fd, marker)
            # Zero padding up to the original size (sparse: no disk cost, no content).
            os.ftruncate(fd, placeholder.placeholder_size(st.st_size))
        finally:
            os.close(fd)
        os.chmod(path, stat.S_IMODE(st.st_mode) & ~EXEC_BITS)
        if hasattr(os, "chown") and hasattr(os, "geteuid") and os.geteuid() == 0:
            try:
                os.chown(path, st.st_uid, st.st_gid)
            except OSError:
                pass
        os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns))

    # ---- crash recovery --------------------------------------------------
    def recover(self) -> dict[str, int]:
        """Clean up after a crash in the middle of ``quarantine`` (Phase 3C chaos tests).

        * a record whose original file is still there, unchanged and not a placeholder: the crash
          came before the original was removed, so the quarantine never happened. The record is
          rolled back (audited), and the next scan quarantines the file again;
        * a record whose original is gone and has no placeholder: the crash came after the original
          was removed. The file is safe in the vault, so only the placeholder is missing. Nothing to do;
        * temporary files of an interrupted vault write are removed.
        A record whose vault file is missing is left alone and reported by doctor (that is data loss).
        """
        out = {"rolled_back": 0, "temp_removed": 0}
        for row in self.db.query("SELECT * FROM quarantine WHERE status='quarantined' ORDER BY id DESC LIMIT 1000"):
            orig = (Path(os.fsdecode(bytes.fromhex(row["original_path_raw"]))) if row.get("original_path_raw")
                    else Path(row["original_path"]))
            try:
                if not orig.is_file() or orig.is_symlink() or os.path.getsize(orig) != row["size"]:
                    continue
                if _file_sha256(orig) != row["sha256"]:
                    continue
            except OSError:
                continue
            self.db.execute("UPDATE quarantine SET status='rolled_back' WHERE id=? AND status='quarantined'",
                            (row["id"],))
            audit.record(self.db, "quarantine_rollback", "system", id=row["id"], sha256=row["sha256"],
                         path=str(orig), why="interrupted before the original was removed")
            out["rolled_back"] += 1
        now = time.time()
        for tmp in self.dir.glob(".sentinel-*"):
            try:
                if now - tmp.stat().st_mtime > 300:
                    tmp.unlink()
                    out["temp_removed"] += 1
            except OSError:
                pass
        return out

    # ---- restore -------------------------------------------------------
    def restore(self, qid: int, to: str | Path | None = None, force: bool = False, actor: str = "cli") -> Path:
        row = self.db.query_one("SELECT * FROM quarantine WHERE id=?", (qid,))
        if row is None:
            raise QuarantineError(f"no quarantine record #{qid}")
        if row["status"] != "quarantined":
            raise QuarantineError(f"record #{qid} is already {row['status']}")
        original = (Path(os.fsdecode(bytes.fromhex(row["original_path_raw"]))) if row.get("original_path_raw")
                    else Path(row["original_path"]))
        dest = Path(to).resolve() if to else original

        if dest.exists() or dest.is_symlink():
            is_our_placeholder = (
                dest == original
                and row["placeholder_sha256"]
                and dest.is_file() and not dest.is_symlink()
                and _file_sha256(dest) == row["placeholder_sha256"]
            )
            if not is_our_placeholder and not force:
                raise QuarantineError(
                    f"{dest} exists and is not the Sentinel placeholder (changed since quarantine?);"
                    " use --force to overwrite or --to to restore elsewhere"
                )

        vault_path = self.dir / row["vault_name"]
        try:
            data = self._fernet.decrypt(vault_path.read_bytes())
        except FileNotFoundError as exc:
            raise QuarantineError(f"vault file missing: {vault_path}") from exc
        except InvalidToken as exc:
            raise QuarantineError("decryption failed: wrong quarantine key or tampered vault file") from exc
        if hashlib.sha256(data).hexdigest() != row["sha256"]:
            raise QuarantineError("integrity check failed: decrypted content hash mismatch")

        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.is_symlink():
            dest.unlink()
        self._atomic_write(dest, data, row["original_mode"])
        os.utime(dest, (row["original_atime"], row["original_mtime"]))

        self.db.execute(
            "UPDATE quarantine SET status='restored', restored_at=?, restored_to=? WHERE id=?",
            (utcnow(), str(dest), qid),
        )
        self._drop_vault_file_if_unused(row["vault_name"])
        audit.record(self.db, "restore", actor, id=qid, sha256=row["sha256"], to=str(dest), forced=force)
        return dest

    # ---- queries -------------------------------------------------------
    def get(self, qid: int) -> QuarantineItem:
        row = self.db.query_one("SELECT * FROM quarantine WHERE id=?", (qid,))
        if row is None:
            raise QuarantineError(f"no quarantine record #{qid}")
        return QuarantineItem.from_row(row)

    def list(self, include_restored: bool = False) -> list[QuarantineItem]:
        sql = "SELECT * FROM quarantine"
        if not include_restored:
            sql += " WHERE status='quarantined'"
        return [QuarantineItem.from_row(r) for r in self.db.query(sql + " ORDER BY id")]

    # ---- helpers -------------------------------------------------------
    def _drop_vault_file_if_unused(self, vault_name: str) -> None:
        still = self.db.query_one(
            "SELECT 1 AS x FROM quarantine WHERE vault_name=? AND status='quarantined'", (vault_name,)
        )
        if not still:
            (self.dir / vault_name).unlink(missing_ok=True)

    @staticmethod
    def _atomic_write(path: Path, data: bytes, mode: int) -> None:
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".sentinel-")
        try:
            with os.fdopen(fd, "wb") as fh:
                fh.write(data)
                fh.flush()
                os.fsync(fh.fileno())
            os.chmod(tmp, mode)
            os.replace(tmp, path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
