"""Config + code freeze for the locked out-of-sample test.

``freeze()`` records SHA-256 hashes of (a) the configuration VALUES (parsed
YAML, canonical JSON, so comment edits do not matter) and (b) every source file
that defines signals, decisions, risk, splits and backtesting. Every freeze is
appended to ``metadata/freeze_log.json`` with a UTC timestamp, the git commit
and a reason. ``verify_freeze()`` recomputes the hashes and reports any change;
``run_locked_oos_test()`` refuses to run unless they match the latest freeze.
"""

from __future__ import annotations

import hashlib
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml

from src.config import DEFAULT_CONFIG_PATH, PROJECT_ROOT

FROZEN_CODE_DIRS = ("src/indicators", "src/strategies", "src/engine", "src/risk", "src/backtest")
FROZEN_CODE_FILES = ("src/data/splits.py", "src/config.py")
FREEZE_LOG = PROJECT_ROOT / "metadata" / "freeze_log.json"


def config_hash(path: Path = DEFAULT_CONFIG_PATH) -> str:
    """Hash of the configuration values (canonical JSON of the parsed YAML)."""
    values = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    return hashlib.sha256(json.dumps(values, sort_keys=True, default=str).encode()).hexdigest()


def code_files(root: Path = PROJECT_ROOT) -> list[Path]:
    """Every frozen source file, sorted."""
    files = [p for d in FROZEN_CODE_DIRS for p in (root / d).rglob("*.py")]
    files += [root / f for f in FROZEN_CODE_FILES]
    return sorted(set(files))


def code_hashes(root: Path = PROJECT_ROOT) -> dict[str, str]:
    """Per-file SHA-256 of the frozen code."""
    return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in code_files(root)}


def _combined(hashes: dict[str, str]) -> str:
    return hashlib.sha256(json.dumps(hashes, sort_keys=True).encode()).hexdigest()


def _git_commit(root: Path) -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    except Exception:  # pragma: no cover
        return "unknown"


def load_freeze_log(log_path: Path = FREEZE_LOG) -> list[dict[str, Any]]:
    """All freeze records (oldest first)."""
    return json.loads(log_path.read_text(encoding="utf-8")) if log_path.exists() else []


def freeze(reason: str, *, config_path: Path = DEFAULT_CONFIG_PATH, root: Path = PROJECT_ROOT,
           log_path: Path = FREEZE_LOG) -> dict[str, Any]:
    """Record a new freeze. A non-empty written reason is required."""
    if not reason or not reason.strip():
        raise ValueError("a written reason is required to freeze")
    files = code_hashes(root)
    rec = {"frozen_at_utc": datetime.now(timezone.utc).isoformat(), "git_commit": _git_commit(root),
           "reason": reason.strip(), "config_hash": config_hash(config_path),
           "code_hash": _combined(files), "code_files": files}
    log = load_freeze_log(log_path)
    log.append(rec)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    log_path.write_text(json.dumps(log, indent=2) + "\n", encoding="utf-8")
    return rec


def verify_freeze(*, config_path: Path = DEFAULT_CONFIG_PATH, root: Path = PROJECT_ROOT,
                  log_path: Path = FREEZE_LOG) -> dict[str, Any]:
    """Compare current config/code with the LATEST freeze.

    Returns ``{"ok": bool, "frozen": record|None, "config_changed": bool,
    "changed_files": [...], "added_files": [...], "removed_files": [...]}``.
    """
    log = load_freeze_log(log_path)
    if not log:
        return {"ok": False, "frozen": None, "reason": "no freeze recorded"}
    last = log[-1]
    now = code_hashes(root)
    old = last["code_files"]
    res = {"frozen": last,
           "config_changed": config_hash(config_path) != last["config_hash"],
           "changed_files": sorted(f for f in now if f in old and now[f] != old[f]),
           "added_files": sorted(set(now) - set(old)),
           "removed_files": sorted(set(old) - set(now))}
    res["ok"] = not (res["config_changed"] or res["changed_files"] or res["added_files"]
                     or res["removed_files"])
    return res
