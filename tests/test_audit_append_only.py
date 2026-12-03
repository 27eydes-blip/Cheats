"""Audit fixes M5, H2 (part A), L2, L3: the audit log is append-only in the database, every row
carries attribution columns, runs link to their parent command, and run ids are unique."""

from __future__ import annotations

import sqlite3

import pytest

from src.logging_utils import audit_log as al
from src.logging_utils.audit_log import CONTEXT_COLS, NA, TABLES, AuditLog, new_run_id, set_parent_run


@pytest.fixture(autouse=True)
def _no_parent():
    set_parent_run(None)
    yield
    set_parent_run(None)


def _fill(log: AuditLog) -> None:
    log.log_rejection(decision_date="2020-01-02", ticker="GOOG", side="BUY", quantity=1, reference_price=1.0,
                      source="signal", rule="stop_loss_reentry", all_rules=["stop_loss_reentry"], values={},
                      message="m")
    log.log_event(event_date="2020-01-02", ticker="GOOG", event="e", values={}, message="m")
    log.log_ai_call(purpose="p", status="ok", detail=None, prompt="x", response_text=None, parsed=None,
                    model_requested=None, model_served=None, request_id=None, usage=None, stop_reason=None)
    log.log_signal(session_date="2020-01-02", ticker="GOOG", strategy="s", signal=1, strength=0.5, reason=None)
    log.log_decision(session_date="2020-01-02", ticker="GOOG", system="combined", action="buy", outcome="o",
                     reason=None, values={})
    log.log_order_event(order_id=1, session_date="2020-01-02", ticker="GOOG", side="BUY", quantity=1,
                        status="s", actor="a", values={}, message="m")
    log.log_control(event="e", actor="a", values={}, message="m")
    log.log_config_snapshot(config_hash="h", config={}, operations_hash=None, operations=None, code_version=None)
    log.log_run(command="c", event="start", status=None, config_hash=None, operations_hash=None, freezes=None,
                locked_calls=None, code_version=None, detail={})


def test_update_and_delete_are_refused_on_every_table(tmp_path):
    path = tmp_path / "a.sqlite"
    log = AuditLog(path, run_id=new_run_id("t"))
    _fill(log)
    log.close()
    con = sqlite3.connect(path)
    for t in TABLES:
        assert con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] >= 1, t
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            con.execute(f"UPDATE {t} SET run_id = 'tampered'")
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            con.execute(f"DELETE FROM {t}")
    con.rollback()
    assert con.execute("SELECT COUNT(*) FROM rejections WHERE run_id = 'tampered'").fetchone()[0] == 0
    names = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'trigger'")}
    assert names == {f"{t}_append_only_{op}" for t in TABLES for op in ("update", "delete")}


def test_existing_database_is_migrated_and_protected(tmp_path):
    """An audit log created before the fix gains the new columns and the triggers on open."""
    path = tmp_path / "old.sqlite"
    con = sqlite3.connect(path)
    con.executescript(al._SCHEMA)
    con.execute("INSERT INTO rejections (logged_at_utc, run_id, decision_date, rule, all_rules, rule_values, "
                "message) VALUES ('t', 'old', '2020-01-02', 'r', '[]', '{}', 'm')")
    con.commit()
    con.close()
    AuditLog(path).close()
    con = sqlite3.connect(path)
    cols = {r[1] for r in con.execute("PRAGMA table_info(rejections)")}
    assert set(CONTEXT_COLS) <= cols
    assert con.execute("SELECT system FROM rejections").fetchone()[0] is None   # old rows: unknown, not invented
    with pytest.raises(sqlite3.DatabaseError, match="append-only"):
        con.execute("DELETE FROM rejections")


def test_every_row_carries_attribution(tmp_path):
    log = AuditLog(tmp_path / "a.sqlite", run_id=new_run_id("t"))
    _fill(log)
    with log.context(system="combined", breaker=False, period="validation", window="2017-12-28..2022-06-10"):
        log.log_rejection(decision_date="2020-01-03", ticker="GOOG", side="BUY", quantity=1, reference_price=1.0,
                          source="signal", rule="drawdown_breaker", all_rules=["drawdown_breaker"], values={},
                          message="m")
        log.log_signals_bulk([{"session_date": "2020-01-03", "ticker": "GOOG", "strategy": "s", "signal": 1,
                               "strength": 0.1}])
    for t in TABLES:
        df = log.table(t)
        assert df[list(CONTEXT_COLS)].notna().all().all(), t
    rej = log.table("rejections").iloc[-1]
    assert (rej["system"], rej["breaker"], rej["period"], rej["window"]) == (
        "combined", "off", "validation", "2017-12-28..2022-06-10")
    assert log.table("rejections").iloc[0]["system"] == NA            # context restored after the block
    assert log.table("signals").iloc[-1]["period"] == "validation"
    with pytest.raises(ValueError):
        log.set_context(colour="red")
    log.close()


def test_runs_link_to_parent_and_record_completion(tmp_path):
    path = tmp_path / "a.sqlite"
    parent = new_run_id("cli_backtest")
    set_parent_run(parent)
    cli = AuditLog(path, run_id=parent)
    cli.log_run(command="backtest", event="start", status=None, config_hash=None, operations_hash=None,
                freezes=None, locked_calls=None, code_version=None, detail={})
    child = AuditLog(path, run_id=new_run_id("phase4"))
    _fill(child)
    child.close()
    aborted = AuditLog(path, run_id=new_run_id("phase4"))
    aborted.log_event(event_date="2020-01-02", ticker="GOOG", event="e", values={}, message="m")   # never closed
    cli.log_run(command="backtest", event="end", status="ok", config_hash=None, operations_hash=None,
                freezes=None, locked_calls=None, code_version=None, detail={})
    st = cli.runs_status().set_index("run_id")
    assert st.loc[child.run_id, "status"] == "completed"
    assert st.loc[child.run_id, "parent_run_id"] == parent
    assert st.loc[aborted.run_id, "status"] == "incomplete"
    assert st.loc[parent, "status"] == "ok"
    assert child.run_id in cli.completed_runs("phase4") and aborted.run_id not in cli.completed_runs("phase4")
    assert set(cli.table("rejections")["parent_run_id"]) == {parent}
    assert set(cli.table("runs").query("run_id == @parent")["parent_run_id"]) == {NA}


def test_reader_does_not_register_a_run(tmp_path):
    log = AuditLog(tmp_path / "a.sqlite", run_id="dashboard", track_run=False)
    log.log_control(event="kill_switch_on", actor="a", values={}, message="m")
    log.close()
    assert AuditLog(tmp_path / "a.sqlite").count("runs") == 0


def test_run_ids_are_unique():
    ids = {new_run_id("phase5") for _ in range(2000)}
    assert len(ids) == 2000
    assert all(i.startswith("phase5_") for i in ids)
