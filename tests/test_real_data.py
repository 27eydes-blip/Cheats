"""Tests on the REAL downloaded data (run `python main.py data` first).

These prove GOOG's 2.002-for-1 split (2014-03-27, the Class C share creation) is
correctly adjusted: there is no artificial price cliff, while an unadjusted series
would show a ~-50% one-day "crash".

Locked-data guard (2026-12-03 audit fix M3): these tests read data only through the
end of validation, so the 2022-07-18 20-for-1 split (inside the locked period) is no
longer inspected here. Its adjustment is still checked at ingestion by the validator's
split-continuity rule on every row (the data-quality report counts that finding but
withholds its details), and the 20x factor is used below to recover traded prices.

Data is not committed, so these tests FAIL (not skip) when the data is
missing. Set ONYX_ALLOW_MISSING_DATA=1 to skip them explicitly when offline.
"""

from __future__ import annotations

import os

import pandas as pd
import pytest

from src.config import load_config
from src.data.pipeline import load_processed

SPLIT = pd.Timestamp("2014-03-27")
PRE = pd.Timestamp("2014-03-26")
RATIO = 2.002
LATER_SPLIT = 20.0          # 2022-07-18, already applied by Yahoo to every raw_* column


@pytest.fixture(scope="module")
def goog() -> pd.DataFrame:
    try:
        return load_processed(load_config(), "GOOG")
    except (FileNotFoundError, RuntimeError) as exc:
        if os.environ.get("ONYX_ALLOW_MISSING_DATA") == "1":
            pytest.skip(f"real data unavailable (explicitly allowed): {exc}")
        pytest.fail(f"Real data missing - run `python main.py data` first. ({exc})")


def test_split_recorded_by_source(goog):
    assert goog.loc[SPLIT, "splits"] == pytest.approx(RATIO)


def test_reads_nothing_after_validation(goog):
    assert goog.index.max() <= pd.Timestamp(load_config()["splits"]["boundaries"]["validation_end"])


def test_no_price_cliff_on_split_day(goog):
    ratio = goog.loc[SPLIT, "close"] / goog.loc[PRE, "close"]
    assert 0.8 < ratio < 1.25, f"adjusted close ratio across split = {ratio:.4f}"
    for col in ("open", "high", "low"):
        r = goog.loc[SPLIT, col] / goog.loc[PRE, "close"]
        assert 0.8 < r < 1.25, f"{col} ratio across split = {r:.4f}"


def test_pre_split_prices_are_on_post_split_scale(goog):
    # Actual traded price on 2014-03-26 was ~$1,115; adjusted for 2.002 and 20 it must be ~$28.
    assert 20 < goog.loc[PRE, "close"] < 40


def test_unadjusted_series_would_have_shown_a_cliff(goog):
    """Reconstruct the actual traded prices and confirm the cliff the adjustment removes."""
    actual_pre = goog.loc[PRE, "raw_close"] * LATER_SPLIT * RATIO
    actual_post = goog.loc[SPLIT, "raw_close"] * LATER_SPLIT
    assert 900 < actual_pre < 1300
    assert actual_post / actual_pre - 1 < -0.45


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
