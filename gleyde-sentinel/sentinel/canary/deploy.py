"""Deploy bait files and register their tokens."""

from __future__ import annotations

import os
import random
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from sentinel.canary.baits import build_bait, new_token
from sentinel.canary.profiles import plan_placement
from sentinel.config import Config
from sentinel.db import Database, utcnow

# Decoys are dated this many days back, so they look like files that have been there a while.
BACKDATE_DAYS = (21, 240)


class CanaryError(Exception):
    pass


@dataclass
class Canary:
    id: int
    token: str
    path: str
    kind: str


@dataclass
class Placement:
    """Result of placing decoys in several folders."""
    placed: list[Canary] = field(default_factory=list)
    skipped: dict[str, str] = field(default_factory=dict)  # folder -> why nothing was placed there


def _names_for(cfg: Config, directory: str, index: int = 0, total: int = 1) -> list[str]:
    if cfg.canary.bait_files:
        return list(cfg.canary.bait_files)
    # Same rotation as plan_placement, so folder N of M gets the same mix either way.
    plan = plan_placement(cfg.canary.office_type, [f"{i}" for i in range(total)], cfg.canary.per_location)
    return plan[str(index)]


def deploy(cfg: Config, db: Database, directory: str | Path,
           names: list[str] | None = None, *, index: int = 0, total: int = 1) -> list[Canary]:
    """Write decoy files into ``directory``. Existing files are never overwritten.

    ``names`` defaults to ``[canary] bait_files`` or, when that is empty, to the office type's
    decoys (``index``/``total`` pick this folder's share when several folders get decoys)."""
    target = Path(directory).resolve()
    target.mkdir(parents=True, exist_ok=True)
    names = names or _names_for(cfg, str(target), index, total)
    planned = [(target / n) for n in names]
    clashes = [str(p) for p in planned if p.exists() or p.is_symlink()]
    if clashes:
        raise CanaryError("refusing to overwrite existing files: " + ", ".join(clashes))

    rng = random.Random()  # nosec B311 - picks a plausible file date, not a security use
    out: list[Canary] = []
    for path in planned:
        token = new_token()
        then = time.time() - rng.uniform(*BACKDATE_DAYS) * 86400
        kind, data = build_bait(path.name, token, cfg.canary.office_type,
                                created=datetime.fromtimestamp(then, timezone.utc))
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        try:
            os.utime(path, (then, then))
        except OSError:
            pass  # a share that refuses timestamps: the decoy just looks new
        cur = db.execute(
            "INSERT INTO canaries(token, path, kind, created_at) VALUES (?,?,?,?)",
            (token, str(path), kind, utcnow()),
        )
        out.append(Canary(int(cur.lastrowid or 0), token, str(path), kind))
    return out


def deploy_many(cfg: Config, db: Database, directories: list[str | Path]) -> Placement:
    """Place decoys in several folders, each with a different mix. A folder that cannot take them
    (missing, read-only, already has a file of that name) is skipped with the reason."""
    dirs = list(dict.fromkeys(str(Path(d).expanduser()) for d in directories))
    res = Placement()
    for i, d in enumerate(dirs):
        if not Path(d).is_dir():
            res.skipped[d] = "folder not found"
            continue
        mine = db.query("SELECT path FROM canaries WHERE active=1")
        if any(str(Path(r["path"]).parent) == str(Path(d).resolve()) for r in mine):
            res.skipped[d] = "already has decoy files (left as they are)"
            continue
        if not os.access(d, os.W_OK):
            res.skipped[d] = "no permission to write there"
            continue
        try:
            res.placed += deploy(cfg, db, d, index=i, total=len(dirs))
        except CanaryError as exc:
            res.skipped[d] = str(exc)
        except OSError as exc:
            res.skipped[d] = f"could not write: {exc.strerror or exc}"
    return res


# ---- where to put them -------------------------------------------------------------------------
NETWORK_FS = {"cifs", "smb", "smb2", "smb3", "smbfs", "nfs", "nfs4", "afpfs", "webdav", "fuse.sshfs", "davfs"}


def shared_drives() -> list[str]:
    """Mounted network shares this account can write to (Windows mapped drives, macOS /Volumes
    shares, Linux cifs/nfs mounts). Best effort: an empty list when none are found."""
    try:
        import psutil

        parts = psutil.disk_partitions(all=True)
    except Exception:
        return []
    out = []
    for p in parts:
        fstype = (p.fstype or "").lower()
        remote = "remote" in (p.opts or "").split(",") if sys.platform == "win32" else fstype in NETWORK_FS
        if remote and os.path.isdir(p.mountpoint) and os.access(p.mountpoint, os.W_OK):
            out.append(p.mountpoint)
    return sorted(set(out))


def suggested_locations(protected: list[str]) -> list[str]:
    """Where decoys should go: each protected (main) folder, the user's Documents, and any
    writable shared drive. Existing folders only, no duplicates."""
    home = Path.home()
    cands = [*protected, str(home / "Documents"), *shared_drives()]
    out: list[str] = []
    seen: set[str] = set()
    for c in cands:
        p = Path(c).expanduser()
        try:
            key = str(p.resolve())
        except OSError:
            continue
        if p.is_dir() and key not in seen:
            seen.add(key)
            out.append(key)
    return out
