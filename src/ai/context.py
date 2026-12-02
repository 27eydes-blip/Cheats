"""Deterministic JSON inputs for the AI layer.

These functions only reshape numbers that deterministic code has already computed
(signals, policy votes, indicator values, risk status, backtest metrics). They do no
trading logic and import nothing from the order path.
"""

from __future__ import annotations

import math
from typing import Any

import pandas as pd


def _num(v: Any, nd: int = 4) -> Any:
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return v
    return None if not math.isfinite(f) else round(f, nd)


def market_context(*, ticker: str, session_date: Any, signals: pd.DataFrame, policy_row: dict[str, Any],
                   indicators: pd.DataFrame, risk_status: dict[str, Any], account: dict[str, Any],
                   validation_status: dict[str, Any], mode: str, recent_sessions: int) -> dict[str, Any]:
    """Input for a market analysis.

    Args:
        signals: Long signal table (date, strategy, signal, strength, reason) up to ``session_date``.
        policy_row: Decision-policy votes and outcome for ``session_date``.
        indicators: Indicator table indexed by date (already computed), up to ``session_date``.
        risk_status: Risk-engine state (kill switch, breaker, halts, rejections today).
        account: Paper account state (cash, position, equity).
        validation_status: Pass/fail status of every system (fail-closed record).
    """
    d = pd.Timestamp(session_date)
    sig = signals[signals["date"] <= d]
    dates = sorted(sig["date"].unique())[-recent_sessions:]
    recent = sig[sig["date"].isin(dates)]
    today = recent[recent["date"] == d]
    history = {name: [{"date": str(pd.Timestamp(r.date).date()), "signal": _num(r.signal, 0),
                       "strength": _num(r.strength, 3)} for r in g.itertuples()]
               for name, g in recent.groupby("strategy", sort=False)}
    ind = indicators.loc[:d].tail(recent_sessions)
    return {
        "purpose": "research summary only; this output can never place, approve or size an order",
        "ticker": ticker,
        "session_date": str(d.date()),
        "autonomy_mode": mode,
        "strategies": [str(s) for s in today["strategy"]],
        "signals_today": [{"strategy": r.strategy, "signal": _num(r.signal, 0), "strength": _num(r.strength, 3),
                           "reason": r.reason} for r in today.itertuples()],
        "signal_history": history,
        "decision_policy": {k: _num(v) if not isinstance(v, (str, bool)) else v for k, v in policy_row.items()},
        "indicators": [{"date": str(i.date()), **{c: _num(v) for c, v in row.items()}}
                       for i, row in ind.iterrows()],
        "risk_engine": risk_status,
        "paper_account": {k: _num(v) if not isinstance(v, str) else v for k, v in account.items()},
        "validation_status": validation_status,
        "signal_semantics": "+1 long, 0 no view, -1 bearish/exit vote (shorting is disabled: maps to flat)",
    }


def backtest_facts(phase4: dict[str, Any] | None, phase5: dict[str, Any] | None) -> dict[str, Any]:
    """Deterministic facts for a backtest review, from SAVED Phase 4 / Phase 5 results.

    ``beat_buy_and_hold`` = systems that beat buy-and-hold of the same ticker after costs on
    total return in BOTH development and validation with the breaker OFF, on GOOG (Phase 4)
    AND on a majority of Phase 5 tickers. This is the bar the reports already use.
    """
    systems: list[str] = []
    goog: dict[str, Any] = {}
    if phase4:
        systems = list(phase4.get("systems", []))
        for split in ("development", "validation"):
            m = phase4[split]["metrics"]
            bh = m.get("buy_and_hold_GOOG", {}).get("total_return")
            goog[split] = {"buy_and_hold_GOOG": _num(bh),
                           **{s: {"total_return_breaker_off": _num(m.get(f"{s}|off", {}).get("total_return")),
                                  "total_return_breaker_on": _num(m.get(f"{s}|on", {}).get("total_return")),
                                  "trades_breaker_off": m.get(f"{s}|off", {}).get("n_trades")}
                              for s in systems}}
    multi: dict[str, Any] = {}
    if phase5:
        n = len(phase5["meta"]["tickers"])
        if not systems:
            systems = sorted({r["system"] for r in phase5["aggregate"]})
        for r in phase5["aggregate"]:
            multi.setdefault(r["system"], {})[f"{r['period']}|breaker_{r['breaker']}"] = {
                "tickers_beaten": r["beat_bh_return"], "tickers": n,
                "median_excess_return": _num(r["median_excess_return"]),
                "median_random_percentile": _num(r.get("median_random_pct"), 1)}
    beat = []
    for s in systems:
        ok_goog = bool(goog) and all(
            goog[p][s]["total_return_breaker_off"] is not None and goog[p]["buy_and_hold_GOOG"] is not None
            and goog[p][s]["total_return_breaker_off"] > goog[p]["buy_and_hold_GOOG"]
            for p in ("development", "validation"))
        ok_multi = bool(multi) and all(
            multi.get(s, {}).get(f"{p}|breaker_off", {}).get("tickers_beaten", 0) * 2
            > multi.get(s, {}).get(f"{p}|breaker_off", {}).get("tickers", 1)
            for p in ("development", "validation"))
        if ok_goog and ok_multi:
            beat.append(s)
    return {"purpose": "plain-English review of deterministic results; no trading advice",
            "systems": systems, "beat_buy_and_hold": beat,
            "definition_of_beat": "total return after costs above buy-and-hold of the same ticker, breaker OFF, "
                                  "in BOTH development and validation, on GOOG and on a majority of Phase 5 tickers",
            "goog_phase4": goog, "multi_ticker_phase5": multi,
            "notes": ["The locked out-of-sample test has not been run.",
                      "Survivorship bias: the Phase 5 universe is today's large caps and ETFs.",
                      "Random-entry percentiles with fewer than 5 trades are not meaningful (n/a).",
                      "Breaker OFF = signal quality; the breaker stays tripped once tripped."]}
