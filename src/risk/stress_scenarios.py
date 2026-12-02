"""Synthetic stress scenarios, each isolating one risk rule.

Every scenario builds its own synthetic bars (real NYSE session dates, 60
calm sessions of history first so the 50-session data checks have enough
history), runs the risk engine, and returns a readable log plus the objects
the tests assert on. All limits come from the real config; nothing is tuned.
These are NOT performance tests: the simulator has no costs.
"""

from __future__ import annotations

import copy
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from src.data.calendar import trading_sessions
from src.engine.sizer import target_shares
from src.logging_utils.audit_log import AuditLog
from src.risk.risk_engine import BUY, SELL, PortfolioState, Position, RiskEngine, TradeProposal
from src.risk.simulator import RiskSimulator

CALM = 60
START = pd.Timestamp("2021-01-04")
CAPITAL = 100_000.0


@dataclass
class ScenarioResult:
    """Outcome of one stress scenario."""

    name: str
    rule: str
    description: str
    log: list[str] = field(default_factory=list)
    data: dict[str, Any] = field(default_factory=dict)


def make_bars(closes: list[float] | np.ndarray, opens: list[float] | np.ndarray | None = None,
              volumes: list[float] | np.ndarray | None = None, start: pd.Timestamp = START) -> pd.DataFrame:
    """Bars on consecutive NYSE sessions. Open defaults to the previous close (no gap)."""
    c = np.asarray(closes, dtype=float)
    o = np.r_[c[0], c[:-1]] if opens is None else np.asarray(opens, dtype=float)
    v = np.full(len(c), 1_000_000.0) if volumes is None else np.asarray(volumes, dtype=float)
    idx = trading_sessions(start, start + pd.Timedelta(days=len(c) * 2 + 30))[: len(c)]
    return pd.DataFrame({"open": o, "high": np.maximum(o, c) * 1.002, "low": np.minimum(o, c) * 0.998,
                         "close": c, "volume": v}, index=idx)


def _fmt(d: Any) -> str:
    return str(pd.Timestamp(d).date())


def _decision_lines(sim: RiskSimulator) -> list[str]:
    return [f"{_fmt(x['date'])} {x['side']} {x['ticker']} ({x['source']}): "
            + ("APPROVED" if x["approved"] else f"REJECTED by {', '.join(x['all_rules'])}")
            for x in sim.decisions]


def _by_date(lines: list[str]) -> list[str]:
    """Stable chronological sort of lines that start with an ISO date."""
    return sorted(lines, key=lambda x: x[:10] if x[:4].isdigit() else "0000")


def _event_lines(engine: RiskEngine, skip: tuple[str, ...] = ("engine_started",)) -> list[str]:
    return [f"{_fmt(e['date'])} EVENT {e['event']}: {e['message']}"
            for e in engine.events if e["event"] not in skip]


# ---------------------------------------------------------------------------
def gap_through_stop(cfg: dict[str, Any]) -> ScenarioResult:
    """Price gaps far below the stop overnight: the stop triggers at the close and the exit
    fills at the next open, below the stop level."""
    closes = [100.0] * CALM + [99.0, 97.0, 95.0, 81.0, 79.5, 80.0, 80.5, 81.0, 81.5]
    opens = [100.0] * CALM + [100.0, 99.0, 97.0, 80.0, 79.0, 79.5, 80.0, 80.5, 81.0]
    bars = make_bars(closes, opens)
    d = bars.index
    intent = pd.Series(0, index=d)
    intent.iloc[CALM - 1:] = 1                 # want long from the last calm close
    intent.iloc[CALM + 6] = 0                  # one session with entry conditions false
    audit = AuditLog(":memory:", run_id="gap_through_stop")
    sim = RiskSimulator(cfg, {"X": bars}, {"X": intent}, CAPITAL, audit=audit)
    sim.run()
    entry = sim.fills[0]
    exit_ = next(f for f in sim.fills if f["side"] == SELL)
    r = ScenarioResult("gap_through_stop", "stop_loss",
                       "entry 100; closes 99/97/95 then overnight gap to open 80, close 81; "
                       "next open 79")
    r.log = [f"{_fmt(entry['date'])} entry fill {entry['qty']} @ {entry['price']:.2f} "
             f"-> stop level {entry['price'] * (1 - cfg['risk']['stop_loss_pct']):.2f}"]
    r.log += _event_lines(sim.risk)
    r.log += [f"{_fmt(exit_['date'])} exit fill @ {exit_['price']:.2f} ({exit_['source']}) = "
              f"{exit_['return_vs_entry']:+.2%} vs entry, worse than the -10% stop because daily "
              "bars cannot exit intraday and the price gapped through the stop"]
    r.log += _decision_lines(sim)
    r.log = _by_date(r.log)
    r.data = {"sim": sim, "audit": audit, "entry": entry, "exit": exit_}
    return r


def data_gap(cfg: dict[str, Any]) -> ScenarioResult:
    """Missing sessions, a NaN bar, a missing strategy signal and stale data each block an
    entry; an exit during the same data problems is still allowed."""
    r = ScenarioResult("data_gap", "missing_data / stale_data",
                       "entries reviewed against bars with gaps, a NaN close, a missing voter "
                       "signal and a stale feed; one exit reviewed under the same conditions")
    bars = make_bars([100.0] * (CALM + 20))
    last = bars.index[-1]
    port = PortfolioState(cash=CAPITAL)
    voters = ["a", "b", "c"]

    def review(b: pd.DataFrame, as_of: pd.Timestamp, label: str, side: str = BUY,
               p: PortfolioState = port, signals: dict | None = None) -> Any:
        eng = RiskEngine(cfg, audit=AuditLog(":memory:"))
        eng.mark_to_market(as_of, p, {"X": b})
        qty = p.shares("X") if side == SELL else 900
        dec = eng.review(TradeProposal(as_of, "X", side, qty, 100.0, "policy"), p, {"X": b},
                         voters, signals if signals is not None else {v: 1 for v in voters})
        r.log.append(f"{label}: " + ("APPROVED" if dec.approved else
                                     f"REJECTED by {', '.join(dec.triggered)} - {dec.message}"))
        r.data[label] = dec
        return dec

    review(bars, last, "clean data (control)")
    gappy = bars.drop(index=bars.index[[-30, -20, -10]])
    review(gappy, last, "3 sessions missing in last 50")
    nan_bar = bars.copy()
    nan_bar.iloc[-1, nan_bar.columns.get_loc("close")] = np.nan
    review(nan_bar, last, "NaN close on latest bar")
    review(bars, last, "voter 'c' produced no signal", signals={"a": 1, "b": 1, "c": None})
    stale_as_of = trading_sessions(last, last + pd.Timedelta(days=14))[5]
    review(bars, stale_as_of, "feed stopped: as-of 5 sessions after last bar")
    review(bars.iloc[:30], bars.index[29], "only 30 sessions of history")
    long_port = PortfolioState(cash=10_000.0, positions={"X": Position(900, 100.0, bars.index[0])})
    review(gappy, last, "EXIT while 3 sessions are missing", side=SELL, p=long_port)
    return r


def volume_collapse(cfg: dict[str, Any]) -> ScenarioResult:
    """Volume collapses to 25% of the prior 50-session mean: entry rejected; 35% passes;
    an exit on the collapsed day is still allowed."""
    r = ScenarioResult("volume_collapse", "low_volume",
                       "last-day volume at 25% / 35% of the prior 50-session mean (limit 30%)")
    for pct in (0.25, 0.35):
        vols = np.full(CALM + 1, 1_000_000.0)
        vols[-1] = pct * 1_000_000.0
        bars = make_bars([100.0] * (CALM + 1), volumes=vols)
        d = bars.index[-1]
        for side, port in ((BUY, PortfolioState(cash=CAPITAL)),
                           (SELL, PortfolioState(cash=0.0, positions={"X": Position(900, 100.0, bars.index[0])}))):
            eng = RiskEngine(cfg, audit=AuditLog(":memory:"))
            eng.mark_to_market(d, port, {"X": bars})
            qty = 900
            dec = eng.review(TradeProposal(d, "X", side, qty, 100.0, "policy"), port, {"X": bars})
            label = f"volume {pct:.0%} of mean, {side}"
            r.data[label] = dec
            r.log.append(f"{label}: " + ("APPROVED" if dec.approved
                                         else f"REJECTED by {', '.join(dec.triggered)} - {dec.message}"))
    return r


def daily_loss_breach(cfg: dict[str, Any]) -> ScenarioResult:
    """Portfolio half in A; A falls 8% in one day (portfolio -4%, limit -3%). An entry in B
    decided that close is rejected; the same entry decided at the next close is approved."""
    r = ScenarioResult("daily_loss_breach", "daily_loss_halt",
                       "50% in A, A -8% on day D (portfolio -4%); entry in B proposed at close D "
                       "and again at close D+1")
    a = make_bars([100.0] * (CALM + 1) + [92.0, 92.0])
    b = make_bars([50.0] * (CALM + 3))
    mkt = {"A": a, "B": b}
    port = PortfolioState(cash=50_000.0, positions={"A": Position(500, 100.0, a.index[0])})
    audit = AuditLog(":memory:", run_id="daily_loss_breach")
    eng = RiskEngine(cfg, audit=audit)
    dates = a.index[CALM:]
    for i, d in enumerate(dates):
        eng.mark_to_market(d, port, mkt)
        if i == 0:
            continue
        eq = port.equity({"A": float(a.loc[d, "close"])})
        qty = int(0.4 * eq // 50.0)
        dec = eng.review(TradeProposal(d, "B", BUY, qty, 50.0, "policy"), port, mkt)
        label = f"{_fmt(d)} BUY {qty} B"
        r.data[label] = dec
        r.log.append(f"{label}: " + ("APPROVED" if dec.approved
                                     else f"REJECTED by {', '.join(dec.triggered)} - {dec.message}"))
    r.log = _event_lines(eng) + r.log
    r.data.update({"engine": eng, "audit": audit})
    return r


def _drawdown_prices() -> tuple[list[float], list[int]]:
    """Three slow declines of 2%/day (never a 3% day), each followed by 4 flat sessions."""
    closes, intent = [100.0] * CALM, [0] * (CALM - 1) + [1]
    px = 100.0
    for leg in range(3):
        for _ in range(8):
            px *= 0.98
            closes.append(px)
            intent.append(1)
        for k in range(4):
            closes.append(px)
            intent.append(0 if k == 0 else 1)
    closes += [px] * 6
    intent += [1] * 6
    return closes, intent


def drawdown_breach(cfg: dict[str, Any]) -> ScenarioResult:
    """Repeated losing trades push equity 25% below its peak. Run twice: breaker enabled
    and breaker disabled (client request: show what comes from the breaker)."""
    closes, intent_l = _drawdown_prices()
    bars = make_bars(closes)
    intent = pd.Series(intent_l, index=bars.index)
    r = ScenarioResult("drawdown_breach", "drawdown_breaker",
                       "three slow 2%/day declines with re-entries after each stop; "
                       "run with the breaker ON and OFF")
    for enabled in (True, False):
        audit = AuditLog(":memory:", run_id=f"drawdown_breaker_{'on' if enabled else 'off'}")
        sim = RiskSimulator(cfg, {"X": bars}, {"X": intent}, CAPITAL, audit=audit,
                            drawdown_breaker_enabled=enabled)
        sim.run()
        tag = "BREAKER ON " if enabled else "BREAKER OFF"
        r.log.append(f"--- {tag} ---")
        r.log += _by_date([f"{_fmt(f['date'])} fill {f['side']} {f['qty']} @ {f['price']:.2f} ({f['source']})"
                           for f in sim.fills]
                          + _event_lines(sim.risk, skip=("engine_started", "stop_loss_rearmed")))
        rej = [x for x in sim.decisions if not x["approved"]]
        r.log.append(f"{len(rej)} rejected proposals: " +
                     ", ".join(sorted({f'{x["rule"]} x{sum(1 for y in rej if y["rule"] == x["rule"])}'
                                       for x in rej})))
        r.data["on" if enabled else "off"] = {"sim": sim, "audit": audit}
    return r


def kill_switch(cfg: dict[str, Any]) -> ScenarioResult:
    """(a) Runtime kill switch while long: a policy exit is rejected, but the later stop-loss
    exit goes through; policy entries afterwards are rejected. (b) Config flag
    ``paper.kill_switch: true``: no entry is ever approved."""
    r = ScenarioResult("kill_switch", "kill_switch",
                       "(a) dashboard kill switch pressed while long; the policy then wants out, "
                       "then price hits the stop, then the policy wants back in; "
                       "(b) paper.kill_switch=true in config")
    closes = [100.0] * CALM + [100.0, 99.0, 98.0, 88.0, 87.0, 86.0, 86.0, 86.0]
    bars = make_bars(closes)
    intent = pd.Series(0, index=bars.index)
    intent.iloc[CALM - 1:] = 1
    intent.iloc[CALM + 2] = 0                  # policy exit while the kill switch is on
    sim = RiskSimulator(cfg, {"X": bars}, {"X": intent}, CAPITAL, audit=AuditLog(":memory:"),
                        kill_switch_on={bars.index[CALM + 1]: "operator pressed kill switch"})
    sim.run()
    r.log.append("(a) runtime kill switch")
    r.log += _by_date([f"{_fmt(f['date'])} fill {f['side']} {f['qty']} @ {f['price']:.2f}" for f in sim.fills]
                      + _event_lines(sim.risk) + _decision_lines(sim))
    r.data["runtime"] = sim

    cfg2 = copy.deepcopy(cfg)
    cfg2["paper"]["kill_switch"] = True
    sim2 = RiskSimulator(cfg2, {"X": bars}, {"X": intent}, CAPITAL, audit=AuditLog(":memory:"))
    sim2.run()
    approved = sum(x["approved"] for x in sim2.decisions)
    r.log.append(f"(b) config flag: {len(sim2.decisions)} proposals, {approved} approved, "
                 f"{len(sim2.fills)} fills; rules: {sorted({x['rule'] for x in sim2.decisions})}")
    r.data["config"] = sim2
    return r


def limits_and_malformed(cfg: dict[str, Any]) -> ScenarioResult:
    """Max position size, max total exposure, insufficient cash, short selling, malformed."""
    r = ScenarioResult("limits_and_malformed", "max_position_size / max_total_exposure / other",
                       "oversized order, two positions above 100% exposure, sell more than held, "
                       "malformed orders")
    a, b = make_bars([100.0] * (CALM + 1)), make_bars([50.0] * (CALM + 1))
    mkt = {"A": a, "B": b}
    d = a.index[-1]
    cases = [
        ("BUY 1,050 A (105% of equity), flat", PortfolioState(cash=CAPITAL), TradeProposal(d, "A", BUY, 1050, 100.0, "policy")),
        ("BUY sizer quantity (control)", PortfolioState(cash=CAPITAL),
         TradeProposal(d, "A", BUY, target_shares(CAPITAL, 100.0, cfg), 100.0, "policy")),
        ("BUY 1,000 B while 60% in A", PortfolioState(cash=40_000.0, positions={"A": Position(600, 100.0, a.index[0])}),
         TradeProposal(d, "B", BUY, 1000, 50.0, "policy")),
        ("SELL 700 A while holding 600", PortfolioState(cash=40_000.0, positions={"A": Position(600, 100.0, a.index[0])}),
         TradeProposal(d, "A", SELL, 700, 100.0, "policy")),
        ("BUY -5 A (negative quantity)", PortfolioState(cash=CAPITAL), TradeProposal(d, "A", BUY, -5, 100.0, "policy")),
        ("BUY 10 A at price NaN", PortfolioState(cash=CAPITAL), TradeProposal(d, "A", BUY, 10, float("nan"), "policy")),
        ("BUY 10 ZZZ (unknown ticker)", PortfolioState(cash=CAPITAL), TradeProposal(d, "ZZZ", BUY, 10, 10.0, "policy")),
    ]
    for label, port, prop in cases:
        eng = RiskEngine(cfg, audit=AuditLog(":memory:"))
        eng.mark_to_market(d, port, mkt)
        dec = eng.review(prop, port, mkt)
        r.data[label] = dec
        r.log.append(f"{label}: " + ("APPROVED" if dec.approved
                                     else f"REJECTED by {', '.join(dec.triggered)} - {dec.message}"))
    return r


ALL_SCENARIOS = (gap_through_stop, data_gap, volume_collapse, daily_loss_breach, drawdown_breach,
                 kill_switch, limits_and_malformed)


def run_all(cfg: dict[str, Any]) -> list[ScenarioResult]:
    """Run every scenario."""
    return [f(cfg) for f in ALL_SCENARIOS]
