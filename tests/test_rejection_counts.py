"""Audit fix M1: rejection counts separate audit rows, unique rejected trade intents and breaker
trips, and use only the latest COMPLETED run."""

from __future__ import annotations

import pandas as pd

from src.logging_utils import rejection_counts as rc
from src.logging_utils.audit_log import AuditLog, new_run_id


def _rows(dates, rule="drawdown_breaker", system="combined", breaker="on", ticker="GOOG"):
    return [{"run_id": "r", "system": system, "breaker": breaker, "period": "development", "window": "w",
             "ticker": ticker, "side": "BUY", "rule": rule, "decision_date": d} for d in dates]


def test_consecutive_sessions_are_one_intent_across_weekends_and_holidays():
    # Thu 2020-07-02 -> Mon 2020-07-06 is consecutive on XNYS (Fri 07-03 holiday, weekend)
    df = pd.DataFrame(_rows(["2020-06-30", "2020-07-01", "2020-07-02", "2020-07-06", "2020-07-07"]))
    assert rc.intent_ids(df).nunique() == 1


def test_a_skipped_session_starts_a_new_intent():
    df = pd.DataFrame(_rows(["2020-07-01", "2020-07-02", "2020-07-07", "2020-07-08"]))   # 07-06 missing
    assert rc.intent_ids(df).nunique() == 2


def test_attribution_keys_separate_intents():
    df = pd.DataFrame(_rows(["2020-07-01", "2020-07-02"]) + _rows(["2020-07-01", "2020-07-02"], breaker="off")
                      + _rows(["2020-07-01"], system="rsi") + _rows(["2020-07-02"], rule="stop_loss_reentry")
                      + _rows(["2020-07-01"], ticker="SPY"))
    assert rc.intent_ids(df).nunique() == 5


def test_summary_rows_intents_and_trips():
    rej = pd.DataFrame(_rows(pd.bdate_range("2021-03-01", periods=10).strftime("%Y-%m-%d"))
                       + _rows(["2021-05-03", "2021-06-01"], rule="stop_loss_reentry"))
    ev = pd.DataFrame([{"event": "drawdown_breaker_tripped"}, {"event": "stop_loss_triggered"}])
    s = rc.summarize(rej, ev).set_index("rule")
    assert s.loc["drawdown_breaker", "rows"] == 10 and s.loc["drawdown_breaker", "intents"] == 1
    assert s.loc["drawdown_breaker", "breaker_trips"] == 1
    assert s.loc["stop_loss_reentry", "rows"] == 2 and s.loc["stop_loss_reentry", "intents"] == 2
    assert rc.totals(rej, ev) == {"rows": 12, "intents": 3, "breaker_trips": 1}
    assert rc.totals(pd.DataFrame()) == {"rows": 0, "intents": 0, "breaker_trips": 0}


def _write(path, prefix, n, close):
    log = AuditLog(path, run_id=new_run_id(prefix))
    for d in pd.bdate_range("2021-03-01", periods=n):
        log.log_rejection(decision_date=d, ticker="GOOG", side="BUY", quantity=1, reference_price=1.0,
                          source="signal", rule="drawdown_breaker", all_rules=["drawdown_breaker"], values={},
                          message="m")
    if close:
        log.close()
    return log.run_id


def test_latest_completed_run_only(tmp_path):
    path = tmp_path / "a.sqlite"
    first = _write(path, "phase5", 3, close=True)
    second = _write(path, "phase5", 5, close=True)
    _write(path, "phase5", 50, close=False)                     # aborted, newer: never counted
    rid, rej, _ = rc.latest_completed(AuditLog(path, track_run=False), "phase5_")
    assert rid == second != first and len(rej) == 5 and set(rej["run_id"]) == {second}
    assert rc.latest_completed(AuditLog(path, track_run=False), "phase4_")[0] is None


def test_phase5_report_shows_the_three_counts(tmp_path):
    from tests.test_attribution import CFG, _fake_loader, run, synthetic
    frames = {t: synthetic(t) for t in ("AAA", "^IRX")}
    out = run(CFG, tmp_path, seeds=0, procs=1, dev_start=pd.Timestamp("2005-08-18"), goog_phase4_random=None,
              tickers=["AAA"], loader=_fake_loader(frames), require_freeze=False, log=lambda *a: None)
    c = out["meta"]["rejection_counts"]
    assert c["rows"] == out["meta"]["rejections_total"] and c["intents"] <= c["rows"]
    assert f"{c['rows']:,} audit rows, {c['intents']:,} unique rejected trade intents" in out["report"]
    from src.multiticker.phase5 import rerender
    again = rerender(tmp_path)
    assert again["meta"]["rejection_counts"] == c and "unique rejected trade intents" in again["report"]
