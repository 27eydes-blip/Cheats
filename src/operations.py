"""Operational settings (``config/operations.yaml``), merged over ``settings.yaml``.

``settings.yaml`` is frozen (its values are hashed by freeze #2), so the switches an
operator flips day to day - AI on/off, paper autonomy mode, the config kill switch,
explicit enabling of systems that failed validation - live in a separate file. This
module never writes either file.
"""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

import yaml

from src.config import PROJECT_ROOT

OPERATIONS_PATH = PROJECT_ROOT / "config" / "operations.yaml"
MODES = ("research_only", "human_approval", "auto_paper")
EFFORTS = ("low", "medium", "high", "xhigh", "max")
# Fail-safe defaults for any key a (partial) operations file leaves out.
DEFAULTS: dict[str, dict[str, Any]] = {
    "ai": {"enabled": False, "effort": "medium", "max_tokens": 4000, "timeout_seconds": 120,
           "refusal_fallback": True, "recent_sessions": 10},
    "paper": {"autonomy_mode": "research_only", "ticker": "GOOG", "system": "combined",
              "account_db": "logs/paper.sqlite", "validation_status": "metadata/validation_status.json",
              "enable_failed_systems": []},
}


class OperationsConfigError(ValueError):
    """Invalid operations configuration."""


def load_operations(cfg: dict[str, Any], path: str | Path | None = None) -> dict[str, Any]:
    """Return a COPY of ``cfg`` whose ``ai`` and ``paper`` sections include the operations file.

    Kill switches are OR-ed: ``paper.kill_switch`` is on if settings.yaml OR the operations
    file says so. Every other key in the operations file overrides settings.yaml.
    """
    p = Path(path) if path else OPERATIONS_PATH
    ops = yaml.safe_load(p.read_text(encoding="utf-8")) if p.exists() else {}
    ops = ops or {}
    out = copy.deepcopy(cfg)
    ai = {**DEFAULTS["ai"], **out.get("ai", {}), **{k: v for k, v in (ops.get("ai") or {}).items() if v is not None}}
    frozen_kill = bool(out.get("paper", {}).get("kill_switch", False))
    paper = {**DEFAULTS["paper"], **out.get("paper", {}), **(ops.get("paper") or {})}
    paper["kill_switch"] = frozen_kill or bool((ops.get("paper") or {}).get("kill_switch", False))
    out["ai"], out["paper"] = ai, paper
    out["_operations_path"] = str(p)
    _validate(out)
    return out


def _validate(cfg: dict[str, Any]) -> None:
    ai, paper = cfg["ai"], cfg["paper"]
    if paper.get("autonomy_mode") not in MODES:
        raise OperationsConfigError(f"paper.autonomy_mode must be one of {MODES}, got {paper.get('autonomy_mode')!r}")
    if ai.get("effort", "medium") not in EFFORTS:
        raise OperationsConfigError(f"ai.effort must be one of {EFFORTS}")
    if not isinstance(paper.get("enable_failed_systems", []), list):
        raise OperationsConfigError("paper.enable_failed_systems must be a list")
    if int(ai.get("max_tokens", 4000)) <= 0 or int(ai.get("recent_sessions", 10)) <= 0:
        raise OperationsConfigError("ai.max_tokens and ai.recent_sessions must be positive")
    if not isinstance(ai.get("enabled", False), bool):
        raise OperationsConfigError("ai.enabled must be true or false")
