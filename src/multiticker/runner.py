"""Phase 5: multi-ticker robustness. DEVELOPMENT and VALIDATION only, every ticker.

Rules (client-approved):
* The SAME frozen strategies, decision policy, risk engine and costs; nothing is
  re-tuned. The run refuses to start unless every frozen file and the config match
  the latest freeze (freeze #2) exactly.
* The same fixed calendar windows as GOOG for every ticker: development
  2005-08-18 -> 2017-12-27 and validation 2017-12-28 -> 2022-06-10, with earlier
  history used only for indicator warm-up. Data is cut with
  ``splits.history_through`` so no row after 2022-06-10 is read for any ticker.
* Universe: GOOG, SPY, QQQ plus the pre-registered 20 tickers (survivorship bias:
  these are today's large caps).
* Random-entry baseline: 200 seeds per ticker x system x period x breaker mode
  (coarser than GOOG's 1,000; GOOG's breaker-ON percentiles are taken from Phase 4).
* This module lives outside the frozen folders; it only CALLS frozen code.
"""

from __future__ import annotations

import hashlib
import multiprocessing as mp
from typing import Any

import numpy as np
import pandas as pd

from src.backtest import freeze as fz
from src.backtest.backtester import BacktestResult, _decision_day, run_backtest, signals_to_entry_exit
from src.backtest.baselines import buy_and_hold, percentile_of, random_schedule, trade_durations
from src.backtest.metrics import compute_metrics
from src.data.pipeline import load_processed
from src.data.splits import history_through, split_bounds
from src.engine.decision_policy import DecisionPolicy
from src.engine.signal_engine import run_signal_engine, to_wide
from src.strategies.registry import REGISTRY, build_all

PERIODS = ("development", "validation")
COMBINED = "combined"


class FrozenCodeMismatch(RuntimeError):
    """Phase 5 refuses to run on code/config that differs from the latest freeze."""


def require_frozen(**freeze_paths: Any) -> dict[str, Any]:
    """Raise unless every frozen file and the config match the latest freeze."""
    v = fz.verify_freeze(**freeze_paths)
    if not v.get("ok"):
        raise FrozenCodeMismatch(
            "Phase 5 refuses to run: frozen code/config differ from the latest freeze "
            f"(config_changed={v.get('config_changed')}, changed={v.get('changed_files')}, "
            f"added={v.get('added_files')}, removed={v.get('removed_files')}, reason={v.get('reason')})")
    return v


def universe(cfg: dict[str, Any]) -> list[str]:
    """GOOG, SPY, QQQ, then the pre-registered universe (order kept, no duplicates)."""
    out: list[str] = []
    for t in [cfg["data"]["primary_ticker"], *cfg["data"]["benchmarks"], *cfg["universe"]]:
        if t not in out:
            out.append(t)
    return out


def system_names() -> list[str]:
    """Every registered strategy plus the combined system."""
    return list(REGISTRY) + [COMBINED]


def windows(cfg: dict[str, Any], dev_start: pd.Timestamp) -> dict[str, tuple[pd.Timestamp, pd.Timestamp]]:
    """Measurement windows (same for every ticker)."""
    b = split_bounds(None, cfg)
    return {"development": (pd.Timestamp(dev_start), b["development"][1]),
            "validation": (b["validation"][0], b["validation"][1])}


def seed_base(ticker: str, period: str, system: str, breaker: bool) -> int:
    """Deterministic, distinct seed base per (ticker, period, system, breaker)."""
    key = f"p5|{ticker}|{period}|{system}|{'on' if breaker else 'off'}"
    return int(hashlib.sha256(key.encode()).hexdigest()[:8], 16)


def random_run(bars: pd.DataFrame, start: Any, end: Any, cfg: dict[str, Any], ticker: str,
               rf: pd.Series | None, durations: list[int], seed: int, breaker: bool) -> BacktestResult:
    """Random-entry run with an explicit breaker mode. Identical schedule logic to the
    frozen ``baselines.random_entry_run`` (which always runs with the breaker ON);
    a test proves the two agree exactly when ``breaker=True``."""
    bars = bars.loc[:pd.Timestamp(end)]
    idx = bars.index
    d0 = _decision_day(idx, pd.Timestamp(start))
    run_idx = idx[d0:]
    win = run_idx[1:] if run_idx[0] < pd.Timestamp(start) else run_idx
    offset = len(run_idx) - len(win)
    sched = random_schedule(len(win), durations, np.random.default_rng(seed))
    entry = pd.Series(False, index=run_idx)
    exit_ = pd.Series(False, index=run_idx)
    for s, e in sched:
        entry.iloc[s + offset - 1] = True
        if e < len(win):
            exit_.iloc[e + offset - 1] = True
    return run_backtest(f"random_{seed}", bars, entry, exit_, start, end, cfg, ticker=ticker, rf=rf,
                        use_risk=True, breaker=breaker)


class AuditCollector:
    """Stand-in for :class:`AuditLog` inside worker processes (audit fix H2).

    The risk engine calls ``log_rejection`` / ``log_event`` exactly as it would on the real
    log; the records (every rule that fired, the rule values and the reference price) are
    returned to the parent process, which writes them with full attribution. It only records:
    attaching it cannot change a decision.
    """

    def __init__(self) -> None:
        self.rejections: list[dict[str, Any]] = []
        self.events: list[dict[str, Any]] = []

    def log_rejection(self, **row: Any) -> None:
        self.rejections.append(row)

    def log_event(self, **row: Any) -> None:
        self.events.append(row)


def run_system(bars: pd.DataFrame, signals: pd.DataFrame, cond: pd.DataFrame, cfg: dict[str, Any],
               name: str, breaker: bool, start: Any, end: Any, ticker: str, rf: pd.Series,
               audit: Any = None) -> BacktestResult:
    """Same wiring as the frozen ``phase4.run_system`` but with the real ticker label."""
    wide = to_wide(signals, "signal")
    if name == COMBINED:
        voters = list(DecisionPolicy(cfg).rules.voters)
        return run_backtest(name, bars, cond["entry_condition"], cond["exit_condition"], start, end, cfg,
                            ticker=ticker, rf=rf, breaker=breaker, expected_signals=voters, signals_wide=wide,
                            audit=audit)
    entry, exit_ = signals_to_entry_exit(to_wide(signals, "target_position")[name])
    return run_backtest(name, bars, entry, exit_, start, end, cfg, ticker=ticker, rf=rf, breaker=breaker,
                        expected_signals=[name], signals_wide=wide, audit=audit)


_CTX: dict[str, Any] = {}


def load_bars(cfg: dict[str, Any], ticker: str, period: str) -> tuple[pd.DataFrame, pd.Series]:
    """Ticker bars and ^IRX up to the END of ``period`` only (never locked rows)."""
    bars = history_through(load_processed(cfg, ticker), cfg, period)
    rf = history_through(load_processed(cfg, "^IRX"), cfg, period)["close"]
    return bars, rf


def run_unit(args: tuple[str, str, int, int, pd.Timestamp, pd.Timestamp]) -> dict[str, Any]:
    """All systems x breaker modes (+ random baselines) for one (ticker, period)."""
    ticker, period, seeds_on, seeds_off, start, end = args
    cfg = _CTX["cfg"]
    bars, rf = _CTX["loader"](cfg, ticker, period)
    assert bars.index.max() <= split_bounds(None, cfg)[period][1], "read beyond the period end"
    signals = run_signal_engine(bars, build_all(cfg))
    cond = DecisionPolicy(cfg).evaluate(signals)
    bh = buy_and_hold(bars, start, end, cfg, ticker, rf)
    out: dict[str, Any] = {"ticker": ticker, "period": period, "start": str(start.date()), "end": str(end.date()),
                           "last_row_read": str(bars.index.max().date()),
                           "buy_and_hold": compute_metrics(bh, rf), "systems": {}, "rejections": [],
                           "risk_events": []}
    for name in system_names():
        for breaker in (True, False):
            col = AuditCollector()
            res = run_system(bars, signals, cond, cfg, name, breaker, start, end, ticker, rf, audit=col)
            m = compute_metrics(res, rf)
            tripped = [str(e["date"].date()) for e in res.risk_events if e["event"] == "drawdown_breaker_tripped"]
            n_seeds = seeds_on if breaker else seeds_off
            d = trade_durations(res)
            tr, sh = [], []
            if d and n_seeds > 0:
                base = seed_base(ticker, period, name, breaker)
                for s in range(n_seeds):
                    rm = compute_metrics(random_run(bars, start, end, cfg, ticker, rf, d, base + s, breaker), rf)
                    tr.append(rm["total_return"])
                    sh.append(rm["sharpe"])
            tr_a, sh_a = np.array(tr, dtype=float), np.array(sh, dtype=float)
            out["systems"][f"{name}|{'on' if breaker else 'off'}"] = {
                **m, "breaker_trips": tripped, "random_seeds": int(len(tr_a)),
                "pct_total_return": percentile_of(m["total_return"], tr_a) if len(tr_a) else float("nan"),
                "pct_sharpe": percentile_of(m["sharpe"], sh_a) if len(sh_a) else float("nan"),
                "random_median_tr": float(np.nanmedian(tr_a)) if len(tr_a) else float("nan")}
            out["rejections"] += [{"system": name, "breaker": breaker, **x} for x in col.rejections]
            out["risk_events"] += [{"system": name, "breaker": breaker, **x} for x in col.events]
    return out


def run_phase5(cfg: dict[str, Any], dev_start: pd.Timestamp, *, seeds: int, procs: int,
               goog_phase4_random: dict[str, Any] | None, tickers: list[str] | None = None,
               loader=load_bars, require_freeze: bool = True, freeze_paths: dict[str, Any] | None = None,
               log=print) -> list[dict[str, Any]]:
    """Run every (ticker, period) unit. GOOG's breaker-ON random percentiles come from
    Phase 4 (1,000 seeds); everything else uses ``seeds``."""
    if require_freeze:
        v = require_frozen(**(freeze_paths or {}))
        log(f"freeze verified: code {v['frozen']['code_hash'][:12]}, config {v['frozen']['config_hash'][:12]}")
    tickers = tickers or universe(cfg)
    win = windows(cfg, dev_start)
    jobs = []
    for t in tickers:
        for p in PERIODS:
            keep_goog = t == cfg["data"]["primary_ticker"] and goog_phase4_random is not None
            jobs.append((t, p, 0 if keep_goog else seeds, seeds, *win[p]))
    _CTX.update({"cfg": cfg, "loader": loader})
    if procs > 1:
        with mp.get_context("fork").Pool(procs) as pool:
            results = []
            for r in pool.imap_unordered(run_unit, jobs):
                log(f"[phase5] {r['ticker']} {r['period']} done")
                results.append(r)
    else:
        results = [run_unit(j) for j in jobs]
    if goog_phase4_random is not None:
        for r in results:
            if r["ticker"] == cfg["data"]["primary_ticker"]:
                for name in system_names():
                    src = goog_phase4_random[r["period"]].get(name, {})
                    dst = r["systems"][f"{name}|on"]
                    dst.update({"random_seeds": src.get("n_seeds", 0), "pct_total_return": src.get("pct_total_return"),
                                "pct_sharpe": src.get("pct_sharpe"), "random_median_tr": src.get("tr_50"),
                                "random_source": "phase4_1000_seeds"})
    order = {(t, p): i for i, (t, p, *_rest) in enumerate(jobs)}
    return sorted(results, key=lambda r: order[(r["ticker"], r["period"])])


def aggregate(results: list[dict[str, Any]]) -> pd.DataFrame:
    """Per system x period x breaker: tickers beating buy-and-hold, median excess return,
    random-entry percentiles."""
    rows = []
    for p in PERIODS:
        sub = [r for r in results if r["period"] == p]
        for name in system_names():
            for mode in ("on", "off"):
                ex, beat, beat_sh, pct, na_few = [], 0, 0, [], 0
                for r in sub:
                    m, bh = r["systems"][f"{name}|{mode}"], r["buy_and_hold"]
                    ex.append(m["total_return"] - bh["total_return"])
                    beat += m["total_return"] > bh["total_return"]
                    beat_sh += (m["sharpe"] if m["sharpe"] == m["sharpe"] else -9) > (
                        bh["sharpe"] if bh["sharpe"] == bh["sharpe"] else -9)
                    if m.get("pct_total_return") is not None and m["pct_total_return"] == m["pct_total_return"]:
                        pct.append(m["pct_total_return"])
                    na_few += m.get("pct_na") == "too_few_trades"
                rows.append({"period": p, "system": name, "breaker": mode, "tickers": len(sub),
                             "beat_bh_return": int(beat), "beat_bh_sharpe": int(beat_sh),
                             "median_excess_return": float(np.median(ex)), "mean_excess_return": float(np.mean(ex)),
                             "best_excess": float(np.max(ex)), "worst_excess": float(np.min(ex)),
                             "median_random_pct": float(np.median(pct)) if pct else float("nan"),
                             "tickers_random_pct_ge_50": int(sum(x >= 50 for x in pct)),
                             "tickers_random_pct_ge_95": int(sum(x >= 95 for x in pct)),
                             "tickers_with_random": len(pct), "tickers_pct_too_few_trades": int(na_few)})
    return pd.DataFrame(rows)
