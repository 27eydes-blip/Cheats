"""Deploy bait files and register their tokens."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from sentinel.canary.baits import build_bait, new_token
from sentinel.config import Config
from sentinel.db import Database, utcnow


class CanaryError(Exception):
    pass


@dataclass
class Canary:
    id: int
    token: str
    path: str
    kind: str


def deploy(cfg: Config, db: Database, directory: str | Path,
           names: list[str] | None = None) -> list[Canary]:
    """Write bait files into ``directory``. Existing files are never overwritten."""
    target = Path(directory).resolve()
    target.mkdir(parents=True, exist_ok=True)
    names = names or list(cfg.canary.bait_files)
    planned = [(target / n) for n in names]
    clashes = [str(p) for p in planned if p.exists() or p.is_symlink()]
    if clashes:
        raise CanaryError("refusing to overwrite existing files: " + ", ".join(clashes))

    out: list[Canary] = []
    for path in planned:
        token = new_token()
        kind, data = build_bait(path.name, token)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        cur = db.execute(
            "INSERT INTO canaries(token, path, kind, created_at) VALUES (?,?,?,?)",
            (token, str(path), kind, utcnow()),
        )
        out.append(Canary(int(cur.lastrowid or 0), token, str(path), kind))
    return out
