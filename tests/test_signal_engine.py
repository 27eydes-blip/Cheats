"""Signal engine: collection, ordering, validation, no look-ahead."""

from __future__ import annotations

import pandas as pd
import pytest

from src.config import load_config
from src.engine.signal_engine import (SignalEngineAdapter, SignalEngineError, run_signal_engine,
                                      to_wide)
from src.strategies.base import SIGNAL_COLUMNS
from src.strategies.registry import REGISTRY, build, build_all
from tests.lookahead import lookahead_violations

CFG = load_config()


def test_collects_every_strategy_every_day(market):
    table = run_signal_engine(market, build_all(CFG))
    assert list(table.columns) == SIGNAL_COLUMNS
    assert len(table) == len(market) * len(REGISTRY)
    assert table.groupby("date").size().eq(len(REGISTRY)).all()
    assert list(table["strategy"].iloc[: len(REGISTRY)]) == list(REGISTRY)
    assert table["date"].is_monotonic_increasing


def test_matches_individual_strategy_output(market):
    table = run_signal_engine(market, build_all(CFG))
    for name in REGISTRY:
        single = build(name, CFG).generate(market)
        part = table[table["strategy"] == name].reset_index(drop=True)
        pd.testing.assert_frame_equal(part, single)


def test_to_wide(market):
    table = run_signal_engine(market, build_all(CFG))
    wide = to_wide(table, "signal")
    assert list(wide.columns) == list(REGISTRY)
    assert wide.shape == (len(market), len(REGISTRY))
    assert wide.loc[market.index[-1], "rsi"] == table[(table.date == market.index[-1])
                                                      & (table.strategy == "rsi")]["signal"].item()


def test_rejects_duplicates_and_empty(market):
    s = build("rsi", CFG)
    with pytest.raises(SignalEngineError):
        run_signal_engine(market, [s, s])
    with pytest.raises(SignalEngineError):
        run_signal_engine(market, [])


def test_failing_strategy_fails_the_run(market):
    class Boom:
        name = "boom"

        def generate(self, df):
            raise RuntimeError("strategy crashed")
    with pytest.raises(RuntimeError, match="crashed"):
        run_signal_engine(market, [build("rsi", CFG), Boom()])


def test_signal_engine_no_lookahead(market):
    v = lookahead_violations(SignalEngineAdapter(build_all(CFG)), market, n_cuts=15, seed=3)
    assert not v, "\n".join(v[:10])
