"""Phase 10 portfolio engine: many positions at once, scheduled rebalances, shared costs.

Timeline for each session d (the same rules as the single-ticker backtester):
  OPEN of d   1. overnight interest on cash: cash x ^IRX(previous session) / 100 / 252
              2. corporate actions with ex-date d (logged; applied to shares and cash only when
                 prices are NOT already adjusted)
              3. delistings: a holding whose last trading day was before d is liquidated at that
                 last close through the cost model, with a logged note; never silently
              4. orders decided at the previous close fill at d's OPEN through the shared
                 :class:`CostModel`: sells first, then buys (cut to the cash available, logged)
  CLOSE of d  5. mark to market (a holding with no bar today keeps its last close, logged)
              6. portfolio risk: daily-loss halt, drawdown breaker (forced liquidation)
              7. on a rebalance date: rank by the score at the close of d, select, size, review by
                 the portfolio risk engine; approved orders fill at the next open
  END         open positions are valued at the final close MINUS the cost of selling (as the
              single-ticker backtester does).

No look-ahead: at the close of d the engine reads only bars and scores dated <= d (it slices
every history to d before sizing). Scores are supplied by the caller and must themselves be
causal; ``tests/lookahead.py`` checks the engine by truncating, shuffling and corrupting
everything after a cut date.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from src.backtest.costs import CostModel
from src.portfolio import sizing
from src.portfolio.risk import BUY, SELL, Order, PortfolioRiskEngine
from src.portfolio.schedule import rebalance_dates


@dataclass
class CorporateAction:
    """``kind``: ``split`` (value = new shares per old share), ``cash_dividend`` (value = cash per
    share, ex-date = ``date``) or ``delisting`` (``date`` = last trading day)."""

    date: pd.Timestamp
    ticker: str
    kind: str
    value: float = 0.0


@dataclass
class PortfolioResult:
    """Everything a portfolio run produced."""

    start: pd.Timestamp
    end: pd.Timestamp
    initial_capital: float
    equity: pd.Series
    cash: pd.Series
    shares: pd.DataFrame                  # session x ticker, shares held at the close
    values: pd.DataFrame                  # session x ticker, market value at the close
    orders: pd.DataFrame                  # decided orders (after risk review)
    fills: pd.DataFrame
    notes: pd.DataFrame                   # every non-routine thing that happened, with a reason
    rejections: pd.DataFrame
    events: pd.DataFrame
    rebalances: list[pd.Timestamp]
    targets: dict[pd.Timestamp, dict[str, float]]
    cash_flows: pd.DataFrame              # interest, dividends, cash in lieu, by date and ticker
    final_liquidation_cost: dict[str, float] = field(default_factory=dict)


# ---------------------------------------------------------------- small, separately testable steps
def sizing_price(hist: dict[str, pd.DataFrame], t: str, d: pd.Timestamp) -> float:
    """Price used to size an order decided at the close of ``d``: that close (never a later one)."""
    return float(hist[t]["close"].loc[:d].iloc[-1])


def fill_price_reference(bars: dict[str, pd.DataFrame], t: str, d: pd.Timestamp) -> float:
    """Reference price for an order filled at session ``d``: the OPEN of ``d``."""
    return float(bars[t]["open"].loc[d])


def _note(notes: list[dict[str, Any]], d: pd.Timestamp, t: str | None, kind: str, msg: str) -> None:
    notes.append({"date": d, "ticker": t, "kind": kind, "message": msg})


def run_portfolio(bars: dict[str, pd.DataFrame], scores: pd.DataFrame, start: Any, end: Any,
                  cfg: dict[str, Any], pcfg: dict[str, Any], *, groups: dict[str, str] | None = None,
                  actions: list[CorporateAction] | None = None, rf: pd.Series | None = None,
                  audit: Any = None) -> PortfolioResult:
    """Run the portfolio over [start, end].

    Args:
        bars: ticker -> OHLCV with a session index (a delisted ticker's bars simply end).
        scores: session x ticker ranking signal, known at the CLOSE of each session (higher = better).
        cfg: main configuration (costs, initial capital, fallback rate: the same as the backtester).
        pcfg: portfolio configuration (``config/portfolio.yaml``).
        groups: ticker -> group/sector for the concentration cap (default: each ticker its own group).
        actions: corporate actions (splits, cash dividends, delistings).
        rf: ^IRX close in percent by date (missing -> config fallback rate).
    """
    start, end = pd.Timestamp(start), pd.Timestamp(end)
    groups = dict(groups or {})
    actions = list(actions or [])
    costs = CostModel.from_config(cfg)
    capital = float(cfg["backtest"]["initial_capital"])
    fallback = float(cfg["backtest"]["risk_free_fallback_rate"])
    tickers = sorted(bars)
    bars = {t: b.loc[:end] for t, b in bars.items()}
    all_idx = pd.DatetimeIndex(sorted(set().union(*[b.index for b in bars.values()]))) if bars else pd.DatetimeIndex([])
    i0 = max(0, int(all_idx.searchsorted(start, "left")) - 1)
    sessions = all_idx[i0:]
    if len(sessions) < 2:
        raise ValueError("portfolio window too short")
    delist = {a.ticker: pd.Timestamp(a.date) for a in actions if a.kind == "delisting"}
    by_date: dict[pd.Timestamp, list[CorporateAction]] = {}
    for a in actions:
        if a.kind in ("split", "cash_dividend"):
            by_date.setdefault(pd.Timestamp(a.date), []).append(a)
        elif a.kind != "delisting":
            raise ValueError(f"unknown corporate action kind {a.kind!r}")
    rf_prev = None
    if rf is not None:
        rf_prev = rf.reindex(sessions.union(rf.index)).sort_index().ffill().reindex(sessions).shift(1)
    reb = set(rebalance_dates(sessions, pcfg["rebalance"]))
    if pcfg["rebalance"].get("on_start", True):
        reb.add(sessions[0])
    risk = PortfolioRiskEngine(pcfg["risk"], costs, groups, audit)

    cash = capital
    shares: dict[str, int] = {}
    last_close: dict[str, float] = {}
    pending: list[Order] = []
    notes: list[dict[str, Any]] = []
    fills: list[dict[str, Any]] = []
    decided: list[dict[str, Any]] = []
    flows: list[dict[str, Any]] = []
    targets: dict[pd.Timestamp, dict[str, float]] = {}
    rebalances: list[pd.Timestamp] = []
    eq_s, cash_s, sh_rows, val_rows = [], [], [], []
    final_cost: dict[str, float] = {}

    for i, d in enumerate(sessions):
        if i > 0:
            # 1. interest
            r = fallback * 100.0 if rf_prev is None or not np.isfinite(rf_prev.iat[i]) else rf_prev.iat[i]
            if cash > 0:
                amt = cash * (r / 100.0) / 252.0
                cash += amt
                flows.append({"date": d, "ticker": None, "kind": "interest", "amount": amt})
            # 2. corporate actions (ex-date d, before the open)
            for a in by_date.get(d, []):
                held = shares.get(a.ticker, 0)
                if pcfg["prices_adjusted"]:
                    _note(notes, d, a.ticker, f"{a.kind}_logged",
                          f"{a.kind} {a.value} already reflected in the adjusted prices: no change to shares or cash")
                    continue
                if a.kind == "split":
                    new = held * a.value
                    whole = int(np.floor(new + 1e-9))
                    lieu = (new - whole) * last_close.get(a.ticker, 0.0) / a.value if held else 0.0
                    if held:
                        shares[a.ticker] = whole
                        cash += lieu
                        if lieu:
                            flows.append({"date": d, "ticker": a.ticker, "kind": "cash_in_lieu", "amount": lieu})
                    if a.ticker in last_close:
                        last_close[a.ticker] /= a.value
                    for o in pending:
                        if o.ticker == a.ticker:
                            o.qty = int(np.floor(o.qty * a.value + 1e-9))
                    _note(notes, d, a.ticker, "split_applied",
                          f"split {a.value}:1 - shares {held} -> {shares.get(a.ticker, 0)}, cash in lieu {lieu:.2f}; "
                          "pending orders rescaled")
                else:
                    amt = held * a.value
                    cash += amt
                    if held:
                        flows.append({"date": d, "ticker": a.ticker, "kind": "dividend", "amount": amt})
                    _note(notes, d, a.ticker, "dividend_applied",
                          f"cash dividend {a.value}/share on {held} shares = {amt:.2f}")
            # 3. delistings
            for t, last_day in delist.items():
                if d > last_day and shares.get(t, 0) > 0:
                    px = float(bars[t]["close"].loc[:last_day].iloc[-1])
                    q = shares.pop(t)
                    fill = costs.sell_price(px)
                    comm = costs.commission(q * fill)
                    cash += q * fill - comm
                    fills.append({"date": d, "ticker": t, "side": SELL, "qty": q, "ref_price": px, "fill": fill,
                                  "commission": comm, "reason": "delisting"})
                    _note(notes, d, t, "delisting_liquidation",
                          f"delisted after {last_day.date()}: {q} shares liquidated at the last available close "
                          f"{px:.4f} (fill {fill:.4f} after costs)")
                if d > last_day:
                    for o in [o for o in pending if o.ticker == t]:
                        pending.remove(o)
                        _note(notes, d, t, "order_cancelled", f"{o.side} {o.qty} cancelled: ticker delisted")
            # 4. fills at the open: sells, then buys
            for o in sorted(pending, key=lambda o: o.side != SELL):
                if d not in bars[o.ticker].index:
                    _note(notes, d, o.ticker, "order_cancelled", f"{o.side} {o.qty} cancelled: no bar at this open")
                    continue
                px = fill_price_reference(bars, o.ticker, d)
                if o.side == SELL:
                    q = min(o.qty, shares.get(o.ticker, 0))
                    if q <= 0:
                        continue
                    fill = costs.sell_price(px)
                    comm = costs.commission(q * fill)
                    cash += q * fill - comm
                    shares[o.ticker] -= q
                    if shares[o.ticker] == 0:
                        del shares[o.ticker]
                else:
                    q = min(o.qty, int(np.floor(cash / costs.buy_cash_per_share(px)))) if cash > 0 else 0
                    if q < o.qty:
                        _note(notes, d, o.ticker, "fill_reduced", f"BUY {o.qty} -> {q}: cash at the open")
                    if q <= 0:
                        continue
                    fill = costs.buy_price(px)
                    comm = costs.commission(q * fill)
                    cash -= q * fill + comm
                    shares[o.ticker] = shares.get(o.ticker, 0) + q
                fills.append({"date": d, "ticker": o.ticker, "side": o.side, "qty": q, "ref_price": px,
                              "fill": fill, "commission": comm, "reason": o.reason})
            pending = []

        # 5. close: mark to market
        hist = {t: b.loc[:d] for t, b in bars.items()}
        for t in tickers:
            if d in bars[t].index:
                last_close[t] = float(bars[t]["close"].loc[d])
        for t in list(shares):
            if d not in bars[t].index and not (t in delist and d > delist[t]):
                _note(notes, d, t, "stale_price", f"no bar today: valued at the last close {last_close[t]:.4f}")
        vals = {t: q * last_close[t] for t, q in shares.items()}
        equity = cash + sum(vals.values())
        last = i == len(sessions) - 1

        if last:
            for t, q in shares.items():
                net = q * costs.sell_cash_per_share(last_close[t])
                final_cost[t] = vals[t] - net
            equity = cash + sum(q * costs.sell_cash_per_share(last_close[t]) for t, q in shares.items())
        else:
            # 6. portfolio risk
            risk.mark(d, equity)
            orders: list[Order] = []
            if risk.tripped:
                orders = [Order(d, t, SELL, q, "risk:drawdown_breaker") for t, q in sorted(shares.items())]
            # 7. rebalance
            elif d in reb:
                rebalances.append(d)
                live = [t for t in tickers if d in bars[t].index and not (t in delist and d > delist[t])]
                sc = scores.reindex(columns=tickers).loc[:d]
                today = sc.iloc[-1] if len(sc) and sc.index[-1] == d else pd.Series(np.nan, index=tickers)
                chosen = sizing.select(today.reindex(live), pcfg["selection"])
                keep = [] if pcfg["selection"]["exit_on_drop"] else [t for t in shares if t not in chosen]
                prices = {t: sizing_price(hist, t, d) for t in set(chosen) | set(shares)}
                investable = equity * (1.0 - float(pcfg["cash_buffer_pct"]))
                investable -= sum(shares[t] * prices[t] for t in keep)
                w, wn = sizing.target_weights(chosen, hist, groups, pcfg)
                for n in wn:
                    _note(notes, d, None, "sizing", n)
                targets[d] = dict(w)
                tgt = {t: int(np.floor(max(0.0, w[t] * investable) / costs.buy_cash_per_share(prices[t])))
                       for t in chosen}
                for t in keep:
                    tgt[t] = shares[t]
                    _note(notes, d, t, "kept", "dropped out of the selection; kept (exit_on_drop = false)")
                for t in sorted(set(tgt) | set(shares)):
                    diff = tgt.get(t, 0) - shares.get(t, 0)
                    if diff < 0:
                        why = "rebalance: resize" if t in tgt and tgt[t] > 0 else "rebalance: dropped out"
                        orders.append(Order(d, t, SELL, -diff, why))
                for t in chosen:
                    diff = tgt[t] - shares.get(t, 0)
                    if diff > 0:
                        orders.append(Order(d, t, BUY, diff, "rebalance: enter" if t not in shares else "rebalance: resize"))
                orders = risk.review(d, orders, shares, {**prices, **{t: last_close[t] for t in shares}},
                                     cash, equity)
            for o in orders:
                decided.append({"decided": d, "ticker": o.ticker, "side": o.side, "qty": o.qty, "reason": o.reason})
            pending = orders

        eq_s.append(equity)
        cash_s.append(cash)
        sh_rows.append(dict(shares))
        val_rows.append(vals)

    idx = sessions
    def df(rows: list[dict[str, Any]], cols: list[str]) -> pd.DataFrame:
        out = pd.DataFrame(rows, columns=cols)
        for c in ("date", "decided"):          # same column types whether a table is empty or not
            if c in out:
                out[c] = pd.to_datetime(out[c]).astype("datetime64[ns]")
        return out
    return PortfolioResult(
        start=start, end=end, initial_capital=capital,
        equity=pd.Series(eq_s, index=idx, name="equity"), cash=pd.Series(cash_s, index=idx, name="cash"),
        shares=pd.DataFrame(sh_rows, index=idx, columns=tickers).fillna(0).astype(int),
        values=pd.DataFrame(val_rows, index=idx, columns=tickers).fillna(0.0),
        orders=df(decided, ["decided", "ticker", "side", "qty", "reason"]),
        fills=df(fills, ["date", "ticker", "side", "qty", "ref_price", "fill", "commission", "reason"]),
        notes=df(notes, ["date", "ticker", "kind", "message"]),
        rejections=df(risk.rejections, ["date", "ticker", "side", "qty", "kept_qty", "rule", "values", "message"]),
        events=df(risk.events, ["date", "event", "values", "message"]),
        rebalances=rebalances, targets=targets,
        cash_flows=df(flows, ["date", "ticker", "kind", "amount"]), final_liquidation_cost=final_cost)
