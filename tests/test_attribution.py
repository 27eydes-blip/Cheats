"""Audit fixes H2 (part A), M6 (part A) and L4: Phase 5 and paper audit rows carry system, breaker,
period and window; Phase 5 keeps every rule, the rule values and the reference price; results and
registry entries carry a provenance stamp; the paper kill-switch event is not repeated."""

from __future__ import annotations

import json

import pandas as pd
import pytest

from src.config import load_config
from src.engine.decision_policy import DecisionPolicy
from src.engine.signal_engine import run_signal_engine
from src.logging_utils.audit_log import NA, AuditLog
from src.multiticker import runner
from src.multiticker.phase5 import run
from src.strategies.registry import build_all
from tests.test_multiticker import _fake_loader
from tests.test_phase4_smoke import synthetic

CFG = load_config()


@pytest.fixture(scope="module")
def phase5(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("p5")
    frames = {t: synthetic(t) for t in ("AAA", "^IRX")}
    out = run(CFG, tmp, seeds=0, procs=1, dev_start=pd.Timestamp("2005-08-18"), goog_phase4_random=None,
              tickers=["AAA"], loader=_fake_loader(frames), require_freeze=False,
              audit_path=tmp / "a.sqlite", registry_path=tmp / "reg.json", log=lambda *a: None)
    return tmp, frames, out


def test_collector_records_without_changing_the_run(phase5):
    _, frames, _ = phase5
    bars, rf = _fake_loader(frames)(CFG, "AAA", "development")
    sig = run_signal_engine(bars, build_all(CFG))
    cond = DecisionPolicy(CFG).evaluate(sig)
    a, b = pd.Timestamp("2005-08-18"), pd.Timestamp("2017-12-27")
    col = runner.AuditCollector()
    plain = runner.run_system(bars, sig, cond, CFG, "combined", True, a, b, "AAA", rf)
    logged = runner.run_system(bars, sig, cond, CFG, "combined", True, a, b, "AAA", rf, audit=col)
    pd.testing.assert_series_equal(plain.equity, logged.equity)
    pd.testing.assert_frame_equal(plain.trades, logged.trades)
    rejected = (~plain.decisions["approved"]).sum() if not plain.decisions.empty else 0
    assert len(col.rejections) == rejected
    assert len(col.events) == len(plain.risk_events)


def test_phase5_audit_rows_are_attributed_and_complete(phase5):
    tmp, _, out = phase5
    log = AuditLog(tmp / "a.sqlite")
    rej, ev = log.table("rejections"), log.table("risk_events")
    assert len(rej) == out["meta"]["rejections_total"] > 0
    for df in (rej, ev):
        assert not df.empty
        assert set(df["system"]) <= set(runner.system_names())
        assert set(df["breaker"]) <= {"on", "off"}
        assert set(df["period"]) <= {"development", "validation"}
        assert (df[["system", "breaker", "period", "window"]] != NA).all().all()
    win = {r["period"]: f"{r['start']}..{r['end']}" for r in out["results"]}
    assert all(w == win[p] for p, w in zip(rej["period"], rej["window"]))
    assert rej["all_rules"].map(lambda s: len(json.loads(s)) >= 1).all()
    assert rej["reference_price"].notna().all()
    assert set(rej["source"]) <= {"signal", "stop_loss", "drawdown_breaker"}
    st = log.runs_status()
    assert st["status"].tolist() == ["completed"] and st["run_id"].iloc[0] == out["meta"]["provenance"]["audit_run_id"]


def test_phase5_results_and_registry_carry_provenance(phase5):
    tmp, _, out = phase5
    saved = json.loads((tmp / "phase5_results.json").read_text())["meta"]["provenance"]
    reg = json.loads((tmp / "reg.json").read_text())[-1]["provenance"]
    for p in (saved, reg):
        assert len(p["git_commit"]) == 40 and p["freeze_number"] >= 3
        assert p["freeze_code_hash"] and p["config_hash"] and p["audit_run_id"].startswith("phase5_")
        assert set(p["data_sha256"]) == {"AAA", "^IRX"}


def test_paper_rows_are_attributed_and_kill_event_not_repeated(tmp_path):
    from tests.test_paper import P, make
    r, store, audit = make(tmp_path, kill=True)
    r.run(until=P[4])
    sig = audit.table("signals")
    assert set(sig["system"]) == {r.system} and set(sig["period"]) == {"paper"} and set(sig["breaker"]) == {"on"}
    assert set(sig["window"]) == {str(d.date()) for d in P[:5]}
    kills = audit.table("risk_events").query("event == 'kill_switch_activated'")
    assert len(kills) == 1 and kills["window"].iloc[0] == str(P[0].date())
