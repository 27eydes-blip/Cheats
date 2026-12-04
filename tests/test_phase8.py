"""Phase 8: audit-log completion (runs table), final HTML report, curve reproduction check,
freeze #3 percentile comparison and notes, the seven-page Streamlit dashboard (disclaimer on
every page, no locked-period data on the Signals page), the README, and deliberate breakages.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

import main as M
from tests.dashboard_auth import setup_users, signed_in, use_audit
from src.config import DISCLAIMER, PROJECT_ROOT, load_config
from src.logging_utils.audit_log import TABLES, AuditLog
from src.operations import load_operations
from src.reporting import final_report as F
from src.reporting import percentile_changes as PC
from src.reporting.rebuild import FREEZE3_HEADER, append_freeze3_note

CFG = load_config()
OPS = load_operations(CFG)
PAGES = ["overview", "live", "data_quality", "strategy_signals", "backtest_results", "risk_status", "ai_analysis", "paper_trading",
         "audit_log"]
VAL_END = pd.Timestamp(CFG["splits"]["boundaries"]["validation_end"])


# ------------------------------------------------------------------ audit runs table
def test_runs_table_in_audit_schema():
    assert "runs" in TABLES
    a = AuditLog(":memory:", run_id="r")
    a.log_run(command="x", event="start", status=None, config_hash="h", operations_hash="o", freezes=3,
              locked_calls=0, code_version="c", detail={})
    assert a.count("runs") == 1 and a.recent("runs", 5).iloc[0].freezes == 3


def test_run_record_describes_the_real_state():
    from src.backtest.freeze import config_hash, load_freeze_log
    audit, rec = M._run_record(argparse.Namespace(config=None, command="paper", paper_cmd="status"))
    assert rec["command"] == "paper status" and rec["config_hash"] == config_hash()
    assert rec["freezes"] == len(load_freeze_log()) >= 3 and rec["locked_calls"] == 0
    assert len(rec["code_version"]) == 40


@pytest.mark.parametrize("behaviour,status", [("ok", "ok"), ("exit", "exit 3"), ("raise", "error")])
def test_every_command_logs_start_and_end(monkeypatch, behaviour, status):
    mem = AuditLog(":memory:", run_id="t")
    monkeypatch.setattr(M, "_run_record", lambda args: (mem, {"command": "paper status", "config_hash": "h",
                                                              "operations_hash": "o", "freezes": 3,
                                                              "locked_calls": 0, "code_version": "c"}))

    def fake(args):
        if behaviour == "raise":
            raise RuntimeError("boom")
        return 0 if behaviour == "ok" else 3
    monkeypatch.setattr(M, "cmd_paper", fake)
    if behaviour == "raise":
        with pytest.raises(RuntimeError):
            M.main(["paper", "status"])
    else:
        assert M.main(["paper", "status"]) == (0 if behaviour == "ok" else 3)
    rows = mem.recent("runs", 10).iloc[::-1]
    assert rows.event.tolist() == ["start", "end"] and rows.status.tolist()[-1] == status


# ------------------------------------------------------------------ synthetic inputs for the report
SYS = list(F.LABEL)


def _bundle(edge: str | None = None):
    b = {"systems": SYS}
    for p in F.PERIODS:
        m = {"buy_and_hold_GOOG": {"total_return": 1.0}, "buy_and_hold_SPY": {"total_return": 0.5},
             "buy_and_hold_QQQ": {"total_return": 0.8}}
        for k in list(m):
            m[k].update(cagr=0.1, sharpe=0.6, max_drawdown=-0.3, n_trades=1, exposure=1.0)
        for s in SYS:
            for mode in ("on", "off"):
                tr = 1.5 if s == edge else 0.2
                m[f"{s}|{mode}"] = {"total_return": tr, "cagr": 0.02, "sharpe": 0.2, "max_drawdown": -0.2,
                                    "n_trades": 3 if s == "rsi" else 12, "exposure": 0.5}
        rnd = {s: {"pct_total_return": 66.5, "pct_sharpe": 50.0, "strategy_trades": 3 if s == "rsi" else 12} for s in SYS}
        b[p] = {"metrics": m, "random": rnd, "start": "2018-01-02", "end": "2018-12-31"}
    return b


def _curves():
    d = [str(x.date()) for x in pd.bdate_range("2018-01-05", periods=30, freq="W-FRI")]
    out = {}
    for p in F.PERIODS:
        c = {f"{s}|{m}": list(1e5 * np.linspace(1, 1.2, 30)) for s in SYS for m in ("on", "off")}
        c.update({b: list(1e5 * np.linspace(1, 2, 30)) for b in F.BENCH})
        out[p] = {"dates": d, "curves": c}
    return out


def _p5(edge: str | None = None):
    tickers = ["AAA", "BBB", "CCC"]
    agg = [{"system": s, "period": p, "breaker": mo, "beat_bh_return": 3 if s == edge else 1,
            "median_excess_return": -0.2, "median_random_pct": 55.0, "tickers_with_random": 3}
           for s in SYS for p in F.PERIODS for mo in ("on", "off")]
    res = [{"ticker": t, "period": p, "buy_and_hold": {"total_return": 0.5},
            "systems": {f"{s}|{mo}": {"total_return": 0.3, "n_trades": 7, "pct_total_return": 40.0}
                        for s in SYS for mo in ("on", "off")}} for t in tickers for p in F.PERIODS]
    return {"meta": {"tickers": tickers}, "aggregate": agg, "results": res}


def _html(edge=None, changes=None):
    return F.build(bundle=_bundle(edge), curves=_curves(), p5=_p5(edge),
                   status={"systems": {s: {"status": "failed"} for s in SYS}},
                   freezes=[{"reason": "a"}, {"reason": "b"}, {"reason": "Freeze #3 fix"}], locked_calls=0, ops=OPS,
                   changes=changes)


def test_final_report_states_the_answer_and_status():
    h = _html()
    assert DISCLAIMER in h and h.count(DISCLAIMER) >= 2                  # top and footer
    assert "No strategy has shown an edge so far." in h and "NOT RUN" in h and "0 calls" in h
    assert "<script src=" not in h and "Plotly" in h                       # self-contained
    for label in F.LABEL.values():
        assert label in h
    assert "n/a (too few trades)" in h and "Survivorship bias" in h and "ALL FAILED" in h
    for p in F.PERIODS:
        for mode in ("on", "off"):
            assert f"eq_{p}_{mode}" in h
        assert f"dd_{p}" in h


def test_final_report_names_a_winner_only_when_the_numbers_say_so():
    h = _html(edge="macd")
    assert "No strategy has shown an edge so far." not in h and "MACD" in h.split("The answer")[1][:600]
    v = F.verdict(_bundle("macd"), _p5("macd"))
    assert [r["system"] for r in v if r["edge"]] == ["macd"]


def test_final_report_freeze3_section():
    ch = {"summary": {"changed": 7, "percentiles_total_return": 100, "changed_phase4": 2, "changed_phase5": 5,
                      "median_abs_change": 1.5, "max_abs_change": 40.0, "changed_ge_10_points": 1},
          "main_result_differences": []}
    h = _html(changes=ch)
    assert "Freeze #3" in h and "no longer a clean check" in h and "<b>7</b> of 100" in h


def test_breakage_verdict_that_always_claims_an_edge_is_caught(monkeypatch):
    """Breakage: if the verdict marked every system as an edge, the answer test must fail."""
    real = F.verdict
    monkeypatch.setattr(F, "verdict", lambda b, p: [dict(r, edge=True) for r in real(b, p)])
    with pytest.raises(AssertionError):
        test_final_report_states_the_answer_and_status()


def test_real_final_report_if_present():
    p = PROJECT_ROOT / "reports" / "final" / "onyx_meridian_report.html"
    if not p.exists():
        pytest.skip("final report not generated in this checkout (`python main.py report`)")
    h = p.read_text()
    assert DISCLAIMER in h and "NOT RUN" in h and "<script src=" not in h


# ------------------------------------------------------------------ curve reproduction
def test_curve_reproduction_checks_against_saved_results(monkeypatch, tmp_path):
    from src.backtest import phase4
    from src.reporting import curves as C
    from src.strategies import registry
    from tests.test_phase4_smoke import synthetic
    frames = {t: synthetic(t) for t in ("GOOG", "SPY", "QQQ", "^IRX")}
    monkeypatch.setattr(phase4, "load_processed", lambda cfg, t: frames[t].copy())
    monkeypatch.setattr(phase4, "REGISTRY", {"rsi": registry.REGISTRY["rsi"]})
    saved = {}
    for split in F.PERIODS:
        inp = phase4.load_inputs(CFG, split)
        saved[split] = {"metrics": {f"{n}|{'on' if b else 'off'}": {
            "total_return": round(r.equity.iloc[-1] / r.initial_capital - 1, 8)}
            for n in phase4.system_names() for b in (True, False) for r in [phase4.run_system(inp, CFG, n, b)]}}
    out = C.reproduce(CFG, saved, require_freeze=False)
    for split in F.PERIODS:
        c = out[split]
        assert c["reproduced_and_checked"] and len(c["dates"]) == len(c["curves"]["combined|on"])
        assert pd.Timestamp(c["dates"][-1]) <= pd.Timestamp(CFG["splits"]["boundaries"]["validation_end"])
        assert math.isclose(c["curves"]["rsi|off"][-1] / 1e5 - 1, saved[split]["metrics"]["rsi|off"]["total_return"],
                            abs_tol=1e-7)
    saved["validation"]["metrics"]["rsi|on"]["total_return"] += 0.01      # a saved result that does not match
    with pytest.raises(C.CurveMismatch):
        C.reproduce(CFG, saved, require_freeze=False)


# ------------------------------------------------------------------ freeze #3 comparison + notes
def _p4_json(path, pct):
    path.write_text(json.dumps({p: {"metrics": {"combined|on": {"total_return": 0.4}},
                                    "random": {"combined": {"pct_total_return": pct, "pct_sharpe": pct,
                                                            "strategy_trades": 12}}} for p in F.PERIODS}))


def _p5_json(path, pct, tr=0.3):
    path.write_text(json.dumps({"results": [{"ticker": "AAA", "period": "validation", "systems": {
        "momentum|off": {"total_return": tr, "pct_total_return": pct, "pct_sharpe": pct, "n_trades": 1},
        "rsi|off": {"total_return": 0.1, "pct_total_return": 20.0, "pct_sharpe": 20.0, "n_trades": 9}}}]}))


def test_percentile_comparison(tmp_path):
    _p4_json(tmp_path / "o4.json", 50.0)
    _p4_json(tmp_path / "n4.json", 50.0)
    _p5_json(tmp_path / "o5.json", 0.0)
    _p5_json(tmp_path / "n5.json", 50.0)
    c = PC.compare(tmp_path / "o4.json", tmp_path / "n4.json", tmp_path / "o5.json", tmp_path / "n5.json")
    assert c["summary"]["changed"] == 1 and c["summary"]["max_abs_change"] == 50.0 and not c["main_result_differences"]
    md = PC.markdown(c)
    assert "momentum" in md and "no longer a clean check" in md and DISCLAIMER[:40] in md
    _p5_json(tmp_path / "n5.json", 50.0, tr=0.31)                          # a main result moved: must be reported
    assert PC.compare(tmp_path / "o4.json", tmp_path / "n4.json", tmp_path / "o5.json",
                      tmp_path / "n5.json")["main_result_differences"]


def test_freeze3_note_once_and_in_place(tmp_path):
    md = tmp_path / "r.md"
    md.write_text("# T\n\n## Did anything beat buy-and-hold GOOG after costs?\n\nno\n")
    marker = "## Did anything beat buy-and-hold GOOG after costs?"
    assert append_freeze3_note(md, marker) and not append_freeze3_note(md, marker)
    t = md.read_text()
    assert t.count(FREEZE3_HEADER) == 1 and t.index(FREEZE3_HEADER) < t.index(marker)
    assert "no longer a clean check" in t and "0 calls" in t


def test_freeze_log_has_freeze3_with_the_written_reason():
    from src.backtest.freeze import load_freeze_log, verify_freeze
    log = load_freeze_log()
    assert len(log) >= 3 and "Freeze #3" in log[2]["reason"] and "No strategy, decision-policy, risk or cost change" in log[2]["reason"]
    assert log[2]["config_hash"] == log[1]["config_hash"]                  # config values unchanged by freeze #3
    assert verify_freeze()["ok"] and not (PROJECT_ROOT / "metadata" / "locked_test_log.json").exists()


# ------------------------------------------------------------------ dashboard pages
def _page(name, monkeypatch, tmp_path, real=False, audit_copy=None):
    """Open a page and sign in (every page requires sign-in since the dashboard-auth change).
    Real-output runs read a copy of the real audit log, so test sign-ins never reach the real one."""
    from streamlit.testing.v1 import AppTest
    setup_users(tmp_path, monkeypatch)
    if not real:
        for k, v in {"ONYX_REPORTS": tmp_path / "reports", "ONYX_PAPER_DB": tmp_path / "p.sqlite",
                     "ONYX_AUDIT_DB": tmp_path / "a.sqlite"}.items():
            monkeypatch.setenv(k, str(v))
    else:
        use_audit(monkeypatch, audit_copy if audit_copy is not None else tmp_path / "a.sqlite")
    return signed_in(AppTest.from_file(str(PROJECT_ROOT / "src" / "dashboard" / "views" / f"{name}.py"),
                                       default_timeout=240))


def _disclaimer_top_and_bottom(at):
    top = any(DISCLAIMER in m.value for m in at.markdown)
    main = at.main.caption                         # the sidebar holds the "Signed in as" caption
    bottom = bool(main) and main[-1].value == DISCLAIMER
    return top and bottom


@pytest.mark.parametrize("name", PAGES)
def test_every_page_renders_with_disclaimer_on_empty_outputs(name, monkeypatch, tmp_path):
    at = _page(name, monkeypatch, tmp_path)
    assert not at.exception, [e.value for e in at.exception]
    assert _disclaimer_top_and_bottom(at)
    assert any("ONYX MERIDIAN" in t.value for t in at.title)


@pytest.mark.parametrize("name", PAGES)
def test_every_page_renders_on_real_outputs(name, monkeypatch, tmp_path, real_audit_copy):
    at = _page(name, monkeypatch, tmp_path, real=True, audit_copy=real_audit_copy)
    assert not at.exception, [e.value for e in at.exception]
    assert _disclaimer_top_and_bottom(at)


def test_navigation_entry_lists_seven_pages(monkeypatch, tmp_path):
    from streamlit.testing.v1 import AppTest
    setup_users(tmp_path, monkeypatch)
    use_audit(monkeypatch, tmp_path / "a.sqlite")
    at = signed_in(AppTest.from_file(str(PROJECT_ROOT / "src" / "dashboard" / "app.py"), default_timeout=240))
    assert not at.exception and not at.error
    src = (PROJECT_ROOT / "src" / "dashboard" / "app.py").read_text()
    for title in ("Data Quality", "Strategy Signals", "Backtest Results", "Risk Status", "AI Analysis",
                  "Paper Trading", "Audit Log"):
        assert f'"{title}"' in src


def _signal_page_max_date(monkeypatch, tmp_path):
    import streamlit as st
    st.cache_data.clear()
    at = _page("strategy_signals", monkeypatch, tmp_path, real=True)
    charts = at.get("plotly_chart")
    if not charts:
        pytest.skip("processed data not available in this checkout")
    xs = []
    for ch in charts:
        spec = json.loads(ch.proto.spec)
        for tr in spec["data"]:
            xs += [pd.Timestamp(x) for x in (tr.get("x") or []) if isinstance(x, str) and x[:2] in ("19", "20")]
    return max(xs)


def test_signals_page_never_shows_locked_period(monkeypatch, tmp_path):
    assert _signal_page_max_date(monkeypatch, tmp_path) <= VAL_END


def test_breakage_signals_page_reading_past_validation_is_caught(monkeypatch, tmp_path):
    """Breakage: if the page read the full history, locked-period dates would appear; the test must fail.

    Since the 2026-12-03 locked-data guard there are two layers: ``history_through`` on the page and
    ``load_processed`` itself (rows through the validation end only). Breaking only the page's cut
    must still leave the page clean; breaking both must be caught."""
    import pandas as pd
    import streamlit as st

    from src.data import pipeline, splits
    monkeypatch.setattr(splits, "history_through", lambda df, cfg, split: df.copy())
    st.cache_data.clear()
    test_signals_page_never_shows_locked_period(monkeypatch, tmp_path)        # the guard alone holds
    monkeypatch.setattr(pipeline, "load_processed",
                        lambda cfg, t, **kw: pd.read_parquet(pipeline.processed_path(cfg, t)))
    st.cache_data.clear()
    with pytest.raises(AssertionError):
        test_signals_page_never_shows_locked_period(monkeypatch, tmp_path)
    st.cache_data.clear()


def test_breakage_page_without_footer_disclaimer_is_caught(monkeypatch, tmp_path):
    """Breakage: a page that loses its bottom disclaimer must fail the disclaimer test."""
    from src.dashboard import common
    monkeypatch.setattr(common, "footer", lambda: None)
    with pytest.raises(AssertionError):
        test_every_page_renders_with_disclaimer_on_empty_outputs("risk_status", monkeypatch, tmp_path)


# ------------------------------------------------------------------ README
def test_readme_states_the_required_facts():
    r = (PROJECT_ROOT / "README.md").read_text()
    assert DISCLAIMER in r
    for must in ("No strategy has shown an edge so far", "The locked out-of-sample test has not been run",
                 "Nothing here is investment advice", "## Setup", "## How to run each phase",
                 "## How to read the results", "## Limitations", "streamlit run src/dashboard/app.py",
                 "python main.py serve", "## Dashboard sign-in", "HTTPS through a reverse proxy",
                 "python main.py report", "no broker connection"):
        assert must in r, must


def test_no_legacy_pages_folder_next_to_app():
    # A folder named "pages" beside app.py makes Streamlit list raw file names in the sidebar
    # instead of the seven st.navigation titles (seen in the Phase 8 screenshots).
    assert not (PROJECT_ROOT / "src" / "dashboard" / "pages").exists()
    assert (PROJECT_ROOT / "src" / "dashboard" / "views").is_dir()
