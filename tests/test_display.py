"""Presentation rules: one rounding rule in Python and JavaScript, n/a percentiles for too
few trades, re-rendering from saved results without changing them, and a documented
reproduction of the one-trade random-baseline quirk (report-only; frozen code untouched)."""

from __future__ import annotations

import json
import math
import shutil
import subprocess

import numpy as np
import pandas as pd
import pytest

from src.backtest.backtester import run_backtest
from src.backtest.baselines import random_entry_run, random_schedule, trade_durations
from src.config import load_config
from src.multiticker import runner
from src.multiticker.phase5 import rerender, run
from src.multiticker.report import build_report
from src.reporting import display as D
from src.reporting.dashboard import write_dashboard
from src.reporting.rebuild import PCT_NOTE_HEADER, append_pct_note
from tests.test_multiticker import _fake_loader
from tests.test_phase4_smoke import synthetic

CFG = load_config()

VALUES = [66.5, 57.5, 56.5, 0.5, 1.5, 2.5, -2.5, -0.5, -0.4, 0.0, -0.0, 12.345, 66.35, 99.95, 1e-9,
          -1.105, -1.1049999, 0.665, 2.675, 1234.5, -110.5, 7.0, 3.14159]


def _python(values):
    return {"pf": [[f"{v:.{d}f}" for d in (0, 1, 2)] for v in values],
            "pct": [[D.fmt_pct(v / 100.0, d) for d in (0, 1)] for v in values]}


def _js(values):
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    script = D.JS_FORMAT + f"""
const NZ = new Set({json.dumps([i for i, v in enumerate(values) if v == 0 and math.copysign(1, v) < 0])});
const V = {json.dumps(values)}.map((v,i) => NZ.has(i) ? -0 : v);
console.log(JSON.stringify({{pf: V.map(v => [0,1,2].map(d => pyFixed(v, d))),
                            pct: V.map(v => [0,1].map(d => fmtPct(v/100, d)))}}));"""
    out = subprocess.run([node, "-e", script], capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def test_python_and_javascript_round_identically():
    rng = np.random.default_rng(0)
    values = VALUES + [float(x) for x in rng.normal(0, 300, 300)] + [float(k) / 20 for k in range(-2000, 2001, 7)]
    py, js = _python(values), _js(values)
    bad = [(values[i], py["pf"][i], js["pf"][i]) for i in range(len(values)) if py["pf"][i] != js["pf"][i]]
    assert not bad, bad[:5]
    bad = [(values[i], py["pct"][i], js["pct"][i]) for i in range(len(values)) if py["pct"][i] != js["pct"][i]]
    assert not bad, bad[:5]


def test_the_reported_mismatch_now_agrees():
    # Phase 5 MA50/200 dev breaker-OFF median percentile was 66.5: report said 66, dashboard 67.
    assert D.fmt_percentile(66.5) == "66" and _js([66.5])["pf"][0][0] == "66"


def test_deliberate_breakage_js_math_round_is_caught(monkeypatch):
    """Breakage check: the old JS rule (Math.round) must make the parity test fail."""
    monkeypatch.setattr(D, "JS_FORMAT", D.JS_FORMAT.replace(
        "function pyFixed(x, d){", "function pyFixed(x, d){ if (d === 0) return String(Math.round(x));"))
    with pytest.raises(AssertionError):
        test_python_and_javascript_round_identically()


def _results(n_trades, period="validation"):
    return [{"ticker": "AAA", "period": period, "buy_and_hold": {"total_return": 0.5, "sharpe": 0.5},
             "systems": {f"{s}|{m}": {"total_return": 0.4, "sharpe": 0.4, "n_trades": n_trades,
                                      "pct_total_return": 40.0, "pct_sharpe": 30.0, "breaker_trips": 0}
                         for s in runner.system_names() for m in ("on", "off")}}]


@pytest.mark.parametrize("n,masked", [(0, True), (1, True), (4, True), (5, False), (40, False)])
def test_mask_threshold(n, masked):
    raw = _results(n)
    shown = D.mask_phase5(raw)
    m = shown[0]["systems"]["combined|off"]
    assert (m["pct_total_return"] is None) is masked and (m.get("pct_na") == "too_few_trades") is masked
    assert raw[0]["systems"]["combined|off"]["pct_total_return"] == 40.0      # raw untouched


def test_masked_cells_excluded_from_median_and_shown_as_na():
    res = _results(2) + [dict(_results(12)[0], ticker="BBB")] + _results(9, "development") \
        + [dict(_results(9, "development")[0], ticker="BBB")]
    res[1]["systems"] = {k: dict(v, pct_total_return=80.0) for k, v in res[1]["systems"].items()}
    shown = D.mask_phase5(res)
    agg = runner.aggregate(shown)
    row = agg[(agg.system == "combined") & (agg.breaker == "off") & (agg.period == "validation")].iloc[0]
    assert row.median_random_pct == 80.0 and row.tickers_with_random == 1 and row.tickers_pct_too_few_trades == 1
    meta = {"windows": {"development": ["a", "b"], "validation": ["c", "d"]}, "last_row_read": "d", "seeds": 200,
            "random_backtests": 0}
    text = build_report(shown, agg, meta, rejections_total=0)
    assert D.TOO_FEW in text and D.PCT_FOOTNOTE in text and "p80 (n=1)" in text


def test_rerender_keeps_raw_results_and_applies_rules(tmp_path):
    frames = {t: synthetic(t) for t in ("AAA", "BBB", "^IRX")}
    run(CFG, tmp_path, seeds=3, procs=1, dev_start=pd.Timestamp("2005-08-18"), goog_phase4_random=None,
        tickers=["AAA", "BBB"], loader=_fake_loader(frames), require_freeze=False, log=lambda *a: None)
    before = json.loads((tmp_path / "phase5_results.json").read_text())["results"]
    out = rerender(tmp_path)
    after = json.loads((tmp_path / "phase5_results.json").read_text())
    assert after["results"] == before                                    # raw numbers unchanged
    assert after["meta"]["min_trades_for_percentile"] == D.MIN_TRADES_FOR_PERCENTILE
    assert D.PCT_FOOTNOTE in out["report"]


def test_dashboard_has_shared_rule_and_footnote(tmp_path):
    from src.config import PROJECT_ROOT
    saved = PROJECT_ROOT / "reports" / "phase4" / "dashboard_data.json"
    if not saved.exists():
        pytest.skip("no saved Phase 4 bundle in this checkout (reports are not committed)")
    bundle = D.mask_phase4_random(json.loads(saved.read_text()))
    html = write_dashboard(bundle, tmp_path / "d.html").read_text()
    assert "function pyFixed" in html and json.dumps(D.PCT_FOOTNOTE) in html
    script = html[html.index("const PCTNOTE"):]
    assert "Math.round(" not in script[:script.index("</script>")]      # no second rounding rule


def test_phase4_note_lists_too_few_cells_once(tmp_path):
    md = tmp_path / "p4.md"
    md.write_text("# R\n\ntable\n\n## Performance by regime\n\nx\n")
    cells = [("development", "momentum", 1), ("validation", "combined", 3)]
    assert append_pct_note(md, cells) and not append_pct_note(md, cells)
    t = md.read_text()
    assert t.count(PCT_NOTE_HEADER) == 1 and "momentum (1 trade)" in t and "combined (3 trades)" in t
    assert t.index(PCT_NOTE_HEADER) < t.index("## Performance by regime")


# ----------------------------------------------------------------------------------------
# The MSFT / momentum validation anomaly: old bug reproduced, fix proved (freeze #3).
# ----------------------------------------------------------------------------------------
def _always_long_case():
    idx = synthetic("AAA").index
    close = pd.Series(100 * 1.0007 ** np.arange(len(idx)) * (1 + 0.004 * np.sin(np.arange(len(idx)))), index=idx)
    bars = pd.DataFrame({"open": close * 0.998, "high": close * 1.01, "low": close * 0.99, "close": close,
                         "volume": 1e6}, index=idx)                 # steady uptrend: no stop-loss, no breaker
    rf = pd.Series(2.0, index=idx)
    start, end = pd.Timestamp("2018-01-02"), pd.Timestamp("2018-12-31")
    strat = run_backtest("always_long", bars, pd.Series(True, index=idx), pd.Series(False, index=idx),
                         start, end, CFG, ticker="AAA", rf=rf, breaker=False)
    n = int(((idx >= start) & (idx <= end)).sum())
    return bars, rf, start, end, strat, n


def _random_outcomes(bars, rf, start, end, dur):
    runs = {}
    for s in range(200):
        r = random_entry_run(bars, start, end, CFG, "AAA", rf, dur, s)
        runs.setdefault((r.trades.entry_date.iloc[0], r.trades.exit_reason.iloc[0]), []).append(r.equity.iloc[-1])
    return runs


def test_old_one_trade_baseline_bug_reproduced():
    """OLD behaviour (before freeze #3): the open trade was counted one session short
    (sessions_held = n - 1), so a strategy long for the WHOLE window - identical to
    buy-and-hold - had only two random placements, neither equal to it: enter on day 0 but
    EXIT AT THE OPEN of the last session, or enter one session LATE. In MSFT validation both
    happened to beat the strategy, so it scored percentile 0."""
    bars, rf, start, end, strat, n = _always_long_case()
    assert len(strat.trades) == 1 and strat.trades.exit_reason.iloc[0] == "end_of_window"
    old = [int(x) for x in strat.trades["sessions_held"]]           # the old trade_durations
    assert old == [n - 1]
    assert {tuple(random_schedule(n, old, np.random.default_rng(s))) for s in range(200)} == {((0, n - 1),), ((1, n),)}
    runs = _random_outcomes(bars, rf, start, end, old)
    assert len(runs) == 2
    for (entry_date, reason), eqs in runs.items():
        assert (entry_date, reason) != (strat.trades.entry_date.iloc[0], "end_of_window")
        assert not any(math.isclose(e, strat.equity.iloc[-1], rel_tol=1e-12) for e in eqs)


def test_one_trade_baseline_bug_fixed():
    """FIXED: the open trade counts its full length, the only random placement is the
    strategy itself, every random run equals it exactly and the percentile is 50 (a tie)."""
    from src.backtest.baselines import percentile_of
    bars, rf, start, end, strat, n = _always_long_case()
    dur = trade_durations(strat)
    assert dur == [n]
    assert {tuple(random_schedule(n, dur, np.random.default_rng(s))) for s in range(200)} == {((0, n),)}
    runs = _random_outcomes(bars, rf, start, end, dur)
    assert list(runs) == [(strat.trades.entry_date.iloc[0], "end_of_window")]
    eqs = np.array(runs[list(runs)[0]])
    assert (eqs == strat.equity.iloc[-1]).all()                       # bit-identical to the strategy
    tr = eqs / strat.initial_capital - 1
    assert percentile_of(strat.equity.iloc[-1] / strat.initial_capital - 1, tr) == 50.0


def test_closed_trades_keep_their_length():
    """Only an open end-of-window trade gains a session; closed trades are unchanged."""
    from src.backtest.backtester import BacktestResult
    trades = pd.DataFrame({"sessions_held": [3, 7, 10], "exit_reason": ["signal", "risk:stop_loss", "end_of_window"]})
    res = BacktestResult.__new__(BacktestResult)
    res.trades = trades
    assert trade_durations(res) == [3, 7, 11]
