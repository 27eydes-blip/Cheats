"""Deterministic position sizer (client decision #10).

* Target size = ``risk.max_position_pct`` x equity at the close of day t, in
  WHOLE shares, leaving enough cash for the configured per-side costs
  (commission + spread + slippage from ``config.costs``).
* At fill time (open of t+1) a gap can make the order unaffordable;
  :func:`affordable_shares` cuts it to the largest affordable whole-share
  quantity. The caller (backtester / paper broker) logs the reduction.

The sizer never decides WHETHER to trade (policy) or whether a trade is
allowed (risk engine); it only computes quantities.
"""

from __future__ import annotations

import math
from typing import Any


def cost_rate(cfg: dict[str, Any]) -> float:
    """Per-side cost as a fraction of notional: (commission + spread + slippage) bps / 10,000."""
    c = cfg["costs"]
    return (float(c["commission_bps"]) + float(c["spread_bps_per_side"]) + float(c["slippage_bps"])) / 1e4


def target_shares(equity: float, price: float, cfg: dict[str, Any]) -> int:
    """Whole shares for a full-size position: floor(max_position_pct * equity / (price * (1 + cost)))."""
    if price <= 0 or not math.isfinite(price) or equity <= 0:
        return 0
    budget = float(cfg["risk"]["max_position_pct"]) * equity
    return int(math.floor(budget / (price * (1.0 + cost_rate(cfg)))))


def affordable_shares(cash: float, price: float, cfg: dict[str, Any]) -> int:
    """Largest whole-share quantity whose cost including fees fits in ``cash``."""
    if price <= 0 or not math.isfinite(price) or cash <= 0:
        return 0
    return int(math.floor(cash / (price * (1.0 + cost_rate(cfg)))))
