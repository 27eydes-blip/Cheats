"""Which systems passed validation, and whether a system may place simulated orders.

FAIL-CLOSED. A system may place simulated orders only if
  (a) ``metadata/validation_status.json`` says it PASSED, or
  (b) the client listed it in ``paper.enable_failed_systems`` (config/operations.yaml).
A missing file, an unreadable file or a system that is not listed counts as FAILED.

Criterion (fixed here, applied to SAVED results; no backtest is re-run): a system PASSED
validation only if, in the VALIDATION period with the drawdown breaker OFF (signal quality),
its total return after costs beat buy-and-hold of the same ticker
  1. on GOOG (Phase 4), and
  2. on a majority of the Phase 5 tickers.
Everything else FAILED. On the Phase 4/5 results no system passes (see the reports).
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from src.config import PROJECT_ROOT

CRITERION = ("PASSED only if, in the validation period with the breaker OFF, total return after costs beat "
             "buy-and-hold of the same ticker on GOOG (Phase 4) AND on a majority of the Phase 5 tickers.")
PASSED, FAILED = "passed", "failed"


def _sha(path: Path) -> str | None:
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None


def build_status(phase4_path: Path, phase5_path: Path) -> dict[str, Any]:
    """Status of every system from the saved Phase 4 dashboard bundle and Phase 5 results."""
    p4 = json.loads(phase4_path.read_text())
    p5 = json.loads(phase5_path.read_text())
    n = len(p5["meta"]["tickers"])
    m = p4["validation"]["metrics"]
    bh = m["buy_and_hold_GOOG"]["total_return"]
    agg = {(r["system"], r["period"], r["breaker"]): r for r in p5["aggregate"]}
    systems: dict[str, Any] = {}
    for s in p4["systems"]:
        tr = m.get(f"{s}|off", {}).get("total_return")
        beat_goog = tr is not None and tr > bh
        a = agg.get((s, "validation", "off"))
        beaten = int(a["beat_bh_return"]) if a else 0
        ok = beat_goog and beaten * 2 > n
        systems[s] = {"status": PASSED if ok else FAILED,
                      "evidence": {"validation_total_return_breaker_off": tr, "buy_and_hold_GOOG": bh,
                                   "beat_goog": beat_goog, "phase5_tickers_beaten": beaten, "phase5_tickers": n}}
    return {"generated_at_utc": datetime.now(timezone.utc).isoformat(), "criterion": CRITERION,
            "sources": {str(phase4_path.relative_to(PROJECT_ROOT)) if phase4_path.is_relative_to(PROJECT_ROOT)
                        else str(phase4_path): _sha(phase4_path),
                        str(phase5_path.relative_to(PROJECT_ROOT)) if phase5_path.is_relative_to(PROJECT_ROOT)
                        else str(phase5_path): _sha(phase5_path)},
            "systems": systems}


def load_status(path: Path) -> dict[str, Any]:
    """Saved status, or an empty record (everything FAILED) if missing or unreadable."""
    try:
        data = json.loads(Path(path).read_text())
        return data if isinstance(data.get("systems"), dict) else {"systems": {}}
    except (OSError, ValueError, AttributeError):
        return {"systems": {}}


def system_status(status: dict[str, Any], system: str) -> str:
    """PASSED or FAILED (unknown -> FAILED)."""
    rec = status.get("systems", {}).get(system)
    return PASSED if isinstance(rec, dict) and rec.get("status") == PASSED else FAILED


def order_permission(system: str, status: dict[str, Any], enable_failed: list[str]) -> tuple[bool, str]:
    """Whether ``system`` may place simulated orders, and why."""
    if system_status(status, system) == PASSED:
        return True, f"{system} passed validation"
    if system in enable_failed:
        return True, f"{system} FAILED validation but is explicitly enabled in paper.enable_failed_systems"
    return False, (f"{system} failed validation (or has no validation record); simulated orders are disabled "
                   "unless it is listed in paper.enable_failed_systems")
