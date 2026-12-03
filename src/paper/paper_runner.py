"""Paper runner: latest data -> signals -> decision policy -> gates -> risk engine -> simulated orders.

Processes each NEW session once, in date order, after its close (signals at the close of
t, fills at the open of t+1 - the same timing as the backtester). It refuses any session on
or before the locked test end (2026-12-01): sessions after it "belong to no split
(paper-trading era)" (settings.yaml). Earlier rows are read only as indicator warm-up; no
performance figure is ever computed over them, and past sessions are never replayed.

Gates, in order, before anything reaches the risk engine:
  1. the decision policy (or the single strategy configured) must propose ENTER or EXIT;
  2. autonomy mode: ``research_only`` (DEFAULT) places nothing - signals and AI summary only;
  3. validation: a system that FAILED validation places nothing unless the client listed it in
     ``paper.enable_failed_systems`` (fail-closed; see ``validation_status``);
  4. kill switch (config OR dashboard button): no policy orders.
Then the independent risk engine reviews it; if approved it becomes ``awaiting_approval``
(``human_approval``) or ``queued`` (``auto_paper``). Forced risk exits (stop-loss, drawdown
breaker) skip gates 2-4 and approval, as in the backtester, so a position can always be closed.

The AI summary (optional) is produced AFTER the decision and is only stored and logged; the
trading path never reads it.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

import numpy as np
import pandas as pd

from src.engine.decision_policy import ENTER, EXIT, HOLD, DecisionPolicy
from src.engine.signal_engine import run_signal_engine, to_wide
from src.engine.sizer import target_shares
from src.indicators import indicators as ind
from src.logging_utils.audit_log import AuditLog
from src.paper.paper_broker import PaperBroker
from src.paper.store import PaperStore
from src.paper.validation_status import load_status, order_permission, system_status
from src.risk.risk_engine import BUY, SELL, PortfolioState, Position, RiskEngine, TradeProposal
from src.strategies.registry import build_all

COMBINED = "combined"
_STATE_ATTRS = ("peak_equity", "last_equity", "last_mark_date", "breaker_tripped", "breaker_trip_date",
                "entry_halt_date", "awaiting_rearm", "entry_proposal_dates")

Loader = Callable[[dict[str, Any], str], tuple[pd.DataFrame, pd.Series]]


class PaperRunnerError(RuntimeError):
    """Refused run (e.g. a session inside the locked test window)."""


def default_loader(cfg: dict[str, Any], ticker: str) -> tuple[pd.DataFrame, pd.Series]:
    """Validated processed bars for ``ticker`` and ^IRX (refuses unvalidated data).

    Paper trading starts after the locked window, so its indicators need history through
    it: this is the ONE named exception to the locked-data guard (client decision,
    2026-12-03). Each call is written to the audit log; the runner refuses to process any
    session inside the locked window, so no performance is ever computed on those rows."""
    from src.data.pipeline import load_processed
    return (load_processed(cfg, ticker, include_locked=True),
            load_processed(cfg, "^IRX", include_locked=True)["close"])


def export_risk_state(r: RiskEngine) -> dict[str, Any]:
    """JSON-safe snapshot of the risk engine's persistent state."""
    ts = lambda v: None if v is None else str(pd.Timestamp(v).date())  # noqa: E731
    return {"peak_equity": r.peak_equity, "last_equity": r.last_equity, "last_mark_date": ts(r.last_mark_date),
            "breaker_tripped": r.breaker_tripped, "breaker_trip_date": ts(r.breaker_trip_date),
            "entry_halt_date": ts(r.entry_halt_date),
            "awaiting_rearm": {k: ts(v) for k, v in r.awaiting_rearm.items()},
            "entry_proposal_dates": {k: sorted(ts(d) for d in v) for k, v in r.entry_proposal_dates.items()},
            "runtime_kill": r._runtime_kill}


def restore_risk_state(r: RiskEngine, s: dict[str, Any] | None) -> None:
    """Load a snapshot made by :func:`export_risk_state`."""
    if not s:
        return
    t = lambda v: None if v is None else pd.Timestamp(v)  # noqa: E731
    r.peak_equity, r.last_equity = s["peak_equity"], s["last_equity"]
    r.last_mark_date, r.breaker_tripped = t(s["last_mark_date"]), bool(s["breaker_tripped"])
    r.breaker_trip_date, r.entry_halt_date = t(s["breaker_trip_date"]), t(s["entry_halt_date"])
    r.awaiting_rearm = {k: t(v) for k, v in s["awaiting_rearm"].items()}
    r.entry_proposal_dates = {k: {t(d) for d in v} for k, v in s["entry_proposal_dates"].items()}


def indicator_table(bars: pd.DataFrame) -> pd.DataFrame:
    """A few standard indicator values for the AI context (computed from bars up to t only)."""
    c = bars["close"]
    return pd.DataFrame({"close": c, "sma_50": ind.sma(c, 50), "sma_200": ind.sma(c, 200), "rsi_14": ind.rsi(c, 14),
                         "atr_14": ind.atr(bars["high"], bars["low"], c, 14),
                         "volume_ratio_20": ind.volume_ratio(bars["volume"], 20)}, index=bars.index)


@dataclass
class SessionResult:
    """What the runner did for one session."""

    session_date: pd.Timestamp
    action: str
    outcome: str
    reason: str
    orders: list[int] = field(default_factory=list)
    fills: list[dict[str, Any]] = field(default_factory=list)
    forced_exits: list[int] = field(default_factory=list)
    ai_status: str | None = None
    equity: float = float("nan")


class PaperRunner:
    """One paper account for ``paper.ticker`` trading ``paper.system``.

    Args:
        cfg: Config merged with config/operations.yaml (``src.operations.load_operations``).
        store: Paper-account state.
        audit: Append-only audit log.
        analyst: Optional ``src.ai.analyst.Analyst``; its output is stored, never used to trade.
        loader: ``(cfg, ticker) -> (bars, irx_close)``; defaults to validated processed data.
        status: Validation status record (defaults to the saved file; missing = all FAILED).
    """

    def __init__(self, cfg: dict[str, Any], store: PaperStore, audit: AuditLog, analyst: Any = None,
                 loader: Loader | None = None, status: dict[str, Any] | None = None) -> None:
        from src.config import PROJECT_ROOT
        p = cfg["paper"]
        self.cfg, self.store, self.audit, self.analyst = cfg, store, audit, analyst
        self.ticker, self.system, self.mode = p["ticker"], p["system"], p["autonomy_mode"]
        self.loader = loader or default_loader
        self.status = status if status is not None else load_status(PROJECT_ROOT / p["validation_status"])
        self.enable_failed = list(p.get("enable_failed_systems", []))
        self.locked_end = pd.Timestamp(cfg["splits"]["boundaries"]["locked_test_end"])
        self.strategies = build_all(cfg)
        names = [s.name for s in self.strategies]
        if self.system != COMBINED and self.system not in names:
            raise PaperRunnerError(f"paper.system {self.system!r} is neither 'combined' nor a registered strategy")
        self.policy = DecisionPolicy(cfg)
        self.broker = PaperBroker(cfg, store)

    # ---------------------------------------------------------------- helpers
    def policy_state(self) -> dict[str, Any]:
        """Whether this configuration may place simulated orders at all, and why not."""
        if self.mode == "research_only":
            return {"ticker": self.ticker, "system": self.system, "orders_allowed": False,
                    "why_not": "autonomy_mode is research_only (signals and AI summaries only)"}
        ok, why = order_permission(self.system, self.status, self.enable_failed)
        return {"ticker": self.ticker, "system": self.system, "orders_allowed": ok, "why_not": None if ok else why}

    def kill_on(self) -> tuple[bool, str]:
        """(on, why): config kill switch (settings.yaml OR operations.yaml) or the dashboard button."""
        if self.cfg["paper"]["kill_switch"] or self.cfg["risk"]["kill_switch"]:
            return True, "config kill switch"
        k = self.store.kill_switch()
        return (True, f"dashboard/CLI kill switch: {k['reason']}") if k["on"] else (False, "")

    def pending_sessions(self, bars: pd.DataFrame) -> list[pd.Timestamp]:
        """New sessions to process: after the locked test end and after the last processed one."""
        last = self.store.account()["last_session"]
        floor = max(self.locked_end, pd.Timestamp(last)) if last else self.locked_end
        return [d for d in bars.index if d > floor]

    def _portfolio(self) -> PortfolioState:
        acc = self.store.account()
        return PortfolioState(cash=float(acc["cash"]), positions={
            t: Position(int(p["shares"]), float(p["entry_price"]), pd.Timestamp(p["entry_date"]))
            for t, p in self.store.positions().items()})

    # -------------------------------------------------------------------- run
    def run(self, until: Any = None) -> list[SessionResult]:
        """Process every pending session (oldest first). Returns one result per session."""
        bars, irx = self.loader(self.cfg, self.ticker)
        if until is not None:
            bars = bars.loc[:pd.Timestamp(until)]
        self.audit.log_control(event="paper_run", actor="runner",
                               values={"mode": self.mode, "system": self.system, "ticker": self.ticker,
                                       "policy": self.policy_state(), "kill_switch": self.kill_on()[0],
                                       "last_bar": str(bars.index[-1].date()) if len(bars) else None},
                               message=f"paper run in {self.mode} mode")
        out = []
        for d in self.pending_sessions(bars):
            # attribution on every row this session writes (audit fix H2)
            with self.audit.context(system=self.system, breaker=True, period="paper", window=str(d.date())):
                out.append(self.step(d, bars.loc[:d], irx))
        return out

    def step(self, t: pd.Timestamp, bars: pd.DataFrame, irx: pd.Series) -> SessionResult:
        """Process one session ``t`` (``bars`` must end at ``t``)."""
        t = pd.Timestamp(t)
        if t <= self.locked_end:
            raise PaperRunnerError(f"{t.date()} is inside the locked test window (ends {self.locked_end.date()}); "
                                   "paper trading starts after it")
        if bars.index[-1] != t:
            raise PaperRunnerError("bars must end at the session being processed")
        last = self.store.account()["last_session"]
        if last is not None and t <= pd.Timestamp(last):
            raise PaperRunnerError(f"{t.date()} already processed (last {last}); sessions are never replayed")
        prev = bars.index[-2] if len(bars) > 1 else None
        kill, kill_why = self.kill_on()
        policy = self.policy_state()
        portfolio = self._portfolio()
        market = {self.ticker: bars}

        # 1. overnight interest on cash (previous session's ^IRX), from the second paper session on
        if last is not None and portfolio.cash > 0:
            r = irx.loc[:prev].ffill()
            rate = float(r.iloc[-1]) if len(r) and np.isfinite(r.iloc[-1]) else \
                float(self.cfg["backtest"]["risk_free_fallback_rate"]) * 100.0
            portfolio.cash += portfolio.cash * (rate / 100.0) / 252.0

        # 2. fills at the open of t
        fills = self.broker.fill_at_open(t, prev, {self.ticker: float(bars["open"].iloc[-1])}, portfolio, kill, policy)

        # 3. close of t: risk engine marks to market; forced exits
        risk = RiskEngine(self.cfg, audit=self.audit, drawdown_breaker_enabled=True)
        restore_risk_state(risk, self.acc_risk_state())
        if kill:
            if (self.acc_risk_state() or {}).get("runtime_kill") == kill_why:
                risk._runtime_kill = kill_why   # already active last session: no repeated event (audit fix L4)
            else:
                risk.activate_kill_switch(kill_why, t)
        forced_ids = []
        for prop in risk.mark_to_market(t, portfolio, market):
            dec = risk.review(prop, portfolio, market)
            if dec.approved:
                forced_ids.append(self.store.add_order(
                    decision_date=t, ticker=prop.ticker, side=prop.side, quantity=int(prop.quantity),
                    reference_price=float(prop.reference_price), source=prop.source, system=self.system,
                    mode=self.mode, status="queued", reason=f"forced risk exit: {prop.reason}"))

        # 4. signals and the decision (data up to the close of t only)
        sig = run_signal_engine(bars, self.strategies)
        today = sig[sig["date"] == t]
        for r_ in today.itertuples():
            self.audit.log_signal(session_date=t, ticker=self.ticker, strategy=r_.strategy, signal=r_.signal,
                                  strength=r_.strength, reason=r_.reason)
        held = portfolio.shares(self.ticker)
        cond = self.policy.evaluate(sig)
        row = cond.loc[t]
        if self.system == COMBINED:
            action, reason = self.policy.decide(row, held > 0)
            voters = list(self.policy.rules.voters)
        else:
            tp = to_wide(sig, "target_position")[self.system].loc[t]
            action = ENTER if held == 0 and tp == 1 else EXIT if held > 0 and tp == 0 else HOLD
            reason = f"{self.system} target position {tp}"
            voters = [self.system]
        if forced_ids and action != HOLD:
            action, reason = HOLD, f"forced risk exit pending; policy proposal skipped ({reason})"

        # 5. gates, then the risk engine
        orders: list[int] = []
        close = float(bars["close"].iloc[-1])
        values = {k: (v.item() if hasattr(v, "item") else v) for k, v in row.items()}
        if action == HOLD:
            outcome = "no_order"
        elif self.mode == "research_only":
            outcome = "not_placed:research_only"
        elif not policy["orders_allowed"]:
            outcome = "not_placed:failed_validation"
        elif kill:
            outcome = "not_placed:kill_switch"
        else:
            side = BUY if action == ENTER else SELL
            qty = target_shares(portfolio.cash, close, self.cfg) if side == BUY else held
            if qty <= 0:
                outcome = "no_order:size_zero"
            else:
                prop = TradeProposal(t, self.ticker, side, int(qty), close, f"policy:{self.system}", reason)
                wide = to_wide(sig, "signal")
                dec = risk.review(prop, portfolio, market, voters if side == BUY else None,
                                  wide.loc[t, voters].to_dict() if side == BUY else None)
                if not dec.approved:
                    outcome = f"risk_rejected:{dec.rule}"
                    values["risk_message"] = dec.message
                else:
                    status = "awaiting_approval" if self.mode == "human_approval" else "queued"
                    orders.append(self.store.add_order(
                        decision_date=t, ticker=self.ticker, side=side, quantity=int(qty), reference_price=close,
                        source=prop.source, system=self.system, mode=self.mode, status=status, reason=reason))
                    outcome = status
        values.update({"mode": self.mode, "validation": system_status(self.status, self.system),
                       "orders_allowed": policy["orders_allowed"], "why_not": policy["why_not"],
                       "kill_switch": kill})
        self.audit.log_decision(session_date=t, ticker=self.ticker, system=self.system, action=action,
                                outcome=outcome, reason=reason, values=values)

        # 6. persist account state BEFORE the optional AI step (the AI cannot influence it)
        held = portfolio.shares(self.ticker)
        equity = portfolio.cash + held * close
        self.store.save_portfolio(portfolio.cash, {k: (p.shares, p.entry_price, p.entry_date)
                                                   for k, p in portfolio.positions.items()})
        self.store.save_session(t, close=close, cash=portfolio.cash, shares=held, equity=equity, action=action,
                                outcome=outcome, detail={"reason": reason, "fills": fills, "orders": orders,
                                                         "forced_exits": forced_ids, "kill_switch": kill},
                                risk_state=export_risk_state(risk))

        # 7. AI research summary (stored and logged only)
        ai_status = None
        if self.analyst is not None:
            from src.ai.context import market_context
            ctx = market_context(
                ticker=self.ticker, session_date=t, signals=sig, policy_row=values,
                indicators=indicator_table(bars), recent_sessions=int(self.cfg["ai"].get("recent_sessions", 10)),
                risk_status={"kill_switch": kill, "drawdown_breaker_tripped": risk.breaker_tripped,
                             "daily_loss_halt_today": risk.entry_halt_date == t,
                             "rejections_this_session": [d.rule for d in risk.rejections]},
                account={"cash": portfolio.cash, "shares": held, "equity": equity, "action": action,
                         "outcome": outcome},
                validation_status={s: system_status(self.status, s) for s in [COMBINED, *[x.name for x in self.strategies]]},
                mode=self.mode)
            res = self.analyst.market_analysis(ctx)
            self.store.save_ai_summary(t, res.status, res.model_served, res.display(),
                                       res.data.model_dump() if res.ok else None, res.call_id)
            ai_status = res.status
        return SessionResult(t, action, outcome, reason, orders, fills, forced_ids, ai_status, equity)

    def acc_risk_state(self) -> dict[str, Any] | None:
        """Saved risk-engine state (None before the first session)."""
        import json
        s = self.store.account()["risk_state"]
        return json.loads(s) if s else None
