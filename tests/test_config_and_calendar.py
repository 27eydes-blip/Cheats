"""Config loading and the date convention."""

from __future__ import annotations

import pandas as pd
import pytest
import yaml

from src.config import ConfigError, load_config, phase1_tickers
from src.data.calendar import latest_completed_session, to_session_dates, trading_sessions


def test_config_loads_and_has_phase1_tickers():
    cfg = load_config()
    assert phase1_tickers(cfg) == ["GOOG", "SPY", "QQQ", "^IRX"]
    assert cfg["validation"]["extreme_move_threshold"] == 0.20


def test_preregistered_policy_values_are_locked():
    """Guards the decision policy the client locked on 2026-12-02 against silent edits."""
    p = load_config()["decision_policy"]
    assert p["entry"] == {"min_long_votes": 4, "min_avg_strength": 0.5, "max_exit_votes": 2}
    assert p["exit"] == {"min_exit_votes": 4}
    assert p["exclude_strategies"] == ["vwap"]


def test_missing_key_raises(tmp_path):
    cfg = load_config()
    del cfg["validation"]["extreme_move_threshold"]
    path = tmp_path / "bad.yaml"
    path.write_text(yaml.safe_dump(cfg))
    with pytest.raises(ConfigError, match="extreme_move_threshold"):
        load_config(path)


def test_splits_must_sum_to_one(tmp_path):
    cfg = load_config()
    cfg["splits"]["locked_test"] = 0.5
    path = tmp_path / "bad.yaml"
    path.write_text(yaml.safe_dump(cfg))
    with pytest.raises(ConfigError, match="sum to 1.0"):
        load_config(path)


def test_utc_evening_timestamp_maps_to_ny_session_date():
    # 2022-07-19 02:00 UTC is still 2022-07-18 in New York.
    idx = pd.DatetimeIndex([pd.Timestamp("2022-07-19 02:00", tz="UTC")])
    assert to_session_dates(idx)[0] == pd.Timestamp("2022-07-18")
    assert to_session_dates(idx).tz is None


def test_naive_dates_pass_through_normalized():
    idx = pd.DatetimeIndex([pd.Timestamp("2022-07-18 16:00")])
    assert to_session_dates(idx)[0] == pd.Timestamp("2022-07-18")


@pytest.mark.parametrize("closed_day", ["2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09",
                                        "2022-07-04", "2022-07-16"])
def test_special_closures_and_weekends_are_not_sessions(closed_day):
    s = trading_sessions(pd.Timestamp("2012-01-01"), pd.Timestamp("2025-12-31"))
    assert pd.Timestamp(closed_day) not in s


def test_latest_completed_session_before_and_after_close():
    before = pd.Timestamp("2022-07-18 10:00", tz="America/New_York")
    after = pd.Timestamp("2022-07-18 16:30", tz="America/New_York")
    assert latest_completed_session(before) == pd.Timestamp("2022-07-15")
    assert latest_completed_session(after) == pd.Timestamp("2022-07-18")
