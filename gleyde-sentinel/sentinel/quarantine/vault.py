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

# Directory-relative file operations (POSIX). Quarantine and restore run as root on files in folders that
# ordinary users own: everything after the scan verdict must act on the folder that was checked, not on a path
# string an attacker can re-point with a symlink in between (security review, release candidate, finding 1/3).
DIR_FD = all(f in os.supports_dir_fd for f in (os.open, os.stat, os.unlink, os.rename))
_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_DIRECTORY = getattr(os, "O_DIRECTORY", 0)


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


def _file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


class _Dir:
    """A folder pinned once, then used for every operation on one name in it.

    POSIX: opened component by component from the root with O_NOFOLLOW, so the open fails if any part of the
    canonical path has been replaced by a symlink; later calls go through ``dir_fd`` and cannot be redirected.
    Elsewhere (Windows): path-based, and :meth:`check` re-verifies that the folder still resolves to the same
    canonical path right before each destructive step (a narrower window, not none: see SECURITY-REVIEW.md).
    """

    def __init__(self, canonical: Path) -> None:
        self.path = canonical
        self.fd: int | None = None
        if DIR_FD:
            parts = canonical.parts
            fd = os.open(parts[0], os.O_RDONLY | _DIRECTORY)
            try:
                for part in parts[1:]:
                    nfd = os.open(part, os.O_RDONLY | _DIRECTORY | _NOFOLLOW, dir_fd=fd)
                    os.close(fd)
                    fd = nfd
            except BaseException:
                os.close(fd)
                raise
            self.fd = fd
        else:
            self.check()

    def close(self) -> None:
        if self.fd is not None:
            os.close(self.fd)
            self.fd = None

    def __enter__(self) -> "_Dir":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def check(self) -> None:
        if self.fd is None and Path(os.path.realpath(self.path)) != self.path:
            raise OSError(f"{self.path} changed (now resolves elsewhere): refusing")

    def _p(self, name: str) -> str:
        return name if self.fd is not None else str(self.path / name)

    def lstat(self, name: str) -> os.stat_result:
        self.check()
        return os.stat(self._p(name), dir_fd=self.fd, follow_symlinks=False)

    def open(self, name: str, flags: int, mode: int = 0o600) -> int:
        self.check()
        return os.open(self._p(name), flags | _NOFOLLOW | getattr(os, "O_BINARY", 0), mode, dir_fd=self.fd)

    def unlink(self, name: str) -> None:
        self.check()
        os.unlink(self._p(name), dir_fd=self.fd)

    def rename(self, src: str, dst: str) -> None:
        self.check()
        if self.fd is not None:
            os.rename(src, dst, src_dir_fd=self.fd, dst_dir_fd=self.fd)
        else:
            os.replace(self._p(src), self._p(dst))


def _same_file(a: os.stat_result, b: os.stat_result) -> bool:
    return (a.st_dev, a.st_ino) == (b.st_dev, b.st_ino)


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
                   scan_id: int | None = None, expected_sha256: str | None = None) -> QuarantineItem:
        """Move a flagged file into the vault and leave a placeholder.

        ``expected_sha256`` is the hash the scanner judged: a file that changed since (or a path that now
        leads somewhere else) is refused, so root never quarantines bytes nobody scanned.
        """
        # Resolve the directories but not the final component: a symlink must be refused, not followed.
        given = Path(os.path.abspath(path))
        name = given.name
        try:
            folder = _Dir(Path(os.path.realpath(given.parent)))
        except OSError as exc:
            raise QuarantineError(f"cannot open the folder of {given}: {exc}") from exc
        with folder:
            return self._quarantine_in(folder, name, score, reasons, scan_id, expected_sha256)

    def _quarantine_in(self, folder: _Dir, name: str, score: int, reasons: list[str], scan_id: int | None,
                       expected_sha256: str | None) -> QuarantineItem:
        src = folder.path / name
        try:
            st = folder.lstat(name)
        except OSError as exc:
            raise QuarantineError(f"cannot stat {src}: {exc}") from exc
        if not stat.S_ISREG(st.st_mode):
            raise QuarantineError(f"not a regular file: {src}")
        if st.st_size > self.cfg.quarantine.max_file_size:
            raise QuarantineError(f"file too large to quarantine ({st.st_size} bytes): {src}")

        try:  # bytes only, never executed; no symlink, no FIFO, and the very file that was stat'ed
            fd = folder.open(name, os.O_RDONLY | getattr(os, "O_NONBLOCK", 0))
        except OSError as exc:
            raise QuarantineError(f"cannot open {src}: {exc}") from exc
        with os.fdopen(fd, "rb") as fh:
            fst = os.fstat(fh.fileno())
            if not stat.S_ISREG(fst.st_mode) or not _same_file(fst, st):
                raise QuarantineError(f"{src} changed while it was being quarantined: refusing")
            data = fh.read()
        if placeholder.identify_bytes(data, self.placeholder_key) is not None:
            raise QuarantineError(f"refusing to quarantine a Sentinel placeholder: {src}")
        sha = hashlib.sha256(data).hexdigest()
        if expected_sha256 and sha != expected_sha256:
            raise QuarantineError(f"{src} is not the file that was scanned (its content changed): refusing")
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
            if not _same_file(folder.lstat(name), st):  # the name must still be the file that was read
                raise OSError("the file was replaced while it was being quarantined")
            folder.unlink(name)
        except OSError as exc:
            self.db.execute("DELETE FROM quarantine WHERE id=?", (qid,))
            self._drop_vault_file_if_unused(vault_name)
            raise QuarantineError(f"could not remove original {src}: {exc}") from exc

        chaos.point("quarantine.after_unlink")
        if self.cfg.quarantine.placeholder:
            try:
                self._write_placeholder(folder, name, st, marker)
            except OSError as exc:  # the file is safe in the vault; only the decoy is missing
                audit.record(self.db, "placeholder_skipped", "system", id=qid, path=str(src), error=str(exc))
        audit.record(self.db, "quarantine", "system", id=qid, sha256=sha, path=str(src), score=score)
        return self.get(qid)

    @staticmethod
    def _write_placeholder(folder: _Dir, name: str, st: os.stat_result, marker: bytes) -> None:
        # O_EXCL + O_NOFOLLOW in the pinned folder: never through a symlink, never over another file. Owner,
        # mode and times are set on the open file, not on a path.
        fd = folder.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            os.write(fd, marker)
            # Zero padding up to the original size (sparse: no disk cost, no content).
            os.ftruncate(fd, placeholder.placeholder_size(st.st_size))
            if os.chmod in os.supports_fd:
                os.chmod(fd, stat.S_IMODE(st.st_mode) & ~EXEC_BITS)
            if hasattr(os, "fchown") and hasattr(os, "geteuid") and os.geteuid() == 0:
                try:
                    os.fchown(fd, st.st_uid, st.st_gid)
                except OSError:
                    pass
            if os.utime in os.supports_fd:
                os.utime(fd, ns=(st.st_atime_ns, st.st_mtime_ns))
        finally:
            os.close(fd)
        if os.chmod not in os.supports_fd:  # Windows: no fd variants
            os.chmod(folder.path / name, stat.S_IMODE(st.st_mode) & ~EXEC_BITS)
        if os.utime not in os.supports_fd:
            os.utime(folder.path / name, ns=(st.st_atime_ns, st.st_mtime_ns))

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
        # Restore writes as root into a folder a user may own: pin the folder (no symlink anywhere on its
        # canonical path) and write through it, so a swapped folder cannot send the bytes somewhere else.
        parent = Path(os.path.realpath(dest.parent))
        if not to and parent != dest.parent:
            raise QuarantineError(f"the folder of {dest} now leads to {parent} (a link was put in its place): "
                                  "restore it with --to to a folder you choose")
        dest = parent / dest.name
        try:
            parent.mkdir(parents=True, exist_ok=True)
            folder = _Dir(parent)
        except OSError as exc:
            raise QuarantineError(f"cannot open {parent} safely: {exc}") from exc
        with folder:
            owner = self._check_restore_target(folder, dest, original, row, force)
            vault_path = self.dir / row["vault_name"]
            try:
                data = self._fernet.decrypt(vault_path.read_bytes())
            except FileNotFoundError as exc:
                raise QuarantineError(f"vault file missing: {vault_path}") from exc
            except InvalidToken as exc:
                raise QuarantineError("decryption failed: wrong quarantine key or tampered vault file") from exc
            if hashlib.sha256(data).hexdigest() != row["sha256"]:
                raise QuarantineError("integrity check failed: decrypted content hash mismatch")
            try:
                self._write_in(folder, dest.name, data, row["original_mode"], owner,
                               (row["original_atime"], row["original_mtime"]))
            except OSError as exc:
                raise QuarantineError(f"could not restore to {dest}: {exc}") from exc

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
    def _check_restore_target(folder: _Dir, dest: Path, original: Path, row: dict[str, Any],
                              force: bool) -> tuple[int, int] | None:
        """Refuse to overwrite anything but our own placeholder (unless forced). Returns the placeholder's
        owner, which is the original file's owner: the restored file goes back to that user, not to root."""
        try:
            st = folder.lstat(dest.name)
        except FileNotFoundError:
            return None
        except OSError as exc:
            raise QuarantineError(f"cannot check {dest}: {exc}") from exc
        ours = False
        if dest == original and row["placeholder_sha256"] and stat.S_ISREG(st.st_mode):
            try:
                fd = folder.open(dest.name, os.O_RDONLY | getattr(os, "O_NONBLOCK", 0))
                with os.fdopen(fd, "rb") as fh:
                    h = hashlib.sha256()
                    for chunk in iter(lambda: fh.read(1024 * 1024), b""):
                        h.update(chunk)
                ours = h.hexdigest() == row["placeholder_sha256"]
            except OSError:
                ours = False
        if not ours and not force:
            raise QuarantineError(
                f"{dest} exists and is not the Sentinel placeholder (changed since quarantine?);"
                " use --force to overwrite or --to to restore elsewhere"
            )
        return (st.st_uid, st.st_gid) if ours else None

    @staticmethod
    def _write_in(folder: _Dir, name: str, data: bytes, mode: int, owner: tuple[int, int] | None,
                  times: tuple[float, float]) -> None:
        """Atomic write of ``name`` inside the pinned folder: a new temp file (O_EXCL, no symlink), fsync,
        owner and mode on the open file, then rename over the name (which replaces a symlink, never follows it)."""
        tmp = f".sentinel-restore-{os.getpid()}-{os.urandom(6).hex()}"
        fd = folder.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            with os.fdopen(fd, "wb") as fh:
                fh.write(data)
                fh.flush()
                os.fsync(fh.fileno())
                if owner and hasattr(os, "fchown") and hasattr(os, "geteuid") and os.geteuid() == 0:
                    try:
                        os.fchown(fh.fileno(), *owner)
                    except OSError:
                        pass
                if os.chmod in os.supports_fd:
                    os.chmod(fh.fileno(), mode)
                if os.utime in os.supports_fd:
                    os.utime(fh.fileno(), times)
            if os.chmod not in os.supports_fd:
                os.chmod(folder.path / tmp, mode)
            folder.rename(tmp, name)
            if os.utime not in os.supports_fd:
                os.utime(folder.path / name, times)
        except BaseException:
            try:
                folder.unlink(tmp)
            except OSError:
                pass
            raise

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
