"""Technical indicators: pure, vectorized functions.

Every function:
* takes pandas Series and explicit parameters (no numeric defaults; values come
  from ``config/settings.yaml`` via the calling strategy);
* returns new Series/DataFrames and never mutates its inputs;
* is CAUSAL: the value at row t depends only on rows <= t. All windows look
  backward; nothing uses negative shifts or centred windows.
* returns NaN during warm-up (until enough history exists).

Conventions (documented because platforms differ):
* EMA: ``span`` n, alpha = 2/(n+1), recursive form seeded with the first
  observation (pandas ``adjust=False``), NaN until n observations exist.
* Wilder smoothing (RSI, ATR): alpha = 1/n, seeded with the simple mean of the
  first n inputs.
* Standard deviation uses ``ddof`` passed by the caller (config: population, 0).
"""

from __future__ import annotations

import numpy as np
import pandas as pd


def _check_window(n: int, name: str = "window") -> None:
    if int(n) != n or n < 1:
        raise ValueError(f"{name} must be a positive integer, got {n}")


def sma(s: pd.Series, n: int) -> pd.Series:
    """Simple moving average over the last ``n`` rows (NaN until n rows)."""
    _check_window(n)
    return s.rolling(n, min_periods=n).mean()


def ema(s: pd.Series, n: int) -> pd.Series:
    """Exponential moving average, span ``n`` (alpha = 2/(n+1)), NaN until n observations."""
    _check_window(n)
    return s.ewm(span=n, adjust=False, min_periods=n).mean()


def wilder_smooth(s: pd.Series, n: int, first_valid: int) -> pd.Series:
    """Wilder's smoothing: seed = mean of ``s[first_valid : first_valid+n]``, then
    ``avg_t = (avg_{t-1} * (n-1) + s_t) / n``.

    Args:
        s: Input series (e.g. gains, losses, true range).
        n: Smoothing period.
        first_valid: Position of the first usable input value.
    """
    _check_window(n)
    out = pd.Series(np.nan, index=s.index, dtype="float64")
    seed_pos = first_valid + n - 1
    if len(s) <= seed_pos:
        return out
    tail = s.iloc[seed_pos:].astype("float64").copy()
    tail.iloc[0] = s.iloc[first_valid:seed_pos + 1].mean()
    out.iloc[seed_pos:] = tail.ewm(alpha=1.0 / n, adjust=False).mean().to_numpy()
    return out


def rsi(close: pd.Series, n: int) -> pd.Series:
    """Wilder RSI. 100 when there are no losses in the window, 50 when flat."""
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = wilder_smooth(gain, n, first_valid=1)
    avg_loss = wilder_smooth(loss, n, first_valid=1)
    rs = avg_gain / avg_loss
    out = 100.0 - 100.0 / (1.0 + rs)
    out = out.where(avg_loss != 0, 100.0)
    out = out.where(~((avg_loss == 0) & (avg_gain == 0)), 50.0)
    return out.where(avg_gain.notna())


def macd(close: pd.Series, fast: int, slow: int, signal: int) -> pd.DataFrame:
    """MACD line (EMA fast - EMA slow), signal line (EMA of MACD), histogram."""
    if fast >= slow:
        raise ValueError("macd fast period must be < slow period")
    line = ema(close, fast) - ema(close, slow)
    sig = ema(line, signal)
    return pd.DataFrame({"macd": line, "signal": sig, "hist": line - sig}, index=close.index)


def bollinger(close: pd.Series, n: int, num_std: float, ddof: int) -> pd.DataFrame:
    """Bollinger Bands: middle = SMA(n), upper/lower = middle +/- num_std * std(n)."""
    mid = sma(close, n)
    sd = close.rolling(n, min_periods=n).std(ddof=ddof)
    return pd.DataFrame({"middle": mid, "upper": mid + num_std * sd, "lower": mid - num_std * sd,
                         "std": sd}, index=close.index)


def zscore(s: pd.Series, n: int, ddof: int) -> pd.Series:
    """(s - SMA(n)) / std(n). NaN where std is zero."""
    mean = sma(s, n)
    sd = s.rolling(n, min_periods=n).std(ddof=ddof)
    return (s - mean) / sd.replace(0.0, np.nan)


def true_range(high: pd.Series, low: pd.Series, close: pd.Series) -> pd.Series:
    """max(high-low, |high-prev close|, |low-prev close|); first row is high-low."""
    prev = close.shift(1)
    tr = pd.concat([high - low, (high - prev).abs(), (low - prev).abs()], axis=1).max(axis=1)
    return tr.where(high.notna() & low.notna())


def atr(high: pd.Series, low: pd.Series, close: pd.Series, n: int) -> pd.Series:
    """Average True Range with Wilder smoothing (seeded with the mean of the first n TRs)."""
    return wilder_smooth(true_range(high, low, close), n, first_valid=0)


def donchian(high: pd.Series, low: pd.Series, n: int) -> pd.DataFrame:
    """Donchian channel over the last n rows INCLUDING today.

    Breakout rules must compare today's close with the channel of the PRIOR n
    rows, i.e. ``donchian(...).shift(1)``.
    """
    _check_window(n)
    return pd.DataFrame({"upper": high.rolling(n, min_periods=n).max(),
                         "lower": low.rolling(n, min_periods=n).min()}, index=high.index)


def rolling_vwap(high: pd.Series, low: pd.Series, close: pd.Series, volume: pd.Series,
                 n: int) -> pd.Series:
    """Rolling DAILY VWAP approximation: sum(typical price * volume) / sum(volume)
    over the last n sessions, typical price = (high + low + close) / 3.

    This is NOT a true VWAP, which requires intraday trades.
    """
    _check_window(n)
    tp = (high + low + close) / 3.0
    num = (tp * volume).rolling(n, min_periods=n).sum()
    den = volume.rolling(n, min_periods=n).sum()
    return num / den.replace(0.0, np.nan)


def volume_ratio(volume: pd.Series, n: int) -> pd.Series:
    """Today's volume divided by the mean volume of the PRIOR n sessions (today excluded)."""
    avg = sma(volume, n).shift(1)
    return volume / avg.replace(0.0, np.nan)


def lookback_return(close: pd.Series, lookback: int, skip: int) -> pd.Series:
    """Return from ``lookback`` sessions ago to ``skip`` sessions ago:
    close_{t-skip} / close_{t-lookback} - 1."""
    if not 0 <= skip < lookback:
        raise ValueError("need 0 <= skip < lookback")
    return close.shift(skip) / close.shift(lookback) - 1.0


def realized_vol(close: pd.Series, n: int, annualization: int, ddof: int) -> pd.Series:
    """Annualised standard deviation of daily log returns over the last n sessions."""
    r = np.log(close / close.shift(1))
    return r.rolling(n, min_periods=n).std(ddof=ddof) * np.sqrt(annualization)
