"""Independent, rules-based risk engine.

The risk engine is separate from the strategies and the decision policy. It
receives a proposed trade plus the portfolio state and returns APPROVE or
REJECT with the rule that triggered. It also watches the portfolio at every
close and issues forced exits (stop-loss, drawdown breaker). Every rejection
and every state change is logged (in memory and, if given, to the SQLite audit log).

Rules (all limits from ``config.risk``; client decisions in brackets):

ENTRY / INCREASE rules (BUY):
  kill_switch          ``risk.kill_switch`` or ``paper.kill_switch`` or runtime activation [#12].
                       Blocks every entry and every POLICY order. FORCED risk exits
                       (stop-loss, drawdown-breaker exit) still go through, so the kill
                       switch can never trap a losing position (client decision, Phase 3 review).
  invalid_proposal     malformed order (side, quantity, price, ticker, date)
  drawdown_breaker     breaker tripped: no new entries until manual reset [#6]
  daily_loss_halt      equity fell >= max_daily_loss_pct from the previous close to
                       the close of t: no entry orders decided at close t, i.e. no new
                       position opens in session t+1 [#5]
  stop_loss_reentry    after a stop-out, entries stay blocked until a session passes
                       with no entry proposal (entry conditions false) [#7]
  stale_data           latest bar more than ``stale_data_max_sessions`` sessions old
  missing_data         NaN / non-positive price / zero volume on the latest bar, any
                       missing NYSE session in the last ``missing_data_lookback_sessions``,
                       insufficient history, or a voting strategy without a signal [#8]
  low_volume           volume(t) < ``low_volume_ratio`` x mean volume of the prior
                       ``low_volume_lookback`` sessions (t excluded) [#9]
  max_position_size    post-trade position value > ``max_position_pct`` x equity [#11]
  max_total_exposure   post-trade total exposure > ``max_total_exposure_pct`` x equity [#11]
  insufficient_cash    order cost incl. fees > cash (no leverage)

EXIT rules (SELL that reduces a long): exits are always allowed, except that the kill
switch blocks POLICY exits [#4, revised after Phase 3 review]; malformed exits are rejected, and a SELL
larger than the position is rejected as ``short_selling_disabled`` while
``backtest.allow_short`` is false.

FORCED EXITS (issued by :meth:`RiskEngine.mark_to_market` at the close of t,
executed at the open of t+1):
  stop_loss            close(t) <= entry fill price x (1 - stop_loss_pct) [#7]
  drawdown_breaker     equity(t) <= peak equity x (1 - max_drawdown_pct): trips, forces
                       every position closed and stays tripped [#6]. Can be disabled
                       per run with ``drawdown_breaker_enabled=False`` (used for the
                       side-by-side comparison requested for Phase 4).

Every market-data access is cut at the decision date (``market.loc[:as_of]``),
so the engine cannot see later bars even if they are passed in.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any, Mapping

import numpy as np
import pandas as pd

from src.data.calendar import trading_sessions
from src.backtest.costs import CostModel
from src.engine.sizer import cost_rate
from src.logging_utils.audit_log import AuditLog

BUY, SELL = "BUY", "SELL"
ENTRY_RULES = ("kill_switch", "invalid_proposal", "drawdown_breaker", "daily_loss_halt",
               "stop_loss_reentry", "stale_data", "missing_data", "low_volume",
               "max_position_size", "max_total_exposure", "insufficient_cash")
EXIT_RULES = ("kill_switch", "invalid_proposal", "short_selling_disabled")
FORCED_EXIT_SOURCES = ("risk:stop_loss", "risk:drawdown_breaker")   # pass the kill switch
PRICE_COLS = ("open", "high", "low", "close")
_EPS = 1e-9


class RiskEngineError(RuntimeError):
    """Misuse of the risk engine (e.g. reviewing before marking to market)."""


@dataclass(frozen=True)
class TradeProposal:
    """A proposed order, decided at the close of ``date``, to fill at the next open."""

    date: pd.Timestamp
    ticker: str
    side: str
    quantity: int
    reference_price: float
    source: str
    reason: str = ""


@dataclass(frozen=True)
class RiskDecision:
    """Outcome of a risk review."""

    approved: bool
    proposal: TradeProposal
    rule: str | None
    triggered: tuple[str, ...]
    values: dict[str, Any]
    message: str


@dataclass
class Position:
    """An open long position. ``entry_price`` is the actual fill price incl. slippage."""

    shares: int
    entry_price: float
    entry_date: pd.Timestamp


@dataclass
class PortfolioState:
    """Cash plus open positions."""

    cash: float
    positions: dict[str, Position] = field(default_factory=dict)

    def shares(self, ticker: str) -> int:
        """Shares held (0 if none)."""
        p = self.positions.get(ticker)
        return p.shares if p else 0

    def equity(self, prices: Mapping[str, float]) -> float:
        """Cash + market value at the given prices."""
        return self.cash + sum(p.shares * prices[t] for t, p in self.positions.items())


def _last_close(bars: pd.DataFrame, as_of: pd.Timestamp) -> tuple[pd.Timestamp, float]:
    """(date, close) of the last bar dated <= ``as_of`` (never a later bar)."""
    i = int(bars.index.searchsorted(as_of, "right")) - 1
    if i < 0:
        raise RiskEngineError(f"no bar on or before {pd.Timestamp(as_of).date()}")
    return bars.index[i], float(bars["close"].iat[i])


@lru_cache(maxsize=4)
def _session_index(calendar: str) -> pd.DatetimeIndex:
    return trading_sessions(pd.Timestamp("1990-01-01"), pd.Timestamp("2035-12-31"), calendar)


class RiskEngine:
    """Stateful, rules-based risk engine (one instance per backtest / paper account)."""

    def __init__(self, cfg: dict[str, Any], audit: AuditLog | None = None,
                 drawdown_breaker_enabled: bool = True) -> None:
        r = cfg["risk"]
        self.max_position_pct = float(r["max_position_pct"])
        self.max_total_exposure_pct = float(r["max_total_exposure_pct"])
        self.stop_loss_pct = float(r["stop_loss_pct"])
        self.max_daily_loss_pct = float(r["max_daily_loss_pct"])
        self.max_drawdown_pct = float(r["max_drawdown_pct"])
        self.stale_max = int(r["stale_data_max_sessions"])
        self.low_volume_ratio = float(r["low_volume_ratio"])
        self.low_volume_lookback = int(r["low_volume_lookback"])
        self.missing_lookback = int(r["missing_data_lookback_sessions"])
        self.allow_short = bool(cfg["backtest"]["allow_short"])
        self.cost_rate = cost_rate(cfg)
        self.costs = CostModel.from_config(cfg)
        self.sessions = _session_index(cfg["data"]["calendar"])
        self.breaker_enabled = bool(drawdown_breaker_enabled)
        self._config_kill = {"risk.kill_switch": bool(r["kill_switch"]),
                             "paper.kill_switch": bool(cfg.get("paper", {}).get("kill_switch", False))}
        self._runtime_kill: str | None = None
        self.audit = audit

        self.peak_equity: float | None = None
        self.last_equity: float | None = None
        self.last_mark_date: pd.Timestamp | None = None
        self.breaker_tripped = False
        self.breaker_trip_date: pd.Timestamp | None = None
        self.entry_halt_date: pd.Timestamp | None = None
        self.awaiting_rearm: dict[str, pd.Timestamp] = {}
        self.entry_proposal_dates: dict[str, set[pd.Timestamp]] = {}
        self.rejections: list[RiskDecision] = []
        self.events: list[dict[str, Any]] = []
        self._event(None, None, "engine_started", {
            "limits": {k: r[k] for k in sorted(r)}, "drawdown_breaker_enabled": self.breaker_enabled,
            "allow_short": self.allow_short, "cost_rate": self.cost_rate},
            "risk engine initialised")

    # ------------------------------------------------------------------ state
    @property
    def kill_switch_active(self) -> bool:
        """True if any kill switch (either config flag or runtime) is on."""
        return any(self._config_kill.values()) or self._runtime_kill is not None

    def activate_kill_switch(self, reason: str, date: Any = None) -> None:
        """Runtime kill switch (dashboard button). Blocks entries and policy orders;
        forced risk exits (stop-loss, drawdown breaker) still execute."""
        self._runtime_kill = reason
        self._event(date, None, "kill_switch_activated", {"reason": reason}, reason)

    def deactivate_kill_switch(self, reason: str, date: Any = None) -> None:
        """Manual release of the runtime kill switch (config flags stay in force)."""
        self._runtime_kill = None
        self._event(date, None, "kill_switch_released", {"reason": reason,
                    "config_flags": self._config_kill}, reason)

    def reset_drawdown_breaker(self, reason: str, date: Any = None) -> None:
        """MANUAL reset of the drawdown breaker. Never called inside a backtest."""
        self._event(date, None, "drawdown_breaker_reset",
                    {"reason": reason, "tripped_on": self.breaker_trip_date}, reason)
        self.breaker_tripped = False
        self.breaker_trip_date = None
        self.peak_equity = self.last_equity

    # ------------------------------------------------------- close-of-day mark
    def mark_to_market(self, date: Any, portfolio: PortfolioState,
                       market: Mapping[str, pd.DataFrame]) -> list[TradeProposal]:
        """Update equity-based state at the close of ``date``; return forced exits.

        Must be called once per session BEFORE any :meth:`review` for that session.
        """
        date = pd.Timestamp(date)
        if self.last_mark_date is not None and date <= self.last_mark_date:
            raise RiskEngineError(f"mark_to_market dates must increase ({date.date()} after "
                                  f"{self.last_mark_date.date()})")
        prices: dict[str, float] = {}
        for t in portfolio.positions:
            last_date, prices[t] = _last_close(market[t], date)
            if last_date != date:
                self._event(date, t, "mark_with_stale_price",
                            {"last_bar": last_date, "close": prices[t]},
                            f"no bar for {t} on {date.date()}; marked at last close")
        equity = portfolio.equity(prices)

        if self.last_equity is not None and self.last_equity > 0:
            day_ret = equity / self.last_equity - 1.0
            if day_ret <= -self.max_daily_loss_pct + _EPS:
                self.entry_halt_date = date
                self._event(date, None, "daily_loss_halt",
                            {"equity_prev": self.last_equity, "equity": equity, "daily_return": day_ret,
                             "limit": -self.max_daily_loss_pct},
                            f"daily loss {day_ret:.2%} breached {-self.max_daily_loss_pct:.0%}: "
                            "no new entries decided today (no new position opens next session)")
        self.peak_equity = equity if self.peak_equity is None else max(self.peak_equity, equity)
        drawdown = equity / self.peak_equity - 1.0
        if self.breaker_enabled and not self.breaker_tripped and drawdown <= -self.max_drawdown_pct + _EPS:
            self.breaker_tripped, self.breaker_trip_date = True, date
            self._event(date, None, "drawdown_breaker_tripped",
                        {"equity": equity, "peak": self.peak_equity, "drawdown": drawdown,
                         "limit": -self.max_drawdown_pct},
                        f"drawdown {drawdown:.2%} breached {-self.max_drawdown_pct:.0%}: closing all "
                        "positions at next open; entries blocked until manual reset")
        self.last_equity, self.last_mark_date = equity, date

        forced: list[TradeProposal] = []
        for t, pos in portfolio.positions.items():
            if pos.shares <= 0:
                continue
            px = prices[t]
            if self.breaker_enabled and self.breaker_tripped:
                forced.append(TradeProposal(date, t, SELL, pos.shares, px, "risk:drawdown_breaker",
                                            f"drawdown breaker tripped {self.breaker_trip_date.date()}"))
                continue
            stop = pos.entry_price * (1.0 - self.stop_loss_pct)
            if px <= stop + _EPS:
                self.awaiting_rearm[t] = date
                self._event(date, t, "stop_loss_triggered",
                            {"close": px, "entry_price": pos.entry_price, "stop_price": stop,
                             "loss_vs_entry": px / pos.entry_price - 1.0},
                            f"close {px:.2f} <= stop {stop:.2f} (entry {pos.entry_price:.2f}); "
                            "exit at next open")
                forced.append(TradeProposal(date, t, SELL, pos.shares, px, "risk:stop_loss",
                                            f"stop-loss: close {px:.2f} <= {stop:.2f}"))
        return forced

    # ------------------------------------------------------------ data rules
    def check_data(self, ticker: str, bars: pd.DataFrame, as_of: Any,
                   expected_signals: list[str] | None = None,
                   signals_today: Mapping[str, Any] | None = None) -> list[tuple[str, dict, str]]:
        """Stale / missing / low-volume checks for ``ticker`` as of the close of ``as_of``.

        Returns a list of (rule, values, message) for every data rule that fails.
        Only rows dated <= ``as_of`` are used.
        """
        as_of = pd.Timestamp(as_of)
        out: list[tuple[str, dict, str]] = []
        w = bars.loc[:as_of]
        if w.empty:
            return [("missing_data", {"rows": 0}, f"no data for {ticker} up to {as_of.date()}")]
        last = w.index[-1]

        behind = int(self.sessions.searchsorted(as_of, "right") - self.sessions.searchsorted(last, "right"))
        if behind > self.stale_max:
            out.append(("stale_data", {"last_bar": last, "as_of": as_of, "sessions_behind": behind,
                                       "limit": self.stale_max},
                        f"latest bar {last.date()} is {behind} sessions old (limit {self.stale_max})"))

        row = w.iloc[-1]
        bad_cols = [c for c in (*PRICE_COLS, "volume")
                    if c not in w.columns or not np.isfinite(row[c]) or row[c] <= 0]
        if bad_cols:
            out.append(("missing_data", {"bar": last, "bad_fields": bad_cols},
                        f"latest bar {last.date()} has missing/invalid {bad_cols}"))

        end = int(self.sessions.searchsorted(last, "right"))
        expected = self.sessions[max(0, end - self.missing_lookback):end]
        if len(w) < self.missing_lookback:
            out.append(("missing_data", {"rows": len(w), "required": self.missing_lookback},
                        f"only {len(w)} sessions of history (need {self.missing_lookback})"))
        else:
            gaps = expected.difference(w.index)
            if len(gaps):
                out.append(("missing_data", {"missing_sessions": [str(d.date()) for d in gaps],
                                             "lookback": self.missing_lookback},
                            f"{len(gaps)} NYSE session(s) missing in the last {self.missing_lookback}"))

        if expected_signals:
            got = signals_today or {}
            absent = [n for n in expected_signals
                      if got.get(n) is None or (isinstance(got.get(n), float) and math.isnan(got[n]))]
            if absent:
                out.append(("missing_data", {"strategies_without_signal": absent},
                            f"no signal today from {absent}"))

        prior = w["volume"].iloc[-(self.low_volume_lookback + 1):-1] if "volume" in w.columns else []
        if len(prior) == self.low_volume_lookback and np.isfinite(row.get("volume", np.nan)):
            avg = float(prior.mean())
            ratio = float(row["volume"]) / avg if avg > 0 else 0.0
            if ratio < self.low_volume_ratio:
                out.append(("low_volume", {"volume": float(row["volume"]), "avg_prior": avg,
                                           "ratio": ratio, "limit": self.low_volume_ratio},
                            f"volume {row['volume']:,.0f} is {ratio:.0%} of the prior "
                            f"{self.low_volume_lookback}-session mean (limit {self.low_volume_ratio:.0%})"))
        return out

    # --------------------------------------------------------------- review
    def review(self, proposal: TradeProposal, portfolio: PortfolioState,
               market: Mapping[str, pd.DataFrame], expected_signals: list[str] | None = None,
               signals_today: Mapping[str, Any] | None = None) -> RiskDecision:
        """Approve or reject one proposal decided at the close of ``proposal.date``."""
        p = proposal
        date = pd.Timestamp(p.date)
        if self.last_mark_date is None or date != self.last_mark_date:
            raise RiskEngineError("mark_to_market must be called for the proposal date before review")
        failed: list[tuple[str, dict, str]] = []

        forced_exit = p.side == SELL and p.source in FORCED_EXIT_SOURCES
        if self.kill_switch_active and not forced_exit:
            failed.append(("kill_switch", {"config": self._config_kill, "runtime": self._runtime_kill},
                           "kill switch active: entries and policy orders halted"))

        problems = []
        if p.side not in (BUY, SELL):
            problems.append(f"side {p.side!r}")
        if not isinstance(p.quantity, (int, np.integer)) or p.quantity <= 0:
            problems.append(f"quantity {p.quantity!r}")
        if not (isinstance(p.reference_price, (int, float)) and math.isfinite(p.reference_price)
                and p.reference_price > 0):
            problems.append(f"reference_price {p.reference_price!r}")
        if p.ticker not in market:
            problems.append(f"unknown ticker {p.ticker!r}")
        if problems:
            failed.append(("invalid_proposal", {"problems": problems}, f"malformed proposal: {problems}"))

        held = portfolio.shares(p.ticker)
        if p.side == SELL and not problems:
            if p.quantity > held and not self.allow_short:
                failed.append(("short_selling_disabled", {"quantity": p.quantity, "held": held},
                               f"sell {p.quantity} > held {held}; shorting disabled"))
        elif p.side == BUY and not problems:
            failed += self._entry_checks(p, date, held, portfolio, market,
                                         expected_signals, signals_today)

        rules = tuple(f[0] for f in failed)
        values = {f[0]: f[1] for f in failed}
        if not failed:
            return RiskDecision(True, p, None, (), {}, "approved")
        decision = RiskDecision(False, p, rules[0], rules, values, "; ".join(f[2] for f in failed))
        self.rejections.append(decision)
        if self.audit is not None:
            self.audit.log_rejection(decision_date=date, ticker=p.ticker, side=p.side,
                                     quantity=p.quantity if isinstance(p.quantity, (int, float)) else None,
                                     reference_price=p.reference_price
                                     if isinstance(p.reference_price, (int, float)) else None,
                                     source=p.source, rule=rules[0], all_rules=list(rules),
                                     values=values, message=decision.message)
        return decision

    def _entry_checks(self, p: TradeProposal, date: pd.Timestamp, held: int,
                      portfolio: PortfolioState, market: Mapping[str, pd.DataFrame],
                      expected_signals: list[str] | None,
                      signals_today: Mapping[str, Any] | None) -> list[tuple[str, dict, str]]:
        failed: list[tuple[str, dict, str]] = []
        if self.breaker_enabled and self.breaker_tripped:
            failed.append(("drawdown_breaker", {"tripped_on": self.breaker_trip_date},
                           f"drawdown breaker tripped on {self.breaker_trip_date.date()}; manual reset required"))
        if self.entry_halt_date is not None and self.entry_halt_date == date:
            failed.append(("daily_loss_halt", {"halt_date": date},
                           "daily-loss halt: no new entries decided today"))

        if p.ticker in self.awaiting_rearm:
            stop_date = self.awaiting_rearm[p.ticker]
            lo = self.sessions.searchsorted(stop_date, "right")
            hi = self.sessions.searchsorted(date, "left")
            between = self.sessions[lo:hi]
            proposed = self.entry_proposal_dates.get(p.ticker, set())
            quiet = [d for d in between if d not in proposed]
            if quiet:
                del self.awaiting_rearm[p.ticker]
                self._event(date, p.ticker, "stop_loss_rearmed",
                            {"stop_date": stop_date, "first_quiet_session": quiet[0]},
                            f"re-armed: no entry proposal on {quiet[0].date()} after the stop-out")
            else:
                failed.append(("stop_loss_reentry", {"stop_date": stop_date},
                               f"stopped out {stop_date.date()}; entry conditions have not yet been "
                               "false for a full session"))
        self.entry_proposal_dates.setdefault(p.ticker, set()).add(date)

        failed += self.check_data(p.ticker, market[p.ticker], date, expected_signals, signals_today)

        prices = {t: _last_close(market[t], date)[1] for t in portfolio.positions}
        prices[p.ticker] = float(p.reference_price)
        equity = portfolio.equity(prices)
        post_value = (held + p.quantity) * p.reference_price
        pos_pct = post_value / equity if equity > 0 else math.inf
        if pos_pct > self.max_position_pct + _EPS:
            failed.append(("max_position_size", {"post_trade_pct": pos_pct, "limit": self.max_position_pct},
                           f"position would be {pos_pct:.1%} of equity (limit {self.max_position_pct:.0%})"))
        others = sum(pos.shares * prices[t] for t, pos in portfolio.positions.items() if t != p.ticker)
        exp_pct = (others + post_value) / equity if equity > 0 else math.inf
        if exp_pct > self.max_total_exposure_pct + _EPS:
            failed.append(("max_total_exposure", {"post_trade_pct": exp_pct,
                                                  "limit": self.max_total_exposure_pct},
                           f"total exposure would be {exp_pct:.1%} (limit {self.max_total_exposure_pct:.0%})"))
        cost = p.quantity * self.costs.buy_cash_per_share(p.reference_price)
        if cost > portfolio.cash + _EPS:
            failed.append(("insufficient_cash", {"order_cost": cost, "cash": portfolio.cash},
                           f"order cost {cost:,.2f} incl. fees exceeds cash {portfolio.cash:,.2f}"))
        return failed

    # ---------------------------------------------------------------- logging
    def _event(self, date: Any, ticker: str | None, event: str, values: dict[str, Any],
               message: str) -> None:
        rec = {"date": None if date is None else pd.Timestamp(date), "ticker": ticker,
               "event": event, "values": values, "message": message}
        self.events.append(rec)
        if self.audit is not None:
            self.audit.log_event(event_date=date, ticker=ticker, event=event, values=values,
                                 message=message)
