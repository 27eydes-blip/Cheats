"""Cleaner: adjustment math, date convention, logging, raw immutability."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from src.data.cleaner import CleaningError, clean, dividend_adjustment_factor
from tests.conftest import DIV_DATE, SPLIT_DATE

FAR_FUTURE = pd.Timestamp("2030-01-01")


def test_raw_frame_is_not_mutated(yahoo_raw):
    before = yahoo_raw.copy(deep=True)
    clean(yahoo_raw, "T", "equity", FAR_FUTURE)
    pd.testing.assert_frame_equal(yahoo_raw, before)


def test_index_is_tz_naive_session_dates(processed):
    assert processed.index.tz is None
    assert processed.index.name == "date"
    assert (processed.index == processed.index.normalize()).all()
    assert processed.index.is_monotonic_increasing


def test_adjusted_ohlc_math(yahoo_raw, processed):
    f = processed["adj_factor"].to_numpy()
    np.testing.assert_allclose(processed["open"], yahoo_raw["Open"].to_numpy() * f)
    np.testing.assert_allclose(processed["high"], yahoo_raw["High"].to_numpy() * f)
    np.testing.assert_allclose(processed["low"], yahoo_raw["Low"].to_numpy() * f)
    np.testing.assert_allclose(processed["close"], yahoo_raw["Close"].to_numpy() * f)
    # Our factor reproduces Yahoo's Adj Close convention.
    np.testing.assert_allclose(processed["close"], yahoo_raw["Adj Close"].to_numpy(), rtol=1e-12)


def test_dividend_factor_hand_checked():
    """Two dividends, hand-computed: factor_t = prod over later ex-dates of (1 - D / prev close)."""
    idx = pd.date_range("2024-01-01", periods=5, freq="D")
    close = pd.Series([100.0, 100.0, 50.0, 50.0, 80.0], index=idx)
    div = pd.Series([0.0, 0.0, 1.0, 0.0, 2.0], index=idx)
    f = dividend_adjustment_factor(close, div)
    m2, m4 = 1 - 1.0 / 100.0, 1 - 2.0 / 50.0   # 0.99, 0.96
    np.testing.assert_allclose(f.to_numpy(), [m2 * m4, m2 * m4, m4, m4, 1.0])


def test_adjustment_ignores_yahoo_adj_close_noise(yahoo_raw, processed):
    noisy = yahoo_raw.copy()
    noisy["Adj Close"] *= 1 + np.random.default_rng(1).normal(0, 1e-6, len(noisy))
    df, _ = clean(noisy, "T", "equity", FAR_FUTURE)
    pd.testing.assert_series_equal(df["close"], processed["close"])


def test_dividend_scales_only_earlier_prices(processed):
    before = processed.loc[processed.index < DIV_DATE, "adj_factor"]
    after = processed.loc[processed.index >= DIV_DATE, "adj_factor"]
    assert (before < 1).all()
    np.testing.assert_allclose(after, 1.0)


def test_no_split_cliff_in_adjusted_close(processed):
    r = processed["close"].pct_change()
    assert abs(r.loc[SPLIT_DATE]) < 0.20


def test_incomplete_session_dropped_and_logged(yahoo_raw):
    last = yahoo_raw.index[-1].tz_localize(None).normalize()
    prev = yahoo_raw.index[-2].tz_localize(None).normalize()
    df, log = clean(yahoo_raw, "T", "equity", prev)
    assert df.index.max() == prev
    step = [s for s in log if s["step"] == "drop_incomplete_session"]
    assert step and step[0]["dates"] == [str(last.date())]


def test_exact_duplicates_dropped_and_logged(yahoo_raw):
    dup = pd.concat([yahoo_raw, yahoo_raw.iloc[[10]]])
    df, log = clean(dup, "T", "equity", FAR_FUTURE)
    assert len(df) == len(yahoo_raw)
    step = [s for s in log if s["step"] == "drop_exact_duplicates"]
    assert step and step[0]["count"] == 1


def test_conflicting_duplicates_raise(yahoo_raw):
    extra = yahoo_raw.iloc[[10]].copy()
    extra["Close"] *= 1.5
    with pytest.raises(CleaningError, match="conflicting duplicate"):
        clean(pd.concat([yahoo_raw, extra]), "T", "equity", FAR_FUTURE)


def test_unsorted_input_is_sorted_and_logged(yahoo_raw):
    df, log = clean(yahoo_raw.iloc[::-1], "T", "equity", FAR_FUTURE)
    assert df.index.is_monotonic_increasing
    assert any(s["step"] == "sort_index" for s in log)


def test_every_step_is_logged(yahoo_raw):
    _, log = clean(yahoo_raw, "T", "equity", FAR_FUTURE)
    steps = [s["step"] for s in log]
    for required in ("normalize_dates", "rename_columns", "compute_adj_factor", "adjust_ohlc",
                     "select_columns"):
        assert required in steps


def test_rate_series_keeps_close_only(yahoo_raw):
    df, log = clean(yahoo_raw, "^IRX", "rate", FAR_FUTURE)
    assert list(df.columns) == ["close"]
    assert any(s["step"] == "select_rate_close" for s in log)
