"""Shared fixtures: an isolated config and Yahoo-shaped synthetic data.

Synthetic data mimics yfinance's conventions exactly:
* index: tz-aware America/New_York midnight timestamps on real NYSE sessions;
* ``Close`` is split-adjusted but NOT dividend-adjusted;
* ``Adj Close`` is split- AND dividend-adjusted;
* ``Volume`` is split-adjusted.
"""

from __future__ import annotations

import copy
import shutil

import numpy as np
import pandas as pd
import pytest

from src.config import PROJECT_ROOT, load_config
from src.data.calendar import trading_sessions

SPLIT_DATE = pd.Timestamp("2022-07-18")
SPLIT_RATIO = 20.0
DIV_DATE = pd.Timestamp("2022-08-15")
DIV_AMOUNT = 0.5  # per post-split share


@pytest.fixture
def cfg(tmp_path):
    """Real config with every data path redirected into a temp directory."""
    c = copy.deepcopy(load_config())
    for key in ("raw", "processed", "metadata", "reports"):
        c["data"]["paths"][key] = str(tmp_path / key)
    return c


def make_yahoo_raw(start: str = "2022-05-02", end: str = "2022-10-31", seed: int = 7,
                   with_split: bool = True, with_dividend: bool = True) -> pd.DataFrame:
    """Build a Yahoo-shaped raw frame with a 20:1 split and one dividend."""
    rng = np.random.default_rng(seed)
    days = trading_sessions(pd.Timestamp(start), pd.Timestamp(end))
    n = len(days)
    # Actual traded (unadjusted) close: ~2250 before the split, ~112 after.
    rets = rng.normal(0.0, 0.012, n)
    rets[0] = 0.0
    split_adj_close = 110.0 * np.exp(np.cumsum(rets))          # continuous, split-adjusted
    open_ = split_adj_close * (1 + rng.normal(0, 0.004, n))
    high = np.maximum(open_, split_adj_close) * (1 + np.abs(rng.normal(0, 0.006, n)))
    low = np.minimum(open_, split_adj_close) * (1 - np.abs(rng.normal(0, 0.006, n)))
    volume = rng.integers(20_000_000, 40_000_000, n).astype(float)

    splits = np.zeros(n)
    if with_split:
        splits[days.get_loc(SPLIT_DATE)] = SPLIT_RATIO
    dividends = np.zeros(n)
    adj_close = split_adj_close.copy()
    if with_dividend:
        i = days.get_loc(DIV_DATE)
        dividends[i] = DIV_AMOUNT
        factor = 1 - DIV_AMOUNT / split_adj_close[i - 1]
        adj_close[:i] = split_adj_close[:i] * factor

    idx = pd.DatetimeIndex(days).tz_localize("America/New_York").rename("Date")
    return pd.DataFrame({
        "Open": open_, "High": high, "Low": low, "Close": split_adj_close,
        "Adj Close": adj_close, "Volume": volume,
        "Dividends": dividends, "Stock Splits": splits,
    }, index=idx)


@pytest.fixture
def yahoo_raw() -> pd.DataFrame:
    """Default synthetic raw frame."""
    return make_yahoo_raw()


@pytest.fixture
def processed(yahoo_raw):
    """Synthetic raw frame run through the cleaner."""
    from src.data.cleaner import clean
    df, _ = clean(yahoo_raw, "TEST", "equity", pd.Timestamp("2030-01-01"))
    return df


def make_market(n: int = 1200, seed: int = 11) -> pd.DataFrame:
    """Processed-style OHLCV with bull, bear, choppy and high-vol regimes plus volume spikes,
    so that every strategy produces long, bearish and flat periods."""
    rng = np.random.default_rng(seed)
    regimes = [(0.0010, 0.010), (-0.0012, 0.018), (0.0, 0.012), (0.0008, 0.035), (-0.0005, 0.009)]
    mu = np.empty(n)
    sd = np.empty(n)
    seg = n // len(regimes)
    for k, (m, s) in enumerate(regimes):
        mu[k * seg:], sd[k * seg:] = m, s
    r = rng.normal(mu, sd)
    close = 100.0 * np.exp(np.cumsum(r))
    open_ = close * np.exp(rng.normal(0, 0.004, n))
    high = np.maximum(open_, close) * (1 + np.abs(rng.normal(0, 0.006, n)))
    low = np.minimum(open_, close) * (1 - np.abs(rng.normal(0, 0.006, n)))
    volume = rng.lognormal(16, 0.25, n)
    spikes = rng.choice(np.arange(30, n), size=n // 40, replace=False)
    volume[spikes] *= rng.uniform(2.5, 5.0, len(spikes))
    idx = trading_sessions(pd.Timestamp("2010-01-04"), pd.Timestamp("2016-12-30"))[:n]
    return pd.DataFrame({"open": open_, "high": high, "low": low, "close": close,
                         "volume": volume}, index=idx)


@pytest.fixture(scope="session")
def market() -> pd.DataFrame:
    """Default synthetic market (1,200 sessions)."""
    return make_market()


@pytest.fixture(scope="session")
def real_audit_copy(tmp_path_factory):
    """A private copy of the real audit log, so dashboard tests that sign in on the real outputs
    never append test sign-ins to the real log. None if this checkout has no audit log."""
    src = PROJECT_ROOT / "logs" / "audit.sqlite"
    if not src.exists():
        return None
    dst = tmp_path_factory.mktemp("real_audit") / "audit.sqlite"
    shutil.copyfile(src, dst)
    return dst
