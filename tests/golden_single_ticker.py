"""Byte-level fingerprint of the single-ticker backtester (Phase 10 guard).

``fingerprints()`` runs the frozen single-ticker backtester on SYNTHETIC data in a fixed set of
configurations (strategy and combined systems, breaker on/off, no risk engine) and hashes every
output: equity, cash, shares, orders, notes, trades, fills, decisions and risk events, serialised
with full float precision. ``tests/golden/single_ticker_hashes.json`` was written from commit
cae6da2 (freeze #4), before any Phase 10 code existed; the test recomputes and compares.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

import numpy as np
import pandas as pd

from src.backtest.backtester import run_backtest
from src.backtest.phase4 import _prepare, run_system, system_names
from src.config import load_config
from src.data.splits import history_through
from src.data.calendar import trading_sessions


def synthetic(ticker: str) -> pd.DataFrame:
    """Deterministic synthetic bars (seed from SHA-256 of the ticker, not Python's salted hash)."""
    idx = trading_sessions(pd.Timestamp("2004-08-19"), pd.Timestamp("2026-12-01"))
    rng = np.random.default_rng(int(hashlib.sha256(ticker.encode()).hexdigest()[:8], 16))
    if ticker == "^IRX":
        return pd.DataFrame({"close": np.clip(2 + np.cumsum(rng.normal(0, 0.02, len(idx))), 0, 6)}, index=idx)
    c = 50 * np.exp(np.cumsum(rng.normal(0.0004, 0.018, len(idx))))
    o = c * np.exp(rng.normal(0, 0.004, len(idx)))
    return pd.DataFrame({"open": o, "high": np.maximum(o, c) * 1.006, "low": np.minimum(o, c) * 0.994,
                         "close": c, "volume": rng.lognormal(16, 0.3, len(idx))}, index=idx)


def _h(obj: Any) -> str:
    if isinstance(obj, (pd.Series, pd.DataFrame)):
        s = obj.to_csv(float_format="%.17g")
    else:
        s = json.dumps(obj, default=str, sort_keys=True)
    return hashlib.sha256(s.encode()).hexdigest()


def _result_hash(r) -> str:
    parts = [r.equity, r.cash, r.shares, r.orders, r.notes, r.trades, r.fills, r.decisions,
             [{k: v for k, v in e.items()} for e in r.risk_events], r.traded_notional]
    return hashlib.sha256("|".join(_h(p) for p in parts).encode()).hexdigest()


def fingerprints() -> dict[str, str]:
    cfg = load_config()
    out: dict[str, str] = {}
    data = {t: history_through(synthetic(t), cfg, "validation") for t in ("GOOG", "SPY", "QQQ", "^IRX")}
    inp = _prepare(cfg, "validation", data["GOOG"], data["SPY"], data["QQQ"], data["^IRX"],
                   pd.Timestamp("2017-12-28"), pd.Timestamp("2022-06-10"))
    for name in system_names():
        for breaker in (True, False):
            out[f"{name}|{'on' if breaker else 'off'}"] = _result_hash(run_system(inp, cfg, name, breaker))
    rng = np.random.default_rng(11)
    bars = data["GOOG"]
    entry = pd.Series(rng.random(len(bars)) < 0.03, index=bars.index)
    exit_ = pd.Series(rng.random(len(bars)) < 0.03, index=bars.index)
    for use_risk in (True, False):
        r = run_backtest("rand", bars, entry, exit_, "2010-01-04", "2016-12-30", cfg, rf=inp.rf, use_risk=use_risk)
        out[f"random_schedule|risk_{use_risk}"] = _result_hash(r)
    return out


if __name__ == "__main__":
    print(json.dumps(fingerprints(), indent=1))
