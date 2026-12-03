"""Provenance stamp for saved results (2026-12-03 audit fix M6).

Every saved result bundle, run-registry entry and final report carries the git commit, the
freeze it ran under (number, code hash, config hash, and whether the code still verifies), the
current config hash, the audit-log run id and the SHA-256 of each processed data file it read
(taken from ``metadata/data_log.json``, the same hash ``load_processed`` checks before use).
"""

from __future__ import annotations

import subprocess
from datetime import datetime, timezone
from typing import Any, Iterable

from src.config import PROJECT_ROOT


def _commit() -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=PROJECT_ROOT, text=True,
                                       stderr=subprocess.DEVNULL).strip()
    except Exception:
        return "unknown"


def _dirty() -> bool | None:
    try:
        out = subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=no"], cwd=PROJECT_ROOT,
                                      text=True, stderr=subprocess.DEVNULL)
        return bool(out.strip())
    except Exception:
        return None


def data_hashes(cfg: dict[str, Any], tickers: Iterable[str]) -> dict[str, str | None]:
    """Processed-file SHA-256 per ticker, as recorded at validation time."""
    from src.data import loader
    ds = loader.load_data_log(cfg).get("datasets", {})
    return {t: ds.get(t, {}).get("validation", {}).get("processed_file_sha256") for t in tickers}


def provenance(cfg: dict[str, Any], tickers: Iterable[str], *, run_id: str | None = None) -> dict[str, Any]:
    """The provenance stamp (JSON-safe)."""
    from src.backtest import freeze as fz
    log = fz.load_freeze_log()
    last = log[-1] if log else {}
    try:
        v = fz.verify_freeze()
        verified = bool(v.get("ok"))
    except Exception:
        verified = False
    return {"stamped_at_utc": datetime.now(timezone.utc).isoformat(), "git_commit": _commit(),
            "git_uncommitted_changes": _dirty(), "audit_run_id": run_id,
            "freeze_number": len(log), "freeze_code_hash": last.get("code_hash"),
            "freeze_config_hash": last.get("config_hash"), "freeze_verified": verified,
            "config_hash": fz.config_hash(), "data_sha256": data_hashes(cfg, list(dict.fromkeys(tickers)))}
