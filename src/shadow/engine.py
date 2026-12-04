"""Shadow positions: what the frozen combined system WOULD hold in the paper-trading era.

Nothing here places, queues or records an order, and nothing is written to the paper account.
Every system failed validation, so the paper account stays in research_only mode; this module
only answers "if it were allowed to trade, what would it be holding?", using the same frozen
machinery that produced the validation results:

* signals: the frozen strategies and signal engine on GOOG;
* decisions: the frozen decision policy (``entry_condition`` / ``exit_condition``);
* execution: the frozen single-ticker backtester (risk engine with the drawdown breaker ON, as
  in paper trading; shared cost model; decided at the close, filled at the next open);
* comparison: buy-and-hold GOOG over the same sessions.

Time window: only sessions AFTER the locked test end (2026-12-01), the paper-trading era. The
first decision is taken at the close of the first such session, exactly as the paper runner
does; nothing is decided or measured on an earlier row. Earlier rows are read only as indicator
warm-up, through the paper runner's audited loader (the one approved exception to the
locked-data guard); each read is written to the audit log.

The result is recomputed from the price data every time (it keeps no state), so the same data
always gives the same shadow book.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

import pandas as pd

from src.backtest.backtester import run_backtest
from src.backtest.baselines import buy_and_hold
from src.engine.decision_policy import DecisionPolicy
from src.engine.signal_engine import run_signal_engine, to_wide
from src.strategies.registry import build_all

Loader = Callable[[dict[str, Any], str], tuple[pd.DataFrame, pd.Series]]
LABEL = "SHADOW: hypothetical, not traded"


@dataclass
class ShadowBook:
    """The shadow book on the latest data."""

    ticker: str
    system: str
    locked_end: pd.Timestamp
    data_through: pd.Timestamp | None
    sessions: list[pd.Timestamp] = field(default_factory=list)
    capital: float = 0.0
    equity: pd.Series | None = None              # shadow equity at each paper-era close
    buy_hold: pd.Series | None = None            # buy-and-hold GOOG over the same sessions
    shares: int = 0                              # held at the latest close
    position: dict[str, Any] | None = None       # open position (entry date, price, value ...)
    trades: pd.DataFrame | None = None           # closed hypothetical trades
    fills: pd.DataFrame | None = None            # hypothetical fills at the open
    decisions: pd.DataFrame | None = None        # risk-engine reviews of each proposal
    next_action: dict[str, Any] | None = None    # what it would do at the next open, from the latest close
    votes: dict[str, int] = field(default_factory=dict)
    conditions: pd.DataFrame | None = None       # daily entry / exit conditions in the paper era

    @property
    def started(self) -> bool:
        return bool(self.sessions)

    def summary(self) -> dict[str, Any]:
        if not self.started:
            return {"started": False, "data_through": None if self.data_through is None else str(self.data_through.date())}
        eq, bh = float(self.equity.iloc[-1]), float(self.buy_hold.iloc[-1])
        return {"started": True, "sessions": len(self.sessions), "first": str(self.sessions[0].date()),
                "data_through": str(self.data_through.date()), "shares": self.shares,
                "equity": eq, "return": eq / self.capital - 1, "buy_hold_return": bh / self.capital - 1,
                "next_action": (self.next_action or {}).get("action")}


def paper_era_only(flags: pd.Series, locked_end: pd.Timestamp) -> pd.Series:
    """No decision on or before the locked test end: the first decision is at the close of the first
    paper-era session, exactly as the paper runner processes sessions."""
    return flags.where(flags.index > locked_end, False).astype(bool)


def _paper_loader(cfg: dict[str, Any], ticker: str) -> tuple[pd.DataFrame, pd.Series]:
    from src.paper.paper_runner import default_loader       # the audited warm-up exception
    return default_loader(cfg, ticker)


def shadow_book(cfg: dict[str, Any], loader: Loader | None = None) -> ShadowBook:
    """Compute the shadow book from the latest validated data (see the module docstring)."""
    ticker, system = cfg["paper"]["ticker"], cfg["paper"]["system"]
    if system != "combined":
        raise ValueError("the shadow book follows the combined system (paper.system must be 'combined')")
    locked_end = pd.Timestamp(cfg["splits"]["boundaries"]["locked_test_end"])
    bars, irx = (loader or _paper_loader)(cfg, ticker)
    book = ShadowBook(ticker, system, locked_end, bars.index[-1] if len(bars) else None,
                      capital=float(cfg["backtest"]["initial_capital"]))
    sessions = [d for d in bars.index if d > locked_end]
    if not sessions:
        return book                                  # nothing after 2026-12-01 yet
    book.sessions = sessions

    signals = run_signal_engine(bars, build_all(cfg))
    policy = DecisionPolicy(cfg)
    cond = policy.evaluate(signals)
    wide = to_wide(signals, "signal")
    voters = list(policy.rules.voters)
    entry = paper_era_only(cond["entry_condition"], locked_end)
    exit_ = paper_era_only(cond["exit_condition"], locked_end)
    start, end = sessions[0], sessions[-1]
    res = run_backtest(f"shadow_{system}", bars, entry, exit_, start, end, cfg, ticker=ticker, rf=irx,
                       use_risk=True, breaker=True, expected_signals=voters, signals_wide=wide)
    bh = buy_and_hold(bars, start, end, cfg, ticker, irx)
    book.conditions = cond.loc[start:, ["entry_condition", "exit_condition"]].astype(bool)
    book.equity = res.equity.loc[start:]
    book.buy_hold = bh.equity.loc[start:]
    book.fills = res.fills
    book.decisions = res.decisions
    book.shares = int(res.shares.iloc[-1])
    trades = res.trades
    open_ = trades[trades["exit_reason"] == "end_of_window"]
    book.trades = trades[trades["exit_reason"] != "end_of_window"].reset_index(drop=True)
    if book.shares > 0 and len(open_):
        o = open_.iloc[-1]
        close = float(bars["close"].loc[end])
        book.position = {"ticker": ticker, "shares": book.shares, "entry_date": o["entry_date"],
                         "entry_price": float(o["entry_price"]), "last_close": close,
                         "market_value": book.shares * close, "value_after_selling_costs": float(res.equity.iloc[-1])
                         - float(res.cash.iloc[-1]), "unrealised_pnl": float(o["pnl"]),
                         "sessions_held": int(o["sessions_held"])}
    row = cond.loc[end]
    action, reason = policy.decide(row, book.shares > 0)
    book.next_action = {"decided_at_close_of": end, "action": action, "reason": reason,
                        "entry_condition": bool(row["entry_condition"]), "exit_condition": bool(row["exit_condition"])}
    book.votes = {v: int(wide.loc[end, v]) for v in voters if v in wide.columns and pd.notna(wide.loc[end, v])}
    return book
