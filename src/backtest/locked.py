"""The ONLY function allowed to touch the locked out-of-sample test set.

``run_locked_oos_test(reason)``:
  1. logs the call attempt (UTC time, reason, git commit, outcome) to the committed
     ``metadata/locked_test_log.json`` and to the SQLite audit log - every call,
     including refused ones;
  2. refuses without a non-empty written reason;
  3. refuses unless the current config values and frozen code match the LATEST
     freeze exactly (``verify_freeze``);
  4. only then reads data through ``splits.locked_test_end`` and runs the frozen
     strategies, policy and risk engine on the locked window.

It has NOT been run. Tests exercise it in a sandbox with an injected runner and
never read real locked-period data.
"""

from __future__ import annotations

import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from src.backtest import freeze as fz
from src.config import PROJECT_ROOT, load_config
from src.logging_utils.audit_log import AuditLog

LOCKED_LOG = PROJECT_ROOT / "metadata" / "locked_test_log.json"


class LockedTestRefused(PermissionError):
    """The locked test refused to run (no reason, no freeze, or changes since the freeze)."""


def _append(log_path: Path, rec: dict[str, Any]) -> int:
    log = json.loads(log_path.read_text()) if log_path.exists() else []
    log.append(rec)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    log_path.write_text(json.dumps(log, indent=2, default=str) + "\n")
    return len(log)


def locked_call_count(log_path: Path = LOCKED_LOG) -> dict[str, int]:
    """Number of logged calls, and how many actually ran."""
    log = json.loads(log_path.read_text()) if log_path.exists() else []
    return {"calls": len(log), "ran": sum(1 for r in log if r.get("outcome") == "ran")}


def _default_runner(cfg: dict[str, Any]) -> dict[str, Any]:  # pragma: no cover - never run in tests
    from src.backtest.phase4 import run_locked_window
    return run_locked_window(cfg)


def run_locked_oos_test(reason: str, *, cfg: dict[str, Any] | None = None,
                        runner: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
                        config_path: Path = fz.DEFAULT_CONFIG_PATH, root: Path = PROJECT_ROOT,
                        freeze_log: Path = fz.FREEZE_LOG, log_path: Path = LOCKED_LOG,
                        audit: AuditLog | None = None) -> dict[str, Any]:
    """Run the locked out-of-sample test (see module docstring)."""
    cfg = cfg or load_config(config_path)
    rec: dict[str, Any] = {"called_at_utc": datetime.now(timezone.utc).isoformat(),
                           "reason": (reason or "").strip()}
    try:
        rec["git_commit"] = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    except Exception:  # pragma: no cover
        rec["git_commit"] = "unknown"
    prior = locked_call_count(log_path)
    rec["previous_calls"], rec["previous_runs"] = prior["calls"], prior["ran"]

    def refuse(why: str, details: dict[str, Any] | None = None) -> None:
        rec.update({"outcome": "refused", "refusal": why, "details": details or {}})
        _append(log_path, rec)
        if audit is not None:
            audit.log_event(event_date=None, ticker=None, event="locked_test_refused",
                            values=rec, message=why)
        raise LockedTestRefused(why)

    if not rec["reason"]:
        refuse("a written reason is required for every locked-test call")
    v = fz.verify_freeze(config_path=config_path, root=root, log_path=freeze_log)
    if v.get("frozen") is None:
        refuse("no freeze recorded")
    rec["freeze"] = {"frozen_at_utc": v["frozen"]["frozen_at_utc"], "config_hash": v["frozen"]["config_hash"],
                     "code_hash": v["frozen"]["code_hash"]}
    if not v["ok"]:
        refuse("config or code changed since the latest freeze",
               {k: v[k] for k in ("config_changed", "changed_files", "added_files", "removed_files")})

    rec["outcome"] = "ran"
    n = _append(log_path, rec)
    if audit is not None:
        audit.log_event(event_date=None, ticker=None, event="locked_test_run", values=rec,
                        message=f"locked test call #{n}")
    result = (runner or _default_runner)(cfg)
    return {"call_number": n, "record": rec, "result": result}
