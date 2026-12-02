"""Event-driven daily backtester (single ticker per run).

Timeline for each session d in the run:
  OPEN of d   1. overnight interest on cash: cash x ^IRX(previous session) / 100 / 252
              2. orders decided at the previous close fill at d's OPEN through the
                 shared :class:`CostModel` (spread + slippage on price, commission on
                 notional). BUY quantities are cut to what cash affords (logged).
  CLOSE of d  3. risk engine marks to market -> forced exits (stop-loss, breaker),
                 each reviewed by the risk engine
              4. strategy / policy proposals from signals at the close of d:
                 flat & entry signal -> BUY (sized by the sizer);
                 long & exit signal  -> SELL
                 each reviewed by the risk engine (if one is attached)
              5. approved orders are queued for the open of the next session
  END         an open position is valued at the final close MINUS the cost of selling
              (client decision #4); that is the final equity.

The run starts on the DECISION day: the session before the window start (so a
signal at that close fills at the first window open). Equity on that day is the
initial capital. Signals must be computed beforehand with data up to the
window end only; the loop never looks at a later bar.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Mapping

import numpy as np
import pandas as pd

from src.backtest.costs import CostModel
from src.engine.sizer import affordable_shares, target_shares
from src.logging_utils.audit_log import AuditLog
from src.risk.risk_engine import BUY, SELL, PortfolioState, Position, RiskEngine, TradeProposal


@dataclass
class BacktestResult:
    """Everything a run produced."""

    name: str
    ticker: str
    start: pd.Timestamp
    end: pd.Timestamp
    initial_capital: float
    breaker_enabled: bool | None
    equity: pd.Series                     # close-to-close, first point = decision day
    cash: pd.Series
    shares: pd.Series
    trades: pd.DataFrame
    fills: pd.DataFrame
    decisions: pd.DataFrame
    risk_events: list[dict[str, Any]] = field(default_factory=list)
    traded_notional: float = 0.0
    notes: pd.Series | None = None
    orders: pd.Series | None = None       # order decided at each close: +qty buy, -qty sell, 0 none

    @property
    def returns(self) -> pd.Series:
        """Daily equity returns (first day dropped)."""
        return self.equity.pct_change().iloc[1:]

    @property
    def in_market(self) -> pd.Series:
        """True on sessions where a position was held at the close (decision day excluded)."""
        return (self.shares > 0).iloc[1:]


def _decision_day(index: pd.DatetimeIndex, start: pd.Timestamp) -> int:
    i = int(index.searchsorted(start, "left"))
    return max(0, i - 1)


def run_backtest(name: str, bars: pd.DataFrame, entry: pd.Series, exit_: pd.Series,
                 start: Any, end: Any, cfg: dict[str, Any], *, ticker: str = "GOOG",
                 rf: pd.Series | None = None, use_risk: bool = True, breaker: bool = True,
                 expected_signals: list[str] | None = None,
                 signals_wide: pd.DataFrame | None = None, audit: AuditLog | None = None
                 ) -> BacktestResult:
    """Run one backtest.

    Args:
        name: Label for the run.
        bars: Adjusted OHLCV with history BEFORE ``start`` (for warm-up and data checks)
            and nothing after ``end`` is required (later rows are ignored).
        entry / exit_: Boolean series by date: at the close of d, open a position if flat
            and ``entry[d]``; close it if long and ``exit_[d]``.
        start / end: Evaluation window (inclusive).
        cfg: Configuration.
        rf: ^IRX close in percent by date (cash interest); missing -> config fallback rate.
        use_risk: Attach a fresh :class:`RiskEngine` (False for buy-and-hold benchmarks).
        breaker: Drawdown breaker enabled (ignored without risk).
        expected_signals / signals_wide: voters and their daily signals for the
            missing-signal check.
        audit: Optional audit log for the risk engine.
    """
    start, end = pd.Timestamp(start), pd.Timestamp(end)
    bars = bars.loc[:end]
    idx = bars.index
    d0 = _decision_day(idx, start)
    run_idx = idx[d0:]
    if len(run_idx) < 2:
        raise ValueError(f"{name}: window too short")
    costs = CostModel.from_config(cfg)
    capital = float(cfg["backtest"]["initial_capital"])
    fallback = float(cfg["backtest"]["risk_free_fallback_rate"])
    rf_prev = None
    if rf is not None:
        rf_prev = rf.reindex(run_idx.union(rf.index)).sort_index().ffill().reindex(run_idx).shift(1)

    entry = entry.reindex(run_idx).fillna(False).astype(bool).to_numpy()
    exit_a = exit_.reindex(run_idx).fillna(False).astype(bool).to_numpy()
    opens = bars["open"].to_numpy()[d0:]
    closes = bars["close"].to_numpy()[d0:]

    portfolio = PortfolioState(cash=capital)
    risk = RiskEngine(cfg, audit=audit, drawdown_breaker_enabled=breaker) if use_risk else None
    market = {ticker: bars}
    pending: list[TradeProposal] = []
    open_trade: dict[str, Any] | None = None
    trades, fills, decisions = [], [], []
    eq, cash_s, sh_s, notes_s, orders_s = [], [], [], [], []
    traded = 0.0

    def review(prop: TradeProposal, d: pd.Timestamp) -> None:
        if risk is None:
            pending.append(prop)
            decisions.append({"date": d, "side": prop.side, "qty": prop.quantity, "source": prop.source,
                              "approved": True, "rule": None, "message": "no risk engine"})
            return
        sig_today = None
        if expected_signals:
            sig_today = (signals_wide.loc[d, expected_signals].to_dict()
                         if signals_wide is not None and d in signals_wide.index else {})
        dec = risk.review(prop, portfolio, market, expected_signals if prop.side == BUY else None,
                          sig_today if prop.side == BUY else None)
        decisions.append({"date": d, "side": prop.side, "qty": prop.quantity, "source": prop.source,
                          "approved": dec.approved, "rule": dec.rule, "message": dec.message})
        if dec.approved:
            pending.append(prop)

    for i, d in enumerate(run_idx):
        note = []
        if i > 0:
            # 1. overnight interest on cash
            r = fallback * 100.0 if rf_prev is None or not np.isfinite(rf_prev.iat[i]) else rf_prev.iat[i]
            if portfolio.cash > 0:
                portfolio.cash += portfolio.cash * (r / 100.0) / 252.0
            # 2. fills at the open
            for o in pending:
                px = opens[i]
                if o.side == BUY:
                    qty = min(o.quantity, affordable_shares(portfolio.cash, px, cfg))
                    if qty < o.quantity:
                        note.append(f"fill_reduced {o.quantity}->{qty}")
                    if qty <= 0:
                        continue
                    fill = costs.buy_price(px)
                    comm = costs.commission(qty * fill)
                    portfolio.cash -= qty * fill + comm
                    portfolio.positions[ticker] = Position(qty, fill, d)
                    traded += qty * fill
                    open_trade = {"entry_date": d, "entry_price": fill, "shares": qty,
                                  "entry_cost": qty * fill + comm, "entry_source": o.source}
                    fills.append({"date": d, "side": BUY, "qty": qty, "ref_open": px, "fill": fill,
                                  "commission": comm, "source": o.source})
                else:
                    pos = portfolio.positions.pop(ticker)
                    fill = costs.sell_price(px)
                    comm = costs.commission(pos.shares * fill)
                    proceeds = pos.shares * fill - comm
                    portfolio.cash += proceeds
                    traded += pos.shares * fill
                    fills.append({"date": d, "side": SELL, "qty": pos.shares, "ref_open": px, "fill": fill,
                                  "commission": comm, "source": o.source})
                    trades.append(_close_trade(open_trade, d, fill, proceeds, o.source, run_idx))
                    open_trade = None
            pending = []

        # 3. close: mark to market, forced exits
        exiting = False
        if risk is not None:
            for prop in risk.mark_to_market(d, portfolio, market):
                review(prop, d)
                exiting = exiting or any(p.side == SELL for p in pending)
        # 4. proposals (none on the final day: they could never fill inside the window)
        held = portfolio.shares(ticker)
        last = i == len(run_idx) - 1
        if not last and not exiting:
            if held > 0 and exit_a[i]:
                review(TradeProposal(d, ticker, SELL, held, float(closes[i]), "signal", "exit signal"), d)
            elif held == 0 and entry[i]:
                equity_now = portfolio.cash
                qty = target_shares(equity_now, float(closes[i]), cfg)
                if qty > 0:
                    review(TradeProposal(d, ticker, BUY, qty, float(closes[i]), "signal", "entry signal"), d)
        held = portfolio.shares(ticker)
        equity = portfolio.cash + held * closes[i]
        if last and held > 0:
            # valued at the final close minus the cost of selling (client decision #4)
            proceeds = held * costs.sell_cash_per_share(closes[i])
            equity = portfolio.cash + proceeds
            trades.append(_close_trade(open_trade, d, costs.sell_price(closes[i]), proceeds,
                                       "end_of_window", run_idx))
        eq.append(equity)
        cash_s.append(portfolio.cash)
        sh_s.append(held)
        notes_s.append("; ".join(note))
        orders_s.append(sum(o.quantity if o.side == BUY else -o.quantity for o in pending))

    cols = ["entry_date", "exit_date", "shares", "entry_price", "exit_price", "pnl", "return",
            "sessions_held", "entry_source", "exit_reason"]
    return BacktestResult(
        name=name, ticker=ticker, start=start, end=end, initial_capital=capital,
        breaker_enabled=breaker if use_risk else None,
        equity=pd.Series(eq, index=run_idx, name=name), cash=pd.Series(cash_s, index=run_idx),
        shares=pd.Series(sh_s, index=run_idx), trades=pd.DataFrame(trades, columns=cols),
        fills=pd.DataFrame(fills), decisions=pd.DataFrame(decisions),
        risk_events=list(risk.events) if risk is not None else [], traded_notional=traded,
        notes=pd.Series(notes_s, index=run_idx), orders=pd.Series(orders_s, index=run_idx))


def _close_trade(t: Mapping[str, Any] | None, d: pd.Timestamp, exit_price: float, proceeds: float,
                 reason: str, idx: pd.DatetimeIndex) -> dict[str, Any]:
    if t is None:
        raise RuntimeError("closing a trade that was never opened")
    pnl = proceeds - t["entry_cost"]
    held = int(idx.get_loc(d) - idx.get_loc(t["entry_date"]))
    return {"entry_date": t["entry_date"], "exit_date": d, "shares": t["shares"],
            "entry_price": t["entry_price"], "exit_price": exit_price, "pnl": pnl,
            "return": pnl / t["entry_cost"], "sessions_held": held,
            "entry_source": t["entry_source"], "exit_reason": reason}


def signals_to_entry_exit(target_position: pd.Series) -> tuple[pd.Series, pd.Series]:
    """Standalone strategy: enter when the target is long, exit when it is flat."""
    return target_position == 1, target_position == 0


def is_finite(x: float) -> bool:
    """Small helper for reports."""
    return x is not None and math.isfinite(x)
