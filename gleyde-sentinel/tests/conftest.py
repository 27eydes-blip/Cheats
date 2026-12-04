from __future__ import annotations

from pathlib import Path

import pytest

from sentinel.config import Config
from sentinel.db import Database
from sentinel.testdata import generate


@pytest.fixture
def cfg(tmp_path: Path) -> Config:
    c = Config(data_dir=tmp_path / "state")
    # pytest's tmp dirs live under /tmp, which is itself an "odd location";
    # the odd-location check has its own tests.
    c.scanner.odd_locations = []
    c.ensure_dirs()
    return c


@pytest.fixture
def db(cfg: Config):
    d = Database(cfg.db_path)
    yield d
    d.close()


@pytest.fixture
def samples(tmp_path: Path, cfg: Config) -> dict[str, Path]:
    out = generate(tmp_path / "samples")
    cfg.scanner.blocklist_path = str(out["_blocklist"])
    return out
