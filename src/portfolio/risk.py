"""Portfolio-level risk engine (Phase 10). A NEW class: the single-ticker ``RiskEngine`` in
``src/risk`` is not changed, so the single-ticker backtester behaves exactly as before.

Rules (checked at the decision close, on the proposed orders, at decision-close prices):
  drawdown_breaker   equity <= peak x (1 - max_drawdown_pct): liquidate everything (forced sells
                     decided at that close, filled next open) and refuse every later buy. It stays
                     tripped, as the single-ticker breaker does (client decision).
  daily_loss_halt    equity fell >= max_daily_loss_pct from the previous close: no buy decided at
                     this close (sells still allowed).
  position_cap       a position's value after the trade may not exceed max_position_pct x equity.
  group_cap          a group's (sector's) value may not exceed max_group_pct x equity.
  total_exposure     invested value may not exceed max_total_exposure_pct x equity.
  insufficient_cash  buys may not cost more than the cash available after the sells.
A buy that breaks a cap is CUT to the largest whole-share quantity that fits (the cut is logged as a
rejection with the rule, the values checked and the quantities); sells are never blocked. Every
rejection and event is kept in memory and, if an audit log is given, written to it.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

import pandas as pd

from src.backtest.costs import CostModel

BUY, SELL = "BUY", "SELL"
TOL = 1e-9


@dataclass
class Order:
    """An order decided at a close, to fill at the next open."""

    decided: pd.Timestamp
    ticker: str
    side: str
    qty: int
    reason: str


@dataclass
class PortfolioRiskEngine:
    """See module docstring."""

    rcfg: dict[str, Any]
    costs: CostModel
    groups: dict[str, str] = field(default_factory=dict)
    audit: Any = None
    peak: float | None = None
    last_equity: float | None = None
    tripped: bool = False
    trip_date: pd.Timestamp | None = None
    halt_date: pd.Timestamp | None = None
    rejections: list[dict[str, Any]] = field(default_factory=list)
    events: list[dict[str, Any]] = field(default_factory=list)

    # ------------------------------------------------------------------ state
    def _event(self, d: pd.Timestamp, event: str, values: dict[str, Any], message: str) -> None:
        self.events.append({"date": d, "event": event, "values": values, "message": message})
        if self.audit is not None:
            self.audit.log_event(event_date=d, ticker=None, event=event, values=values, message=message)

    def _reject(self, d: pd.Timestamp, o: Order, rule: str, values: dict[str, Any], message: str, kept: int) -> None:
        rec = {"date": d, "ticker": o.ticker, "side": o.side, "qty": o.qty, "kept_qty": kept, "rule": rule,
               "values": values, "message": message}
        self.rejections.append(rec)
        if self.audit is not None:
            self.audit.log_rejection(decision_date=d, ticker=o.ticker, side=o.side, quantity=o.qty,
                                     reference_price=values.get("price"), source=o.reason, rule=rule,
                                     all_rules=[rule], values={**values, "kept_qty": kept}, message=message)

    def mark(self, d: pd.Timestamp, equity: float) -> None:
        """Close of ``d``: update the peak, the daily-loss halt and the breaker."""
        r = self.rcfg
        if self.last_equity is not None and self.last_equity > 0:
            chg = equity / self.last_equity - 1.0
            if chg <= -float(r["max_daily_loss_pct"]) + TOL:
                self.halt_date = d
                self._event(d, "daily_loss_halt", {"change": chg, "limit": r["max_daily_loss_pct"]},
                            f"portfolio fell {chg:.2%} today: no new buys decided at this close")
        self.peak = equity if self.peak is None else max(self.peak, equity)
        if not self.tripped and self.peak > 0 and equity <= self.peak * (1 - float(r["max_drawdown_pct"])) + TOL:
            self.tripped, self.trip_date = True, d
            self._event(d, "drawdown_breaker_tripped", {"equity": equity, "peak": self.peak,
                                                         "drawdown": equity / self.peak - 1.0,
                                                         "limit": r["max_drawdown_pct"]},
                        "portfolio drawdown breaker tripped: liquidate everything, no further buys")
        self.last_equity = equity

    # ------------------------------------------------------------------ review
    def review(self, d: pd.Timestamp, orders: list[Order], shares: dict[str, int], prices: dict[str, float],
               cash: float, equity: float) -> list[Order]:
        """Approve / cut the proposed orders (sells first, then buys in the given order)."""
        r = self.rcfg
        sells = [o for o in orders if o.side == SELL]
        buys = [o for o in orders if o.side == BUY]
        post = dict(shares)
        cash_after = cash
        for o in sells:
            post[o.ticker] = post.get(o.ticker, 0) - o.qty
            cash_after += o.qty * self.costs.sell_cash_per_share(prices[o.ticker])
        approved = list(sells)
        value = lambda t: post.get(t, 0) * prices[t]  # noqa: E731
        for o in buys:
            px = prices[o.ticker]
            if self.tripped:
                self._reject(d, o, "drawdown_breaker", {"trip_date": str(self.trip_date.date()), "price": px},
                             "portfolio drawdown breaker is tripped: no buys", 0)
                continue
            if self.halt_date == d:
                self._reject(d, o, "daily_loss_halt", {"price": px}, "daily-loss halt today: no buys", 0)
                continue
            limits = {
                "position_cap": float(r["max_position_pct"]) * equity - value(o.ticker),
                "group_cap": float(r["max_group_pct"]) * equity
                - sum(value(t) for t in post if self.groups.get(t, t) == self.groups.get(o.ticker, o.ticker)),
                "total_exposure": float(r["max_total_exposure_pct"]) * equity - sum(value(t) for t in post),
            }
            qty = o.qty
            for rule, room in limits.items():
                fit = max(0, int(math.floor((room + TOL) / px)))
                if fit < qty:
                    self._reject(d, o, rule, {"price": px, "room": room, "equity": equity, "requested": o.qty},
                                 f"{rule}: cut {qty} -> {fit} shares", fit)
                    qty = fit
            fit = max(0, int(math.floor((cash_after + TOL) / self.costs.buy_cash_per_share(px))))
            if fit < qty:
                self._reject(d, o, "insufficient_cash", {"price": px, "cash": cash_after, "requested": o.qty},
                             f"insufficient_cash: cut {qty} -> {fit} shares", fit)
                qty = fit
            if qty > 0:
                post[o.ticker] = post.get(o.ticker, 0) + qty
                cash_after -= qty * self.costs.buy_cash_per_share(px)
                approved.append(Order(o.decided, o.ticker, BUY, qty, o.reason))
        return approved
