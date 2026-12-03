"""Audit fix L6: warn when the installed library versions differ from the tested ones."""

from __future__ import annotations

import warnings
from importlib.metadata import PackageNotFoundError, version

from src.config import PROJECT_ROOT


def pinned() -> dict[str, str]:
    out = {}
    for line in (PROJECT_ROOT / "requirements.lock").read_text().splitlines():
        line = line.split("#")[0].strip()
        if "==" in line:
            name, v = line.split("==")
            out[name.strip()] = v.strip()
    return out


def test_lock_file_lists_every_requirement():
    req = {ln.split(">=")[0].strip().lower().replace("-", "_") for ln in
           (PROJECT_ROOT / "requirements.txt").read_text().splitlines() if ln.strip() and not ln.startswith("#")}
    lock = {k.lower().replace("-", "_") for k in pinned()}
    assert req <= lock, req - lock


def test_installed_versions_match_the_lock_file():
    diff = []
    for name, want in pinned().items():
        try:
            have = version(name)
        except PackageNotFoundError:
            have = "not installed"
        if have != want:
            diff.append(f"{name}: tested {want}, installed {have}")
    if diff:
        warnings.warn("library versions differ from requirements.lock (results may differ): " + "; ".join(diff))
