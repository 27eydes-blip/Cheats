"""Load and validate the portfolio configuration (``config/portfolio.yaml``)."""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

import yaml

from src.config import PROJECT_ROOT

PORTFOLIO_CONFIG = PROJECT_ROOT / "config" / "portfolio.yaml"
FREQUENCIES = ("monthly", "weekly", "daily", "every_n_sessions")


class PortfolioConfigError(ValueError):
    """Invalid portfolio configuration."""


def load_portfolio_config(path: Path | str = PORTFOLIO_CONFIG, overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    """The validated ``portfolio`` section, with optional nested overrides (tests)."""
    p = copy.deepcopy(yaml.safe_load(Path(path).read_text(encoding="utf-8"))["portfolio"])
    for k, v in (overrides or {}).items():
        if isinstance(v, dict):
            p[k] = {**p.get(k, {}), **v}
        else:
            p[k] = v
    validate(p)
    return p


def _frac(name: str, x: Any, lo: float = 0.0, hi: float = 1.0, lo_open: bool = False) -> None:
    if not isinstance(x, (int, float)) or isinstance(x, bool) or not (lo < x if lo_open else lo <= x) or x > hi:
        raise PortfolioConfigError(f"{name} must be a number in {'(' if lo_open else '['}{lo}, {hi}], got {x!r}")


def validate(p: dict[str, Any]) -> None:
    _frac("cash_buffer_pct", p["cash_buffer_pct"], hi=0.99)
    if not isinstance(p["prices_adjusted"], bool):
        raise PortfolioConfigError("prices_adjusted must be true or false")
    r = p["rebalance"]
    if r["frequency"] not in FREQUENCIES:
        raise PortfolioConfigError(f"rebalance.frequency must be one of {FREQUENCIES}")
    if not isinstance(r["every_n_sessions"], int) or r["every_n_sessions"] < 1:
        raise PortfolioConfigError("rebalance.every_n_sessions must be a positive integer")
    s = p["selection"]
    if s["method"] not in ("top_n", "top_quantile"):
        raise PortfolioConfigError("selection.method must be top_n or top_quantile")
    if not isinstance(s["top_n"], int) or s["top_n"] < 1:
        raise PortfolioConfigError("selection.top_n must be a positive integer")
    _frac("selection.top_quantile", s["top_quantile"], lo_open=True)
    z = p["sizing"]
    if z["method"] not in ("equal_weight", "volatility_scaled"):
        raise PortfolioConfigError("sizing.method must be equal_weight or volatility_scaled")
    if not isinstance(z["vol_lookback"], int) or z["vol_lookback"] < 2:
        raise PortfolioConfigError("sizing.vol_lookback must be an integer >= 2")
    _frac("sizing.max_position_pct", z["max_position_pct"], lo_open=True)
    k = p["risk"]
    for name in ("max_total_exposure_pct", "max_position_pct", "max_group_pct", "max_daily_loss_pct",
                 "max_drawdown_pct"):
        _frac(f"risk.{name}", k[name], lo_open=True)
    if z["max_position_pct"] > k["max_position_pct"]:
        raise PortfolioConfigError("sizing.max_position_pct may not exceed risk.max_position_pct")
