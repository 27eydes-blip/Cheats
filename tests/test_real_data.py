"""Tests on the REAL downloaded data (run `python main.py data` first).

These prove the GOOG 20-for-1 split (effective 2022-07-18) is correctly
adjusted: there is no artificial price cliff, while an unadjusted series
would show a ~-95% one-day "crash".

Data is not committed, so these tests FAIL (not skip) when the data is
missing. Set ONYX_ALLOW_MISSING_DATA=1 to skip them explicitly when offline.
"""

from __future__ import annotations

import os

import pandas as pd
import pytest

from src.config import load_config
from src.data.pipeline import load_processed

SPLIT = pd.Timestamp("2022-07-18")
PRE = pd.Timestamp("2022-07-15")


@pytest.fixture(scope="module")
def goog() -> pd.DataFrame:
    try:
        return load_processed(load_config(), "GOOG")
    except (FileNotFoundError, RuntimeError) as exc:
        if os.environ.get("ONYX_ALLOW_MISSING_DATA") == "1":
            pytest.skip(f"real data unavailable (explicitly allowed): {exc}")
        pytest.fail(f"Real data missing - run `python main.py data` first. ({exc})")


def test_split_recorded_by_source(goog):
    assert goog.loc[SPLIT, "splits"] == 20.0


def test_no_price_cliff_on_split_day(goog):
    ratio = goog.loc[SPLIT, "close"] / goog.loc[PRE, "close"]
    assert 0.8 < ratio < 1.25, f"adjusted close ratio across split = {ratio:.4f}"
    for col in ("open", "high", "low"):
        r = goog.loc[SPLIT, col] / goog.loc[PRE, "close"]
        assert 0.8 < r < 1.25, f"{col} ratio across split = {r:.4f}"


def test_pre_split_prices_are_on_post_split_scale(goog):
    # Actual traded price on 2022-07-15 was ~$2,255; split-adjusted it must be ~$113.
    assert 90 < goog.loc[PRE, "close"] < 130


def test_unadjusted_series_would_have_shown_a_cliff(goog):
    """Reconstruct the actual traded prices and confirm the cliff the adjustment removes."""
    actual_pre = goog.loc[PRE, "raw_close"] * 20.0
    actual_post = goog.loc[SPLIT, "raw_close"]
    assert actual_post / actual_pre - 1 < -0.90


def test_no_extreme_return_near_any_split(goog):
    r = goog["close"].pct_change()
    for d in goog.index[goog["splits"] > 0]:
        i = goog.index.get_loc(d)
        window = r.iloc[max(1, i - 5): i + 6]
        assert window.abs().max() < 0.20, f"cliff near split {d.date()}"


def test_adjusted_ohlc_consistent(goog):
    assert (goog["high"] >= goog["low"]).all()
    assert (goog[["open", "high", "low", "close"]] > 0).all().all()


def test_dates_follow_convention(goog):
    assert goog.index.tz is None
    assert (goog.index == goog.index.normalize()).all()
    assert goog.index.is_unique and goog.index.is_monotonic_increasing
    assert goog.index.min() == pd.Timestamp("2004-08-19")


def test_share_class_event_present(goog):
    assert pd.Timestamp("2014-04-03") in goog.index
    assert goog.loc[pd.Timestamp("2014-03-27"), "splits"] == pytest.approx(2.002)
