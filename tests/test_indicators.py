"""Indicators vs small HAND-CALCULATED values (working shown in comments)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from src.indicators import indicators as ind

NAN = np.nan
IDX5 = pd.date_range("2024-01-01", periods=5, freq="D")
X = pd.Series([1.0, 2.0, 3.0, 4.0, 5.0], index=IDX5)

# OHLCV for ATR / Donchian / VWAP
H = pd.Series([10.0, 11.0, 12.0, 14.0, 13.0], index=IDX5)
L = pd.Series([8.0, 9.0, 10.0, 11.5, 12.0], index=IDX5)
C = pd.Series([9.0, 10.5, 11.0, 13.0, 12.5], index=IDX5)
V = pd.Series([100.0, 300.0, 200.0, 600.0, 100.0], index=IDX5)


def eq(actual: pd.Series, expected: list[float]) -> None:
    np.testing.assert_allclose(actual.to_numpy(dtype=float), np.array(expected, dtype=float),
                               rtol=1e-9, atol=1e-12, equal_nan=True)


def test_sma():
    # SMA(3) of 1..5: (1+2+3)/3=2, (2+3+4)/3=3, (3+4+5)/3=4
    eq(ind.sma(X, 3), [NAN, NAN, 2.0, 3.0, 4.0])


def test_ema():
    # span 3 -> alpha 0.5, seeded with x0=1: 1, 1.5, 2.25, 3.125, 4.0625; NaN until 3 obs
    eq(ind.ema(X, 3), [NAN, NAN, 2.25, 3.125, 4.0625])


def test_rsi_wilder():
    # closes 10, 11, 10.5, 11.5, 12, 11 -> deltas +1, -0.5, +1, +0.5, -1
    # seed (first 3 deltas): avg gain 2/3, avg loss 0.5/3=1/6 -> RS 4 -> RSI 80
    # next: gain (2/3*2+0.5)/3 = 11/18, loss (1/6*2+0)/3 = 1/9 -> RS 5.5 -> 100-100/6.5 = 84.615385
    # next: gain (11/18*2+0)/3 = 11/27, loss (1/9*2+1)/3 = 11/27 -> RS 1 -> RSI 50
    c = pd.Series([10, 11, 10.5, 11.5, 12, 11], index=pd.date_range("2024-01-01", periods=6))
    eq(ind.rsi(c, 3), [NAN, NAN, NAN, 80.0, 100 - 100 / 6.5, 50.0])


def test_rsi_extremes():
    up = pd.Series(np.arange(1.0, 8.0))
    assert ind.rsi(up, 3).iloc[-1] == 100.0          # no losses
    flat = pd.Series([5.0] * 7)
    assert ind.rsi(flat, 3).iloc[-1] == 50.0         # no movement


def test_macd():
    # fast EMA(2) (alpha 2/3) of 1..5: 1, 5/3, 23/9, 95/27, 365/81
    # slow EMA(3) (alpha 1/2):          1, 3/2, 9/4, 25/8, 65/16
    # MACD (valid from row 2): 23/9-9/4 = 11/36, 95/27-25/8 = 85/216, 365/81-65/16 = 575/1296
    # signal EMA(2) of MACD seeded 11/36: 11/36 + 2/3*(85/216-11/36) = 236/648,
    #   then 236/648 + 2/3*(575/1296 - 236/648) = 1622/3888; NaN until 2 MACD values
    m = ind.macd(X, 2, 3, 2)
    eq(m["macd"], [NAN, NAN, 11 / 36, 85 / 216, 575 / 1296])
    eq(m["signal"], [NAN, NAN, NAN, 236 / 648, 1622 / 3888])
    eq(m["hist"], [NAN, NAN, NAN, 85 / 216 - 236 / 648, 575 / 1296 - 1622 / 3888])


def test_bollinger_population_std():
    # window [1,2,3]: mean 2, pop std sqrt(2/3)=0.816497 -> bands 2 +/- 1.632993
    sd = np.sqrt(2 / 3)
    b = ind.bollinger(X, 3, 2.0, ddof=0)
    eq(b["middle"], [NAN, NAN, 2, 3, 4])
    eq(b["upper"], [NAN, NAN, 2 + 2 * sd, 3 + 2 * sd, 4 + 2 * sd])
    eq(b["lower"], [NAN, NAN, 2 - 2 * sd, 3 - 2 * sd, 4 - 2 * sd])


def test_zscore():
    # (3-2)/sqrt(2/3) = 1.224745 for each full window of a straight line
    z = 1 / np.sqrt(2 / 3)
    eq(ind.zscore(X, 3, ddof=0), [NAN, NAN, z, z, z])
    assert ind.zscore(pd.Series([4.0, 4.0, 4.0]), 3, ddof=0).isna().all()  # zero std -> NaN


def test_true_range_and_atr_wilder():
    # TR: row0 h-l=2; row1 max(2,|11-9|,|9-9|)=2; row2 max(2,|12-10.5|,|10-10.5|)=2;
    #     row3 max(2.5,|14-11|,|11.5-11|)=3; row4 max(1,|13-13|,|12-13|)=1
    eq(ind.true_range(H, L, C), [2, 2, 2, 3, 1])
    # ATR(3): seed mean(2,2,2)=2; (2*2+3)/3 = 7/3; (7/3*2+1)/3 = 17/9
    eq(ind.atr(H, L, C, 3), [NAN, NAN, 2.0, 7 / 3, 17 / 9])


def test_donchian():
    d = ind.donchian(H, L, 3)
    eq(d["upper"], [NAN, NAN, 12, 14, 14])
    eq(d["lower"], [NAN, NAN, 8, 9, 10])


def test_rolling_vwap():
    # typical price (h+l+c)/3: 9, 30.5/3, 11, 38.5/3, 37.5/3
    # VWAP(2) row1: (9*100 + 30.5/3*300)/400 = (900+3050)/400 = 9.875
    #         row2: (3050 + 11*200)/500 = 10.5
    #         row3: (2200 + 38.5/3*600)/800 = (2200+7700)/800 = 12.375
    #         row4: (7700 + 37.5/3*100)/700 = (7700+1250)/700 = 12.785714
    eq(ind.rolling_vwap(H, L, C, V, 2), [NAN, 9.875, 10.5, 12.375, 8950 / 700])


def test_volume_ratio_excludes_today():
    # ratio(2): row2 200/mean(100,300)=1.0; row3 600/mean(300,200)=2.4; row4 100/mean(200,600)=0.25
    eq(ind.volume_ratio(V, 2), [NAN, NAN, 1.0, 2.4, 0.25])


def test_lookback_return():
    # close_{t-1}/close_{t-3} - 1 at row 3: 3/1-1 = 2; row 4: 4/2-1 = 1
    eq(ind.lookback_return(X, 3, 1), [NAN, NAN, NAN, 2.0, 1.0])
    with pytest.raises(ValueError):
        ind.lookback_return(X, 3, 3)


def test_realized_vol():
    # constant 1% daily log growth -> zero vol; alternating +/-r -> pop std r
    g = pd.Series(np.exp(0.01 * np.arange(6)))
    assert ind.realized_vol(g, 3, 252, ddof=0).iloc[-1] == pytest.approx(0.0, abs=1e-12)
    alt = pd.Series(np.exp(np.cumsum([0, 0.02, -0.02, 0.02, -0.02])))
    assert ind.realized_vol(alt, 4, 252, ddof=0).iloc[-1] == pytest.approx(0.02 * np.sqrt(252))


def test_inputs_not_mutated_and_bad_window():
    before = X.copy()
    ind.sma(X, 3), ind.ema(X, 3), ind.rsi(X, 2), ind.zscore(X, 3, ddof=0)
    pd.testing.assert_series_equal(X, before)
    with pytest.raises(ValueError):
        ind.sma(X, 0)
