"""Write a backtest window's signals and decision-policy evaluations to the audit log.

Called by ``main.py backtest`` after the frozen Phase 4 pipeline has run (presentation /
record-keeping only; nothing here feeds back into a result). Only rows inside the measured
window are written; warm-up rows before it and anything after it are not.
"""

from __future__ import annotations

from typing import Any

import pandas as pd

from src.logging_utils.audit_log import AuditLog


def log_window(audit: AuditLog, *, ticker: str, signals: pd.DataFrame, cond: pd.DataFrame,
               start: Any, end: Any, period: str) -> dict[str, int]:
    """Log every strategy signal and every combined-policy evaluation from ``start`` to ``end``."""
    start, end = pd.Timestamp(start), pd.Timestamp(end)
    window = f"{start.date()}..{end.date()}"
    audit.set_context(period=period, window=window)       # attribution (2026-12-03 audit fix H2)
    sig = signals[(signals["date"] >= start) & (signals["date"] <= end)]
    n_sig = audit.log_signals_bulk([{"session_date": r.date, "ticker": ticker, "strategy": r.strategy,
                                     "signal": r.signal, "strength": r.strength, "reason": r.reason,
                                     "system": r.strategy}
                                    for r in sig.itertuples()])
    c = cond.loc[start:end]
    rows = []
    for d, r in c.iterrows():
        action = "ENTRY_CONDITION" if r["entry_condition"] else "EXIT_CONDITION" if r["exit_condition"] else "NONE"
        rows.append({"session_date": d, "ticker": ticker, "system": "combined", "action": action,
                     "outcome": f"backtest:{period}", "reason": r["reason"],
                     "values": {"long_votes": int(r["long_votes"]), "exit_votes": int(r["exit_votes"]),
                                "avg_long_strength": None if pd.isna(r["avg_long_strength"])
                                else float(r["avg_long_strength"]), "conflict": bool(r["conflict"])}})
    return {"signals": n_sig, "decisions": audit.log_decisions_bulk(rows)}
