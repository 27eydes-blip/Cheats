"""End-to-end smoke test of the Phase 4 pipeline on SYNTHETIC data (no real data read).

Guards against crashes in orchestration, reporting and charts before any real
development/validation result is computed."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from src.backtest import phase4
from src.config import load_config
from src.data.calendar import trading_sessions

CFG = load_config()


def synthetic(ticker: str) -> pd.DataFrame:
    idx = trading_sessions(pd.Timestamp("2004-08-19"), pd.Timestamp("2026-12-01"))
    rng = np.random.default_rng(abs(hash(ticker)) % 2**32 if ticker != "^IRX" else 1)
    if ticker == "^IRX":
        return pd.DataFrame({"close": np.clip(2 + np.cumsum(rng.normal(0, 0.02, len(idx))), 0, 6)}, index=idx)
    c = 50 * np.exp(np.cumsum(rng.normal(0.0004, 0.018, len(idx))))
    o = c * np.exp(rng.normal(0, 0.004, len(idx)))
    return pd.DataFrame({"open": o, "high": np.maximum(o, c) * 1.006, "low": np.minimum(o, c) * 0.994,
                         "close": c, "volume": rng.lognormal(16, 0.3, len(idx))}, index=idx)


@pytest.fixture
def fake_data(monkeypatch):
    frames = {t: synthetic(t) for t in ("GOOG", "SPY", "QQQ", "^IRX")}
    monkeypatch.setattr(phase4, "load_processed", lambda cfg, t: frames[t].copy())
    # shorten robustness to keep the test fast: one strategy, plus the policy
    from src.strategies import registry
    monkeypatch.setattr(phase4, "REGISTRY", {"rsi": registry.REGISTRY["rsi"]})
    return frames


def test_phase4_pipeline_end_to_end_on_synthetic_data(fake_data, tmp_path):
    out = phase4.run_phase4(CFG, seeds=3, procs=1, out_dir=tmp_path, audit_path=tmp_path / "a.sqlite",
                            require_freeze=False, registry_path=tmp_path / "reg.json", log=lambda *a: None)
    dev, val = out["dev"], out["val"]
    assert dev["inputs"].end == pd.Timestamp("2017-12-27") and val["inputs"].end == pd.Timestamp("2022-06-10")
    assert dev["inputs"].goog.index[-1] <= pd.Timestamp("2017-12-27")         # no later rows loaded
    assert val["inputs"].goog.index[-1] <= pd.Timestamp("2022-06-10")
    assert ("rsi", True) in dev["results"] and ("rsi", False) in dev["results"]
    assert set(dev["benchmarks"]) == {"buy_and_hold_GOOG", "buy_and_hold_SPY", "buy_and_hold_QQQ"}
    assert dev["random"]["combined"]["n_seeds"] in (0, 3)
    assert out["walk_forward"]["year"].max() == 2022
    assert (tmp_path / "phase4_results.md").exists() and len(list(tmp_path.glob("*.png"))) == 10
    text = out["report"]
    for heading in ("Did anything beat buy-and-hold", "Drawdown breaker: ON vs OFF", "Random-entry baseline",
                    "Performance by regime", "Walk-forward", "Robustness", "Overfitting guard",
                    "Not investment advice"):
        assert heading in text
    assert out["registry"]["distinct_strategy_parameter_sets"] > 1
