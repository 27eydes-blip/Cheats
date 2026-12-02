"""Shared cost model (backtester, sizer and paper broker all use this module).

From ``config.costs`` (pre-registered):
* spread_bps_per_side + slippage_bps move the FILL PRICE against us:
  buy fill  = open x (1 + (spread + slippage) / 10,000)
  sell fill = open x (1 - (spread + slippage) / 10,000)
* commission_bps is charged on the filled notional (fill price x shares).

So one round trip at an unchanged price costs about 2 x (1 + 1 + 5) = 14 bps.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class CostModel:
    """Per-side trading costs in basis points."""

    commission_bps: float
    spread_bps_per_side: float
    slippage_bps: float

    @classmethod
    def from_config(cls, cfg: dict[str, Any]) -> "CostModel":
        """Build from ``config.costs``."""
        c = cfg["costs"]
        return cls(float(c["commission_bps"]), float(c["spread_bps_per_side"]), float(c["slippage_bps"]))

    @property
    def price_impact(self) -> float:
        """Fractional adverse price move per side (spread + slippage)."""
        return (self.spread_bps_per_side + self.slippage_bps) / 1e4

    @property
    def commission_rate(self) -> float:
        """Commission as a fraction of filled notional."""
        return self.commission_bps / 1e4

    def buy_price(self, reference: float) -> float:
        """Fill price for a buy at ``reference`` (e.g. the open)."""
        return reference * (1.0 + self.price_impact)

    def sell_price(self, reference: float) -> float:
        """Fill price for a sell at ``reference``."""
        return reference * (1.0 - self.price_impact)

    def commission(self, notional: float) -> float:
        """Commission on a filled notional."""
        return abs(notional) * self.commission_rate

    def buy_cash_per_share(self, reference: float) -> float:
        """Total cash needed per share bought at ``reference`` (fill price + commission)."""
        return self.buy_price(reference) * (1.0 + self.commission_rate)

    def sell_cash_per_share(self, reference: float) -> float:
        """Net cash received per share sold at ``reference`` (fill price - commission)."""
        return self.sell_price(reference) * (1.0 - self.commission_rate)
