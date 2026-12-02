"""No-look-ahead tests for EVERY registered strategy (shared checker in tests/lookahead.py)."""

from __future__ import annotations

import os
import zlib

import pandas as pd
import pytest

from src.config import load_config
from src.strategies.base import BaseStrategy
from src.strategies.registry import REGISTRY, build
from tests.lookahead import lookahead_violations

CFG = load_config()
N_CUTS = 30


@pytest.mark.parametrize("name", list(REGISTRY))
def test_no_lookahead_synthetic(name, market):
    v = lookahead_violations(build(name, CFG), market, n_cuts=N_CUTS, seed=zlib.crc32(name.encode()))
    assert not v, f"{name} uses future data:\n" + "\n".join(v[:10])


@pytest.mark.parametrize("name", list(REGISTRY))
def test_no_lookahead_real_goog_development_only(name):
    """Same check on the REAL GOOG development split (never validation / locked test)."""
    from src.data.pipeline import load_processed
    from src.data.splits import development_slice
    try:
        goog = load_processed(CFG, "GOOG")
    except (FileNotFoundError, RuntimeError) as exc:
        if os.environ.get("ONYX_ALLOW_MISSING_DATA") == "1":
            pytest.skip(f"real data unavailable (explicitly allowed): {exc}")
        pytest.fail(f"Real data missing - run `python main.py data` first. ({exc})")
    dev = development_slice(goog, CFG)
    v = lookahead_violations(build(name, CFG), dev, n_cuts=10, seed=1)
    assert not v, f"{name} uses future data:\n" + "\n".join(v[:10])


class _PeekingMA(BaseStrategy):
    """Deliberately broken: uses tomorrow's close. Entry/Exit/Risk rules: none (test only)."""

    def compute(self, df):
        tomorrow = df["close"].shift(-1)
        sig = (tomorrow > df["close"]).astype(int)
        return pd.DataFrame({"signal": sig, "strength": sig * 1.0, "reason": "peek"}, index=df.index)


class _CenteredWindow(BaseStrategy):
    """Deliberately broken: centred rolling mean (a subtle look-ahead)."""

    def compute(self, df):
        m = df["close"].rolling(5, center=True, min_periods=1).mean()
        sig = (df["close"] > m).astype(int)
        return pd.DataFrame({"signal": sig, "strength": sig * 1.0, "reason": "centered"}, index=df.index)


@pytest.mark.parametrize("cls", [_PeekingMA, _CenteredWindow])
def test_checker_catches_known_lookahead(cls, market):
    s = cls(name="broken", params={}, allow_short=False, indicator_cfg=CFG["indicators"])
    assert lookahead_violations(s, market, n_cuts=10, seed=0)
