"""Validator: every rule fires on bad data, never fires falsely, never mutates data."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from src.config import load_config
from src.data.validator import validate
from tests.conftest import SPLIT_DATE

VCFG = load_config()["validation"]
LATEST = pd.Timestamp("2022-10-31")


def run(df, ticker="TEST", asset_type="equity", latest=LATEST, vcfg=VCFG):
    return validate(df, ticker, asset_type, vcfg, "XNYS", latest)


def test_clean_data_has_no_errors_warnings_or_flags(processed):
    rep = run(processed)
    c = rep.counts()
    assert rep.passed
    assert c["ERROR"] == c["WARNING"] == c["FLAG"] == 0, rep.to_dict()["issues"]


def test_validator_does_not_mutate(processed):
    before = processed.copy(deep=True)
    run(processed)
    pd.testing.assert_frame_equal(processed, before)


def test_duplicate_dates_error(processed):
    df = pd.concat([processed, processed.iloc[[5]]]).sort_index()
    rep = run(df)
    assert rep.by_check("duplicate_dates") and not rep.passed


def test_missing_trading_day_warning(processed):
    gone = processed.index[20]
    rep = run(processed.drop(index=gone))
    hits = rep.by_check("missing_session")
    assert [i.date for i in hits] == [str(gone.date())]
    assert hits[0].severity == "WARNING"


def test_market_holidays_are_not_reported_missing(processed):
    # 2022-07-04 (Independence Day) and 2022-09-05 (Labor Day) are inside the range.
    rep = run(processed)
    assert not rep.by_check("missing_session")


def test_non_session_date_warning(processed):
    extra = processed.iloc[[30]].copy()
    extra.index = pd.DatetimeIndex([pd.Timestamp("2022-07-16")], name="date")  # a Saturday
    rep = run(pd.concat([processed, extra]).sort_index())
    assert [i.date for i in rep.by_check("non_session_date")] == ["2022-07-16"]


@pytest.mark.parametrize("value", [0.0, -5.0])
def test_zero_or_negative_price_error(processed, value):
    df = processed.copy()
    d = df.index[40]
    df.loc[d, "low"] = value
    rep = run(df)
    assert [i.date for i in rep.by_check("nonpositive_price")] == [str(d.date())]
    assert not rep.passed


def test_zero_volume_warning(processed):
    df = processed.copy()
    d = df.index[50]
    df.loc[d, "volume"] = 0
    rep = run(df)
    assert [i.date for i in rep.by_check("zero_volume")] == [str(d.date())]


def test_nan_error(processed):
    df = processed.copy()
    df.loc[df.index[60], "close"] = np.nan
    assert not run(df).passed


def test_ohlc_inconsistency_warning(processed):
    df = processed.copy()
    d = df.index[70]
    df.loc[d, "high"] = df.loc[d, "low"] * 0.9
    assert [i.date for i in run(df).by_check("ohlc_inconsistent")] == [str(d.date())]


def test_extreme_move_is_flagged_not_deleted(processed):
    df = processed.copy()
    d = df.index[80]
    df.loc[d:, ["open", "high", "low", "close"]] *= 1.35  # +35% gap that persists
    rep = run(df)
    flags = rep.by_check("extreme_move")
    assert [i.date for i in flags] == [str(d.date())]
    assert flags[0].severity == "FLAG"
    assert rep.passed                      # flags do not fail validation
    assert d in df.index                   # row still present
    assert rep.rows == len(df)


def test_move_just_below_threshold_not_flagged(processed):
    df = processed.copy()
    d = df.index[80]
    prev_close = df["close"].iloc[79]
    scale = (prev_close * 1.199) / df.loc[d, "close"]
    df.loc[d:, ["open", "high", "low", "close"]] *= scale
    assert not run(df).by_check("extreme_move")


def test_abnormally_low_volume_flag(processed):
    df = processed.copy()
    d = df.index[90]
    df.loc[d, "volume"] = 1_000
    assert [i.date for i in run(df).by_check("abnormally_low_volume")] == [str(d.date())]


def test_split_correctly_adjusted_is_info(processed):
    hits = run(processed).by_check("split_continuity")
    assert len(hits) == 1 and hits[0].severity == "INFO" and hits[0].date == str(SPLIT_DATE.date())
    assert "adjustment OK" in hits[0].detail


def test_unadjusted_split_is_an_error(processed):
    """If the price series were NOT split-adjusted, the validator must catch the cliff."""
    df = processed.copy()
    pre = df.index < SPLIT_DATE
    df.loc[pre, ["open", "high", "low", "close", "raw_open", "raw_high", "raw_low", "raw_close"]] *= 20
    rep = run(df)
    hits = rep.by_check("split_continuity")
    assert hits[0].severity == "ERROR" and "ADJUSTMENT FAILURE" in hits[0].detail
    assert not rep.passed


def test_adj_factor_decrease_warning(processed):
    df = processed.copy()
    d = df.index[100]
    df.loc[d:, "adj_factor"] *= 0.98
    assert [i.date for i in run(df).by_check("adj_factor_decrease")] == [str(d.date())]


def test_adj_factor_rounding_noise_ignored(processed):
    df = processed.copy()
    df["adj_factor"] = df["adj_factor"] * (1 + np.random.default_rng(0).normal(0, 1e-6, len(df)))
    assert not run(df).by_check("adj_factor_decrease")


def test_yahoo_adj_close_mismatch_warning(processed):
    df = processed.copy()
    d = df.index[110]
    df.loc[d, "adj_close_yahoo"] *= 1.01
    hits = [i for i in run(df).by_check("adj_close_crosscheck") if i.severity == "WARNING"]
    assert [i.date for i in hits] == [str(d.date())]


def test_staleness_warning(processed):
    rep = run(processed, latest=pd.Timestamp("2022-11-15"))
    hits = rep.by_check("staleness")
    assert hits[0].severity == "WARNING"


def test_known_event_reported():
    vcfg = dict(VCFG)
    vcfg["known_events"] = {"TEST": [{"date": "2022-07-18", "severity": "FLAG", "note": "share class"}]}
    from tests.conftest import make_yahoo_raw
    from src.data.cleaner import clean
    df, _ = clean(make_yahoo_raw(), "TEST", "equity", pd.Timestamp("2030-01-01"))
    hits = run(df, vcfg=vcfg).by_check("known_event")
    assert hits and hits[0].severity == "FLAG" and hits[0].date == "2022-07-18"


def test_rate_series_skips_equity_checks_and_allows_negative(processed):
    df = processed[["close"]].copy()
    df.iloc[10, 0] = -0.05
    df.iloc[11, 0] = 0.0
    rep = run(df, ticker="^IRX", asset_type="rate")
    assert rep.passed
    assert not rep.by_check("nonpositive_price")
    assert rep.by_check("negative_rate")[0].severity == "INFO"
