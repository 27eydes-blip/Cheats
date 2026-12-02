"""Paper broker: simulated fills only. No real broker, no network, no money.

Fills use the SAME :class:`~src.backtest.costs.CostModel` and the same arithmetic as the
backtester (spread + slippage on the fill price, commission on notional, BUY quantity
cut to what cash affords).

An order can fill only at the OPEN of the session right after the close at which it was
decided. At fill time the broker re-checks it and refuses it (``not_filled``,
``expired`` or ``cancelled_kill_switch``) when it is:
  * malformed (side, quantity, reference price, ticker) or for a ticker with no valid open;
  * stale (decided before the previous close) or still waiting for approval;
  * out of policy now (different system / ticker than configured, the autonomy mode no longer
    places orders, or the system is no longer permitted to trade);
  * a policy order while the kill switch is on (forced risk exits still fill);
  * a BUY when a position is already open, or a SELL of more shares than held (no shorting).
"""

from __future__ import annotations

import math
from typing import Any

import pandas as pd

from src.backtest.costs import CostModel
from src.engine.sizer import affordable_shares
from src.paper.store import FORCED_SOURCES, OPEN_STATUSES, PaperStore
from src.risk.risk_engine import BUY, SELL, PortfolioState, Position


class PaperBroker:
    """Simulated execution against the paper store."""

    def __init__(self, cfg: dict[str, Any], store: PaperStore) -> None:
        self.cfg = cfg
        self.store = store
        self.costs = CostModel.from_config(cfg)

    def _reject_reason(self, o: dict[str, Any], prev_session: pd.Timestamp | None, open_px: float | None,
                       portfolio: PortfolioState, kill_on: bool, policy: dict[str, Any]) -> tuple[str, str] | None:
        forced = o["source"] in FORCED_SOURCES
        if o["status"] == "awaiting_approval":
            return "expired", "not approved before the next open"
        if prev_session is None or o["decision_date"] != str(prev_session.date()):
            return "expired", f"decided {o['decision_date']}; only orders from the previous close can fill"
        if kill_on and not forced:
            return "cancelled_kill_switch", "kill switch on at the open"
        if o["side"] not in (BUY, SELL) or not isinstance(o["quantity"], int) or o["quantity"] <= 0 \
                or not (isinstance(o["reference_price"], float) and math.isfinite(o["reference_price"])
                        and o["reference_price"] > 0):
            return "not_filled", "malformed order"
        if open_px is None or not math.isfinite(open_px) or open_px <= 0:
            return "not_filled", f"no valid open price for {o['ticker']}"
        if not forced:
            if o["ticker"] != policy["ticker"] or o["system"] != policy["system"]:
                return "not_filled", "out of policy: ticker/system differs from paper config"
            if not policy["orders_allowed"]:
                return "not_filled", f"out of policy: {policy['why_not']}"
        held = portfolio.shares(o["ticker"])
        if o["side"] == BUY and held > 0:
            return "not_filled", "a position is already open (one position per ticker)"
        if o["side"] == SELL and o["quantity"] > held:
            return "not_filled", f"sell {o['quantity']} > held {held}; shorting disabled"
        return None

    def fill_at_open(self, session: pd.Timestamp, prev_session: pd.Timestamp | None, open_prices: dict[str, float],
                     portfolio: PortfolioState, kill_on: bool, policy: dict[str, Any]) -> list[dict[str, Any]]:
        """Process every open order at the open of ``session``; mutate ``portfolio``; return fills."""
        fills = []
        for o in self.store.orders(statuses=OPEN_STATUSES):
            px = open_prices.get(o["ticker"])
            bad = self._reject_reason(o, prev_session, px, portfolio, kill_on, policy)
            if bad:
                self.store.mark(o["id"], bad[0], "paper_broker", bad[1])
                continue
            if o["side"] == BUY:
                qty = min(o["quantity"], affordable_shares(portfolio.cash, px, self.cfg))
                if qty <= 0:
                    self.store.mark(o["id"], "not_filled", "paper_broker", "insufficient cash at the open")
                    continue
                fill = self.costs.buy_price(px)
                comm = self.costs.commission(qty * fill)
                portfolio.cash -= qty * fill + comm
                portfolio.positions[o["ticker"]] = Position(qty, fill, session)
            else:
                qty = o["quantity"]
                pos = portfolio.positions[o["ticker"]]
                fill = self.costs.sell_price(px)
                comm = self.costs.commission(qty * fill)
                portfolio.cash += qty * fill - comm
                if qty == pos.shares:
                    del portfolio.positions[o["ticker"]]
                else:
                    portfolio.positions[o["ticker"]] = Position(pos.shares - qty, pos.entry_price, pos.entry_date)
            note = "filled" if qty == o["quantity"] else f"filled {qty} of {o['quantity']} (cash at the open)"
            self.store.mark(o["id"], "filled", "paper_broker", note, fill_date=str(session.date()),
                            fill_quantity=int(qty), fill_price=float(fill), commission=float(comm))
            fills.append({"order_id": o["id"], "side": o["side"], "qty": qty, "fill": fill, "commission": comm,
                          "ref_open": px, "source": o["source"]})
        return fills
