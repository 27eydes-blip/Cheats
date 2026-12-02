"""Deterministic position sizer (client decision #10).

* Target size = ``risk.max_position_pct`` x equity at the close of day t, in
  WHOLE shares, leaving enough cash for the configured costs (the same
  :class:`~src.backtest.costs.CostModel` the backtester uses to fill).
* At fill time (open of t+1) a gap can make the order unaffordable;
  :func:`affordable_shares` cuts it to the largest affordable whole-share
  quantity. The caller (backtester / paper broker) logs the reduction.

The sizer never decides WHETHER to trade (policy) or whether a trade is
allowed (risk engine); it only computes quantities.
"""

from __future__ import annotations

import math
from typing import Any

from src.backtest.costs import CostModel


def cost_rate(cfg: dict[str, Any]) -> float:
    """Approximate per-side cost fraction: (commission + spread + slippage) bps / 10,000.

    Used by the risk engine's cash check; exact cash needs come from :class:`CostModel`.
    """
    c = cfg["costs"]
    return (float(c["commission_bps"]) + float(c["spread_bps_per_side"]) + float(c["slippage_bps"])) / 1e4


def target_shares(equity: float, price: float, cfg: dict[str, Any]) -> int:
    """Whole shares for a full-size position at ``price``, costs included."""
    if price <= 0 or not math.isfinite(price) or equity <= 0:
        return 0
    budget = float(cfg["risk"]["max_position_pct"]) * equity
    return int(math.floor(budget / CostModel.from_config(cfg).buy_cash_per_share(price)))


def affordable_shares(cash: float, price: float, cfg: dict[str, Any]) -> int:
    """Largest whole-share quantity whose cost including fees fits in ``cash``."""
    if price <= 0 or not math.isfinite(price) or cash <= 0:
        return 0
    return int(math.floor(cash / CostModel.from_config(cfg).buy_cash_per_share(price)))
