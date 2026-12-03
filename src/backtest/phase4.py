"""Phase 4 orchestration: systems, benchmarks, random baselines, regimes,
walk-forward, robustness, run registry. DEVELOPMENT and VALIDATION only.

Systems: every registered strategy on its own (11, incl. the 20/50 variant and
the VWAP approximation) plus the combined system (signal engine -> decision
policy), all through the risk engine, each with the drawdown breaker ON and OFF.

Data access: open splits go through ``splits.history_through`` (raises for the
locked set). ``run_locked_window`` is the only reader of locked rows and is
called exclusively by ``locked.run_locked_oos_test``.
"""

from __future__ import annotations

import hashlib
import json
import multiprocessing as mp
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from src.backtest.backtester import BacktestResult, run_backtest, signals_to_entry_exit
from src.backtest.baselines import buy_and_hold, percentile_of, random_entry_run, trade_durations
from src.backtest.metrics import compute_metrics, regime_metrics
from src.backtest.regimes import labels_for_returns, trend_regime, vol_regime
from src.backtest.robustness import policy_perturbations, strategy_perturbations
from src.backtest.walk_forward import calendar_year_windows
from src.data.pipeline import load_processed
from src.data.splits import history_through, split_bounds
from src.engine.decision_policy import DecisionPolicy
from src.engine.signal_engine import run_signal_engine, to_wide
from src.logging_utils.audit_log import AuditLog
from src.strategies.registry import REGISTRY, build, build_all

COMBINED = "combined"


@dataclass
class SplitInputs:
    """Everything needed to backtest one window."""

    split: str
    goog: pd.DataFrame
    spy: pd.DataFrame
    qqq: pd.DataFrame
    rf: pd.Series
    signals: pd.DataFrame
    targets: pd.DataFrame
    wide: pd.DataFrame
    cond: pd.DataFrame
    voters: list[str]
    start: pd.Timestamp
    end: pd.Timestamp


def _prepare(cfg: dict[str, Any], split: str, goog: pd.DataFrame, spy: pd.DataFrame,
             qqq: pd.DataFrame, irx: pd.DataFrame, start: pd.Timestamp | None,
             end: pd.Timestamp) -> SplitInputs:
    signals = run_signal_engine(goog, build_all(cfg))
    pol = DecisionPolicy(cfg)
    cond = pol.evaluate(signals)
    if start is None:   # development: measurement starts when all voters are live (decision #2)
        start = cond.index[cond["all_live"].to_numpy()][0]
    return SplitInputs(split, goog, spy, qqq, irx["close"], signals, to_wide(signals, "target_position"),
                       to_wide(signals, "signal"), cond, list(pol.rules.voters), pd.Timestamp(start),
                       pd.Timestamp(end))


def load_inputs(cfg: dict[str, Any], split: str) -> SplitInputs:
    """Inputs for ``development`` or ``validation`` (history only up to the split end)."""
    b = split_bounds(None, cfg)
    data = {t: history_through(load_processed(cfg, t), cfg, split) for t in ("GOOG", "SPY", "QQQ", "^IRX")}
    start = None if split == "development" else b[split][0]
    return _prepare(cfg, split, data["GOOG"], data["SPY"], data["QQQ"], data["^IRX"], start, b[split][1])


def run_system(inp: SplitInputs, cfg: dict[str, Any], name: str, breaker: bool,
               start: Any = None, end: Any = None, audit: AuditLog | None = None,
               signals: pd.DataFrame | None = None) -> BacktestResult:
    """Backtest one system (a strategy name or ``combined``)."""
    start = inp.start if start is None else start
    end = inp.end if end is None else end
    if name == COMBINED:
        cond = inp.cond if signals is None else DecisionPolicy(cfg).evaluate(signals)
        wide = inp.wide if signals is None else to_wide(signals, "signal")
        voters = list(DecisionPolicy(cfg).rules.voters)
        return run_backtest(name, inp.goog, cond["entry_condition"], cond["exit_condition"], start, end,
                            cfg, rf=inp.rf, breaker=breaker, expected_signals=voters, signals_wide=wide,
                            audit=audit)
    tgt = inp.targets[name] if signals is None else to_wide(signals, "target_position")[name]
    wide = inp.wide if signals is None else to_wide(signals, "signal")
    entry, exit_ = signals_to_entry_exit(tgt)
    return run_backtest(name, inp.goog, entry, exit_, start, end, cfg, rf=inp.rf, breaker=breaker,
                        expected_signals=[name], signals_wide=wide, audit=audit)


def system_names() -> list[str]:
    """All systems in report order."""
    return list(REGISTRY) + [COMBINED]


def benchmarks(inp: SplitInputs, cfg: dict[str, Any], start: Any = None, end: Any = None) -> dict[str, BacktestResult]:
    """Buy-and-hold GOOG, SPY, QQQ over the same window."""
    start = inp.start if start is None else start
    end = inp.end if end is None else end
    return {f"buy_and_hold_{t}": buy_and_hold(bars, start, end, cfg, t, inp.rf)
            for t, bars in (("GOOG", inp.goog), ("SPY", inp.spy), ("QQQ", inp.qqq))}


# --------------------------------------------------------------- random baseline
_CTX: dict[str, Any] = {}


def _random_worker(args: tuple[list[int], int]) -> tuple[float, float, int]:
    durations, seed = args
    c = _CTX
    res = random_entry_run(c["bars"], c["start"], c["end"], c["cfg"], "GOOG", c["rf"], durations, seed)
    m = compute_metrics(res, c["rf"])
    return m["total_return"], m["sharpe"], m["n_trades"]


def random_baseline(inp: SplitInputs, cfg: dict[str, Any], durations: list[int], seeds: int,
                    procs: int, seed0: int = 0) -> dict[str, np.ndarray]:
    """Distribution of total return / Sharpe over ``seeds`` random-entry runs."""
    if not durations or seeds <= 0:
        return {"total_return": np.array([]), "sharpe": np.array([]), "n_trades": np.array([])}
    _CTX.update({"bars": inp.goog, "start": inp.start, "end": inp.end, "cfg": cfg, "rf": inp.rf})
    jobs = [(durations, seed0 + s) for s in range(seeds)]
    if procs > 1:
        with mp.get_context("fork").Pool(procs) as pool:
            out = pool.map(_random_worker, jobs, chunksize=max(1, seeds // (procs * 8)))
    else:
        out = [_random_worker(j) for j in jobs]
    arr = np.array(out, dtype=float)
    return {"total_return": arr[:, 0], "sharpe": arr[:, 1], "n_trades": arr[:, 2]}


# --------------------------------------------------------------------- registry
class RunRegistry:
    """Counts every strategy/parameter set evaluated and every backtest run."""

    def __init__(self) -> None:
        self.runs: list[dict[str, Any]] = []

    @staticmethod
    def params_hash(cfg: dict[str, Any], system: str) -> str:
        """Hash of exactly the parameters that define a system."""
        if system == COMBINED:
            blob = {"strategies": cfg["strategies"], "policy": cfg["decision_policy"]}
        elif system.startswith("buy_and_hold") or system.startswith("random"):
            blob = {"system": system}
        else:
            blob = cfg["strategies"][system]
        return hashlib.sha256(json.dumps(blob, sort_keys=True, default=str).encode()).hexdigest()[:16]

    def add(self, kind: str, system: str, cfg: dict[str, Any], split: str, breaker: bool | None,
            extra: dict[str, Any] | None = None) -> None:
        """Record one backtest."""
        self.runs.append({"kind": kind, "system": system, "params_hash": self.params_hash(cfg, system),
                          "split": split, "breaker": breaker, **(extra or {})})

    def summary(self) -> dict[str, Any]:
        """Counts for the overfitting report."""
        df = pd.DataFrame(self.runs)
        strat = df[~df["system"].str.startswith(("buy_and_hold", "random"))]
        return {"backtests_total": int(len(df)),
                "backtests_by_kind": df["kind"].value_counts().to_dict(),
                "distinct_strategy_parameter_sets": int(strat[["system", "params_hash"]].drop_duplicates().shape[0])}


# ------------------------------------------------------------------- one split
def _ctx(audit: AuditLog | None, **fields: Any):
    """Attribution context on the audit log (2026-12-03 audit fix H2); no-op without a log."""
    from contextlib import nullcontext
    return audit.context(**fields) if audit is not None else nullcontext()


def run_split(cfg: dict[str, Any], split: str, seeds: int, procs: int, registry: RunRegistry,
              audit: AuditLog | None, log=print) -> dict[str, Any]:
    """All systems (breaker on/off), benchmarks, regimes and random baselines for one split."""
    inp = load_inputs(cfg, split)
    log(f"[{split}] window {inp.start.date()} -> {inp.end.date()}")
    results: dict[tuple[str, bool], BacktestResult] = {}
    for name in system_names():
        for breaker in (True, False):
            with _ctx(audit, system=name, breaker=breaker, period=split,
                      window=f"{inp.start.date()}..{inp.end.date()}"):
                results[(name, breaker)] = run_system(inp, cfg, name, breaker, audit=audit)
            registry.add("main", name, cfg, split, breaker)
    bench = benchmarks(inp, cfg)
    for b in bench:
        registry.add("benchmark", b, cfg, split, None)

    metrics = {f"{n}|{'on' if b else 'off'}": compute_metrics(r, inp.rf) for (n, b), r in results.items()}
    metrics.update({n: compute_metrics(r, inp.rf) for n, r in bench.items()})

    spy_full = inp.spy["close"]
    labels = {"trend": labels_for_returns(trend_regime(spy_full, cfg)),
              "volatility": labels_for_returns(vol_regime(inp.goog["close"], cfg))}
    regimes = {}
    for (n, b), r in results.items():
        if b:
            regimes[n] = {k: regime_metrics(r, lab, inp.rf) for k, lab in labels.items()}
    regimes["buy_and_hold_GOOG"] = {k: regime_metrics(bench["buy_and_hold_GOOG"], lab, inp.rf)
                                    for k, lab in labels.items()}

    rand = {}
    for name in system_names():
        res = results[(name, True)]
        d = trade_durations(res)
        log(f"[{split}] random baseline {name}: {len(d)} trades x {seeds} seeds")
        dist = random_baseline(inp, cfg, d, seeds, procs, seed0=hash_seed(split, name))
        registry.runs.extend({"kind": "random", "system": f"random_{name}", "params_hash": "random",
                              "split": split, "breaker": True} for _ in range(len(dist["total_return"])))
        m = metrics[f"{name}|on"]
        rand[name] = {"n_seeds": int(len(dist["total_return"])), "strategy_trades": len(d),
                      "random_trades_median": float(np.median(dist["n_trades"])) if len(d) else float("nan"),
                      "strategy_total_return": m["total_return"], "strategy_sharpe": m["sharpe"],
                      "pct_total_return": percentile_of(m["total_return"], dist["total_return"]),
                      "pct_sharpe": percentile_of(m["sharpe"], dist["sharpe"]),
                      **{f"tr_{q}": float(np.nanpercentile(dist["total_return"], q)) if len(d) else float("nan")
                         for q in (5, 50, 95)},
                      **{f"sh_{q}": float(np.nanpercentile(dist["sharpe"], q)) if len(d) else float("nan")
                         for q in (5, 50, 95)}}
    return {"inputs": inp, "results": results, "benchmarks": bench, "metrics": metrics,
            "regimes": regimes, "random": rand}


def hash_seed(split: str, name: str) -> int:
    """Deterministic, distinct seed base per (split, system)."""
    return int(hashlib.sha256(f"{split}|{name}".encode()).hexdigest()[:8], 16)


# ----------------------------------------------------------------- walk-forward
def run_walk_forward(cfg: dict[str, Any], dev_start: pd.Timestamp, registry: RunRegistry,
                     audit: AuditLog | None) -> pd.DataFrame:
    """Calendar-year windows across development + validation, breaker ON."""
    inp = load_inputs(cfg, "validation")       # history through validation end; signals are causal
    rows = []
    for ws, we in calendar_year_windows(inp.goog.index, dev_start, cfg):
        bh = buy_and_hold(inp.goog, ws, we, cfg, "GOOG", inp.rf)
        registry.add("walk_forward", "buy_and_hold_GOOG", cfg, f"wf_{ws.year}", None)
        bh_tr = compute_metrics(bh, inp.rf)["total_return"]
        for name in system_names():
            with _ctx(audit, system=name, breaker=True, period="walk_forward", window=f"{ws.date()}..{we.date()}"):
                r = run_system(inp, cfg, name, True, start=ws, end=we, audit=audit)
            registry.add("walk_forward", name, cfg, f"wf_{ws.year}", True)
            m = compute_metrics(r, inp.rf)
            rows.append({"year": ws.year, "start": ws.date(), "end": we.date(), "system": name,
                         "total_return": m["total_return"], "sharpe": m["sharpe"],
                         "max_drawdown": m["max_drawdown"], "n_trades": m["n_trades"],
                         "exposure": m["exposure"], "bh_goog_total_return": bh_tr,
                         "beat_bh": m["total_return"] > bh_tr})
    return pd.DataFrame(rows)


# ------------------------------------------------------------------- robustness
def run_robustness(cfg: dict[str, Any], dev: dict[str, Any], registry: RunRegistry,
                   log=print) -> pd.DataFrame:
    """One-at-a-time perturbations on DEVELOPMENT only (breaker on). Reported, never adopted."""
    inp: SplitInputs = dev["inputs"]
    base = {n: dev["metrics"][f"{n}|on"] for n in system_names()}
    rows = []
    skipped = 0
    for name in REGISTRY:
        for param, f, new, pcfg in strategy_perturbations(cfg, name):
            try:
                strat = build(name, pcfg)
            except Exception:
                skipped += 1
                rows.append({"target": name, "param": param, "change": f"x{f}", "value": new,
                             "system": name, "status": "invalid (skipped)"})
                continue
            new_sig = strat.generate(inp.goog)
            sig = pd.concat([inp.signals[inp.signals["strategy"] != name], new_sig]).sort_values(
                ["date"], kind="mergesort")
            systems = (name, COMBINED) if name in inp.voters else (name,)
            for system in systems:
                r = run_system(inp, pcfg, system, True, signals=sig)
                registry.add("robustness", system, pcfg, "development", True)
                m = compute_metrics(r, inp.rf)
                rows.append({"target": name, "param": param, "change": f"x{f}", "value": new,
                             "system": system, "status": "ok", "total_return": m["total_return"],
                             "sharpe": m["sharpe"], "base_total_return": base[system]["total_return"],
                             "base_sharpe": base[system]["sharpe"]})
        log(f"[robustness] {name} done")
    for param, change, new, pcfg in policy_perturbations(cfg):
        try:
            r = run_system(inp, pcfg, COMBINED, True, signals=inp.signals)
        except Exception as exc:
            skipped += 1
            rows.append({"target": "decision_policy", "param": param, "change": change, "value": new,
                         "system": COMBINED, "status": f"invalid (skipped): {exc}"})
            continue
        registry.add("robustness", COMBINED, pcfg, "development", True)
        m = compute_metrics(r, inp.rf)
        rows.append({"target": "decision_policy", "param": param, "change": change, "value": new,
                     "system": COMBINED, "status": "ok", "total_return": m["total_return"],
                     "sharpe": m["sharpe"], "base_total_return": base[COMBINED]["total_return"],
                     "base_sharpe": base[COMBINED]["sharpe"]})
    return pd.DataFrame(rows)


# --------------------------------------------------------------- locked window
def run_locked_window(cfg: dict[str, Any]) -> dict[str, Any]:  # pragma: no cover - never run yet
    """Locked out-of-sample window. Called ONLY by ``locked.run_locked_oos_test``."""
    b = split_bounds(None, cfg)
    end = b["locked_test"][1]
    data = {t: load_processed(cfg, t).loc[:end] for t in ("GOOG", "SPY", "QQQ", "^IRX")}
    inp = _prepare(cfg, "locked_test", data["GOOG"], data["SPY"], data["QQQ"], data["^IRX"],
                   b["locked_test"][0], end)
    out = {}
    for name in system_names():
        for breaker in (True, False):
            out[f"{name}|{'on' if breaker else 'off'}"] = compute_metrics(run_system(inp, cfg, name, breaker), inp.rf)
    for n, r in benchmarks(inp, cfg).items():
        out[n] = compute_metrics(r, inp.rf)
    return out


# ------------------------------------------------------------------------- run all
def run_phase4(cfg: dict[str, Any], seeds: int, procs: int, out_dir: Any, *,
               audit_path: Any = None, require_freeze: bool = True, registry_path: Any = None,
               log=print) -> dict[str, Any]:
    """Everything in Phase 4 for development + validation. Refuses to run on code or
    config that differs from the latest freeze (so every result is traceable to a freeze)."""
    from datetime import datetime, timezone
    from pathlib import Path

    from src.backtest.charts import all_charts
    from src.backtest.freeze import verify_freeze
    from src.backtest.report import build_report, save_json

    if require_freeze:
        v = verify_freeze()
        if not v["ok"]:
            raise RuntimeError(f"code/config differ from the latest freeze: {v}")
        log(f"freeze verified: code {v['frozen']['code_hash'][:12]}, config {v['frozen']['config_hash'][:12]}")
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    registry = RunRegistry()
    from src.logging_utils.audit_log import new_run_id
    from src.reporting.provenance import provenance
    run_id = new_run_id("phase4")
    audit = AuditLog(audit_path, run_id=run_id) if audit_path else None
    dev = run_split(cfg, "development", seeds, procs, registry, audit, log)
    val = run_split(cfg, "validation", seeds, procs, registry, audit, log)
    log("[walk-forward]")
    wf = run_walk_forward(cfg, dev["inputs"].start, registry, audit)
    log("[robustness]")
    rob = run_robustness(cfg, dev, registry, log)
    charts = [str(p.name) for p in all_charts(dev, "development", out) + all_charts(val, "validation", out)]
    summary = registry.summary()
    prov = provenance(cfg, ["GOOG", "SPY", "QQQ", "^IRX"], run_id=run_id if audit is not None else None)
    if audit is not None:
        audit.close()                                   # marks the run completed in the audit log
    text = build_report(dev, val, wf, rob, summary, system_names(), charts, cfg)
    (out / "phase4_results.md").write_text(text, encoding="utf-8")
    save_json(out / "phase4_results.json", {
        "development": {"metrics": dev["metrics"], "random": dev["random"], "regimes": dev["regimes"]},
        "validation": {"metrics": val["metrics"], "random": val["random"], "regimes": val["regimes"]},
        "walk_forward": wf, "robustness": rob, "registry": summary, "provenance": prov})
    wf.to_csv(out / "walk_forward.csv", index=False)
    rob.to_csv(out / "robustness.csv", index=False)
    if registry_path is not None:
        p = Path(registry_path)
        hist = json.loads(p.read_text()) if p.exists() else []
        hist.append({"run_at_utc": datetime.now(timezone.utc).isoformat(), "kind": "phase4_dev_val",
                     "seeds": seeds, **summary, "provenance": prov})
        p.write_text(json.dumps(hist, indent=2) + "\n")
    return {"dev": dev, "val": val, "walk_forward": wf, "robustness": rob, "registry": summary,
            "report": text, "out_dir": out, "provenance": prov}
