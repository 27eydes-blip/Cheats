"""Minimal day-by-day simulator used ONLY to exercise the risk engine.

Purpose: synthetic stress scenarios and the no-look-ahead test of the risk
engine. It is NOT the Phase 4 backtester: fills happen at the raw next-day
open with NO commission, spread or slippage, and it reports no performance
metrics.

Daily sequence for session d:
  1. OPEN of d: fill orders decided at the previous close at d's open
     (BUY quantities cut to what cash affords, logged as ``fill_reduced``).
  2. CLOSE of d: ``risk.mark_to_market`` -> forced exits (stop-loss, breaker),
     each reviewed by ``risk.review``.
  3. CLOSE of d: intent-driven proposals (exit if intent 0 and long; entry
     sized by the sizer if intent 1 and flat), each reviewed by ``risk.review``.
  4. Approved orders are queued for the open of the next session.
"""

from __future__ import annotations

from typing import Any, Callable, Mapping

import numpy as np
import pandas as pd

from src.engine.sizer import affordable_shares, target_shares
from src.logging_utils.audit_log import AuditLog
from src.risk.risk_engine import (BUY, SELL, PortfolioState, Position, RiskEngine,
                                  TradeProposal)

SignalsFn = Callable[[pd.Timestamp, str], Mapping[str, Any]]


class RiskSimulator:
    """Drives a :class:`RiskEngine` over synthetic or real bars.

    Args:
        cfg: Configuration.
        market: ticker -> bars (open, high, low, close, volume), tz-naive session dates.
        intents: ticker -> Series of desired state (1 long, 0 flat) by date.
        initial_cash: Starting cash.
        audit: Optional audit log.
        drawdown_breaker_enabled: Passed to the risk engine.
        kill_switch_on: Optional {date: reason}: activate the runtime kill switch at that close.
        expected_signals / signals_fn: optional voter list and per-day signal lookup
            for the missing-signal check.
    """

    def __init__(self, cfg: dict[str, Any], market: Mapping[str, pd.DataFrame],
                 intents: Mapping[str, pd.Series], initial_cash: float,
                 audit: AuditLog | None = None, drawdown_breaker_enabled: bool = True,
                 kill_switch_on: Mapping[Any, str] | None = None,
                 expected_signals: list[str] | None = None, signals_fn: SignalsFn | None = None) -> None:
        self.cfg = cfg
        self.market = dict(market)
        self.intents = dict(intents)
        self.portfolio = PortfolioState(cash=float(initial_cash))
        self.risk = RiskEngine(cfg, audit=audit, drawdown_breaker_enabled=drawdown_breaker_enabled)
        self.kill_switch_on = {pd.Timestamp(k): v for k, v in (kill_switch_on or {}).items()}
        self.expected_signals = expected_signals
        self.signals_fn = signals_fn
        self.fills: list[dict[str, Any]] = []
        self.decisions: list[dict[str, Any]] = []

    def _bar(self, t: str, d: pd.Timestamp) -> pd.Series | None:
        df = self.market[t]
        return df.loc[d] if d in df.index else None

    def run(self) -> pd.DataFrame:
        """Run over the union of all tickers' dates; one output row per session."""
        dates = sorted(set().union(*[df.index for df in self.market.values()]))
        primary = next(iter(self.market))
        pending: list[TradeProposal] = []
        rows = []
        for d in dates:
            d = pd.Timestamp(d)
            notes: list[str] = []
            # 1. fills at the open
            for order in pending:
                bar = self._bar(order.ticker, d)
                if bar is None or not np.isfinite(bar["open"]) or bar["open"] <= 0:
                    notes.append(f"{order.ticker} {order.side} cancelled: no valid open on {d.date()}")
                    continue
                px = float(bar["open"])
                if order.side == BUY:
                    qty = min(order.quantity, affordable_shares(self.portfolio.cash, px, self.cfg))
                    if qty < order.quantity:
                        notes.append(f"fill_reduced {order.ticker} {order.quantity}->{qty} (gap at open)")
                    if qty <= 0:
                        continue
                    self.portfolio.cash -= qty * px
                    pos = self.portfolio.positions.get(order.ticker)
                    if pos:
                        new = pos.shares + qty
                        pos.entry_price = (pos.entry_price * pos.shares + px * qty) / new
                        pos.shares = new
                    else:
                        self.portfolio.positions[order.ticker] = Position(qty, px, d)
                    self.fills.append({"date": d, "ticker": order.ticker, "side": BUY, "qty": qty,
                                       "price": px, "source": order.source})
                    notes.append(f"BUY {qty} {order.ticker} @ {px:.2f} ({order.source})")
                else:
                    pos = self.portfolio.positions[order.ticker]
                    qty = min(order.quantity, pos.shares)
                    self.portfolio.cash += qty * px
                    ret = px / pos.entry_price - 1.0
                    pos.shares -= qty
                    if pos.shares == 0:
                        del self.portfolio.positions[order.ticker]
                    self.fills.append({"date": d, "ticker": order.ticker, "side": SELL, "qty": qty,
                                       "price": px, "source": order.source, "return_vs_entry": ret})
                    notes.append(f"SELL {qty} {order.ticker} @ {px:.2f} ({order.source}, {ret:+.2%} vs entry)")
            pending = []

            if d in self.kill_switch_on:
                self.risk.activate_kill_switch(self.kill_switch_on[d], d)
                notes.append(f"KILL SWITCH: {self.kill_switch_on[d]}")

            # 2. close: mark to market, forced exits
            n_events = len(self.risk.events)
            forced = self.risk.mark_to_market(d, self.portfolio, self.market)
            notes += [e["event"] for e in self.risk.events[n_events:]]
            exiting: set[str] = set()
            for prop in forced:
                self._review(prop, pending, notes)
                exiting.add(prop.ticker)

            # 3. intent-driven proposals
            prices = {t: float(self.market[t].loc[:d]["close"].iloc[-1]) for t in self.portfolio.positions}
            equity = self.portfolio.equity(prices)
            for t, intent_s in self.intents.items():
                bar = self._bar(t, d)
                if bar is None or d not in intent_s.index or t in exiting:
                    continue
                intent = intent_s.loc[d]
                held = self.portfolio.shares(t)
                if held > 0 and intent == 0:
                    self._review(TradeProposal(d, t, SELL, held, float(bar["close"]), "policy",
                                               "intent flat"), pending, notes)
                elif held == 0 and intent == 1:
                    qty = target_shares(equity, float(bar["close"]), self.cfg)
                    sig = self.signals_fn(d, t) if self.signals_fn else None
                    self._review(TradeProposal(d, t, BUY, qty, float(bar["close"]), "policy",
                                               "intent long"), pending, notes,
                                 expected=self.expected_signals, signals=sig)

            rows.append({"date": d, "equity": equity, "cash": self.portfolio.cash,
                         "position": {t: p.shares for t, p in self.portfolio.positions.items()},
                         "held_primary": self.portfolio.shares(primary),
                         "pending_primary": sum((1 if o.side == BUY else -1)
                                                for o in pending if o.ticker == primary),
                         "notes": "; ".join(notes)})
        return pd.DataFrame(rows)

    def _review(self, prop: TradeProposal, pending: list[TradeProposal], notes: list[str],
                expected: list[str] | None = None, signals: Mapping[str, Any] | None = None) -> None:
        dec = self.risk.review(prop, self.portfolio, self.market, expected, signals)
        self.decisions.append({"date": prop.date, "ticker": prop.ticker, "side": prop.side,
                               "qty": prop.quantity, "source": prop.source,
                               "approved": dec.approved, "rule": dec.rule,
                               "all_rules": dec.triggered, "message": dec.message})
        if dec.approved:
            pending.append(prop)
            notes.append(f"APPROVED {prop.side} {prop.quantity} {prop.ticker} ({prop.source})")
        else:
            notes.append(f"REJECTED {prop.side} {prop.ticker} ({prop.source}): {','.join(dec.triggered)}")


class RiskAdapter:
    """``generate(df)`` wrapper for the no-look-ahead checker: single ticker, intents from a
    supplied causal function of the bars, full risk loop."""

    def __init__(self, cfg: dict[str, Any], intent_fn: Callable[[pd.DataFrame], pd.Series],
                 initial_cash: float, drawdown_breaker_enabled: bool = True) -> None:
        self.cfg = cfg
        self.intent_fn = intent_fn
        self.initial_cash = initial_cash
        self.breaker = drawdown_breaker_enabled
        self.name = "risk_engine"

    def generate(self, df: pd.DataFrame) -> pd.DataFrame:
        """Run the simulator; one row per session."""
        sim = RiskSimulator(self.cfg, {"X": df}, {"X": self.intent_fn(df)}, self.initial_cash,
                            drawdown_breaker_enabled=self.breaker)
        out = sim.run()
        return pd.DataFrame({"date": out["date"], "signal": out["held_primary"],
                             "target_position": out["pending_primary"],
                             "strength": out["equity"], "reason": out["notes"]})
