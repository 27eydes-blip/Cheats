"""Strategy interface, config wiring, documentation and rule behaviour."""

from __future__ import annotations

import copy
import inspect

import numpy as np
import pandas as pd
import pytest

from src.config import load_config
from src.strategies.base import SIGNAL_COLUMNS, WARMUP_REASON, StrategyConfigError, latch
from src.strategies.registry import REGISTRY, build, build_all, primary_names

CFG = load_config()


def cfg_with(name: str, **overrides):
    c = copy.deepcopy(CFG)
    c["strategies"][name].update(overrides)
    return c


def frame(close, volume=None, open_=None, spread=0.005):
    close = np.asarray(close, dtype=float)
    idx = pd.bdate_range("2015-01-01", periods=len(close))
    o = close if open_ is None else np.asarray(open_, dtype=float)
    return pd.DataFrame({"open": o, "high": np.maximum(o, close) * (1 + spread),
                         "low": np.minimum(o, close) * (1 - spread), "close": close,
                         "volume": np.full(len(close), 1e6) if volume is None else np.asarray(volume, float)},
                        index=idx)


# --- registry, config, docs -------------------------------------------------

def test_registry_has_ten_strategies_plus_fast_variant():
    assert len(REGISTRY) == 11
    prim = primary_names(CFG)
    assert len(prim) == 10 and "ma_crossover_fast" not in prim
    assert CFG["strategies"]["ma_crossover_fast"]["variant_of"] == "ma_crossover"


def test_vwap_is_labelled_and_excluded_from_headline():
    v = build("vwap", CFG)
    assert v.exclude_from_headline is True
    assert "approximation" in v.params["label"].lower()
    assert "approximation" in (inspect.getmodule(type(v)).__doc__ or "").lower()
    assert [n for n in REGISTRY if build(n, CFG).exclude_from_headline] == ["vwap"]


@pytest.mark.parametrize("name", list(REGISTRY))
def test_docstring_states_entry_exit_risk_rules(name):
    doc = REGISTRY[name].__doc__ or ""
    for section in ("Entry rule", "Exit rule", "Risk rules", "Parameters"):
        assert section in doc, f"{name} docstring lacks '{section}'"


@pytest.mark.parametrize("name", list(REGISTRY))
def test_config_keys_match_required_params(name):
    cls = REGISTRY[name]
    keys = set(CFG["strategies"][name]) - {"variant_of"}
    assert keys == set(cls.REQUIRED_PARAMS), f"{name}: config {keys} vs code {cls.REQUIRED_PARAMS}"


@pytest.mark.parametrize("name", list(REGISTRY))
def test_missing_param_raises(name):
    c = copy.deepcopy(CFG)
    del c["strategies"][name][REGISTRY[name].REQUIRED_PARAMS[0]]
    with pytest.raises(StrategyConfigError):
        build(name, c)


def test_params_come_from_config(market):
    a = build("ma_crossover", CFG).generate(market)
    b = build("ma_crossover", cfg_with("ma_crossover", fast=10, slow=30)).generate(market)
    assert (a["signal"] != b["signal"]).any()


# --- output schema ------------------------------------------------------------

@pytest.mark.parametrize("name", list(REGISTRY))
def test_output_schema(name, market):
    out = build(name, CFG).generate(market)
    assert list(out.columns) == SIGNAL_COLUMNS
    assert len(out) == len(market) and (out["date"].to_numpy() == market.index.to_numpy()).all()
    assert (out["strategy"] == name).all()
    assert out["signal"].isin([-1, 0, 1]).all()
    assert out["strength"].between(0, 1).all()
    assert (out.loc[out["signal"] == 0, "strength"] == 0).all()
    assert (out["reason"].str.len() > 0).all()
    # every strategy goes long at least once and is flat at least once on this market
    assert (out["signal"] == 1).any() and (out["signal"] != 1).any()


@pytest.mark.parametrize("name", list(REGISTRY))
def test_shorting_disabled_maps_minus_one_to_flat(name, market):
    out = build(name, CFG).generate(market)
    assert CFG["backtest"]["allow_short"] is False
    assert (out["target_position"] == out["signal"].clip(lower=0)).all()
    assert out["target_position"].min() >= 0
    c = copy.deepcopy(CFG)
    c["backtest"]["allow_short"] = True
    out2 = build(name, c).generate(market)
    assert (out2["target_position"] == out2["signal"]).all()


@pytest.mark.parametrize("name", list(REGISTRY))
def test_warmup_rows_are_flat_and_labelled(name, market):
    out = build(name, CFG).generate(market)
    assert out["reason"].iloc[0] == WARMUP_REASON
    assert out["signal"].iloc[0] == 0


def test_input_validation(market):
    s = build("rsi", CFG)
    with pytest.raises(ValueError):
        s.generate(market.drop(columns=["volume"]))
    with pytest.raises(ValueError):
        s.generate(market.iloc[::-1])


def test_build_all_instantiates_everything():
    assert [s.name for s in build_all(CFG)] == list(REGISTRY)


# --- rule behaviour on hand-built series -----------------------------------------

def test_latch_exit_wins_and_holds_state():
    e = pd.Series([0, 1, 0, 0, 1, 0], dtype=bool)
    x = pd.Series([0, 0, 0, 1, 1, 0], dtype=bool)
    assert latch(e, x).tolist() == [0, 1, 1, 0, 0, 0]


def test_ma_crossover_rising_and_falling():
    s = build("ma_crossover_fast", CFG)          # 20/50
    up = s.generate(frame(np.linspace(100, 200, 80)))
    assert up["signal"].iloc[49] == 1 and up["signal"].iloc[48] == 0   # first row with SMA50
    down = s.generate(frame(np.linspace(200, 100, 80)))
    assert down["signal"].iloc[-1] == -1 and down["target_position"].iloc[-1] == 0


def test_rsi_entry_below_oversold_exit_above_exit_level():
    s = build("rsi", CFG)
    close = np.r_[np.linspace(100, 70, 30), np.linspace(70, 90, 30)]
    out = s.generate(frame(close))
    from src.indicators.indicators import rsi
    r = rsi(pd.Series(close), 14).to_numpy()
    first_long = int(np.argmax(out["signal"].to_numpy() == 1))
    assert r[first_long] < 30
    exit_i = first_long + int(np.argmax(out["signal"].to_numpy()[first_long:] == 0))
    assert r[exit_i] > 50 and (r[first_long:exit_i] <= 50).all()


def test_bollinger_buys_below_lower_band_and_exits_at_middle():
    close = np.r_[np.full(25, 100.0) + np.tile([0.5, -0.5], 13)[:25], [94.0, 96.0, 99.0, 100.5, 101.0]]
    out = build("bollinger", CFG).generate(frame(close))
    assert out["signal"].iloc[25] == 1                       # 94 is far below the lower band
    assert out["signal"].iloc[-1] == 0                       # back above the middle band


def test_breakout_uses_prior_channel_only():
    close = np.r_[np.full(25, 100.0), [101.5]]
    df = frame(close, spread=0.005)                          # prior highs = 100.5
    assert build("breakout", CFG).generate(df)["signal"].iloc[-1] == 1
    close2 = np.r_[np.full(25, 100.0), [100.4]]              # below prior high -> no breakout
    assert build("breakout", CFG).generate(frame(close2))["signal"].iloc[-1] == 0


def test_momentum_sign_follows_12_1_return():
    s = build("momentum", CFG)
    assert s.generate(frame(np.linspace(100, 150, 300)))["signal"].iloc[-1] == 1
    assert s.generate(frame(np.linspace(150, 100, 300)))["signal"].iloc[-1] == -1
    assert (s.generate(frame(np.linspace(100, 150, 300)))["signal"].iloc[:252] == 0).all()


def test_volume_spike_holds_for_hold_days():
    n = 50
    close = np.full(n, 100.0)
    close[30] = 102.0
    open_ = close.copy()
    open_[30] = 100.5
    vol = np.full(n, 1e6)
    vol[30] = 3e6
    out = build("volume", CFG).generate(frame(close, vol, open_))
    sig = out["signal"].to_numpy()
    hold = CFG["strategies"]["volume"]["hold_days"]
    assert (sig[30:30 + hold] == 1).all() and sig[30 + hold] == 0 and (sig[:30] == 0).all()
    assert out["strength"].iloc[30] == pytest.approx(min(1, 3.0 / CFG["strategies"]["volume"]["strength_ratio_cap"]))


def test_volume_spike_without_price_confirmation_ignored():
    n = 50
    close = np.full(n, 100.0)
    vol = np.full(n, 1e6)
    vol[30] = 3e6                                            # spike but flat close
    assert (build("volume", CFG).generate(frame(close, vol))["signal"] == 0).all()


def test_trend_following_vol_filter_blocks_entry():
    # Uptrend (+0.4%/day drift) with alternating +/-5% swings: ~80% annualised vol.
    r = np.r_[0.0, 0.004 + 0.05 * np.tile([1, -1], 100)[:199]]
    wild = 100 * np.exp(np.cumsum(r))
    out = build("trend_following", CFG).generate(frame(wild))       # filter 45%
    assert (out["signal"] == 0).all()
    assert out["reason"].iloc[-1].startswith("no entry: vol") and "filter" in out["reason"].iloc[-1]
    loose = build("trend_following", cfg_with("trend_following", max_annual_vol=5.0))
    assert (loose.generate(frame(wild))["signal"] == 1).any()


def test_trend_following_trailing_stop_and_rearm():
    up = 100 * np.exp(np.cumsum(np.full(130, 0.004)))
    drop = up[-1] * np.exp(np.cumsum(np.full(4, -0.03)))     # sharp drop, still above SMA100
    resume = drop[-1] * np.exp(np.cumsum(np.full(10, 0.004)))
    close = np.r_[up, drop, resume]
    out = build("trend_following", CFG).generate(frame(close))
    sig = out["signal"].to_numpy()
    assert sig[129] == 1
    stop_i = 130 + int(np.argmax(sig[130:] == 0))
    assert "trailing stop" in out["reason"].iloc[stop_i]
    assert (sig[stop_i:] == 0).all(), "must not re-enter before close revisits the SMA"
    assert "re-arm" in out["reason"].iloc[-1]


def test_vwap_above_and_below():
    s = build("vwap", CFG)
    assert s.generate(frame(np.linspace(100, 130, 40)))["signal"].iloc[-1] == 1
    assert s.generate(frame(np.linspace(130, 100, 40)))["signal"].iloc[-1] == -1
