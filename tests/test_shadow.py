"""Shadow positions (Live page), the Refresh now button and the optional daily schedule.

The shadow book must: start only after the locked test end, take its first decision at the close
of the first paper-era session, never look ahead, never place or record an order, and say
plainly that it is hypothetical. Each guarantee has a deliberate breakage the same check catches.
"""

from __future__ import annotations

import inspect
import subprocess
import xml.dom.minidom
from datetime import datetime, timezone
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest
import streamlit as st

import src.shadow.engine as E
from src.auth import actions as A
from src.auth.session import NotAuthorized, start
from src.config import PROJECT_ROOT, load_config
from src.data.calendar import trading_sessions
from src.engine.decision_policy import DecisionPolicy
from src.logging_utils.audit_log import AuditLog
from src.operations import load_operations
from src.paper.store import PaperStore
from src.scheduling import daily as D
from tests.dashboard_auth import setup_users, sign_in, store

CFG = load_operations(load_config())
LOCKED_END = pd.Timestamp(CFG["splits"]["boundaries"]["locked_test_end"])


def world(end: str = "2027-04-30", seed: int = 3) -> tuple[pd.DataFrame, pd.Series]:
    idx = trading_sessions(pd.Timestamp("2021-01-04"), pd.Timestamp(end))
    rng = np.random.default_rng(seed)
    c = 100 * np.exp(np.cumsum(rng.normal(0.0004, 0.016, len(idx))))
    o = c * (1 + rng.normal(0, 0.003, len(idx)))
    bars = pd.DataFrame({"open": o, "high": np.maximum(o, c) * 1.005, "low": np.minimum(o, c) * 0.995, "close": c,
                         "volume": rng.uniform(1e6, 3e6, len(idx))}, index=idx)
    return bars, pd.Series(4.0, index=idx)


BARS, IRX = world()


def book(bars=BARS, irx=IRX):
    return E.shadow_book(CFG, loader=lambda cfg, t: (bars, irx))


def always_enter(monkeypatch):
    real = DecisionPolicy.evaluate

    def ev(self, signals):
        c = real(self, signals)
        c["entry_condition"], c["exit_condition"] = True, False
        return c
    monkeypatch.setattr(DecisionPolicy, "evaluate", ev)


# ============================================================ paper era only
def era_violations() -> list[str]:
    out = []
    b = book()
    first, second = b.sessions[0], b.sessions[1]
    if first <= LOCKED_END or b.equity.index[0] != first:
        out.append("shadow book starts on or before the locked test end")
    if len(b.fills) and pd.Timestamp(b.fills["date"].iloc[0]) < second:
        out.append(f"first fill {b.fills['date'].iloc[0]} before the second paper session {second.date()}")
    if b.decisions is not None and len(b.decisions) and (pd.to_datetime(b.decisions["date"]) <= LOCKED_END).any():
        out.append("a decision was taken on or before the locked test end")
    return out


def test_first_decision_is_at_the_close_of_the_first_paper_session(monkeypatch):
    always_enter(monkeypatch)                                    # the system wants to buy every day
    assert era_violations() == []
    b = book()
    assert pd.Timestamp(b.fills["date"].iloc[0]) == b.sessions[1]          # decided at session 1 close


def test_breakage_deciding_on_the_locked_end_close_is_caught(monkeypatch):
    always_enter(monkeypatch)
    monkeypatch.setattr(E, "paper_era_only", lambda flags, locked_end: flags.astype(bool))
    assert era_violations()


def test_not_started_until_a_session_after_the_locked_end():
    b = book(BARS.loc[:LOCKED_END], IRX.loc[:LOCKED_END])
    assert not b.started and b.summary() == {"started": False, "data_through": str(LOCKED_END.date())}


# ============================================================ no look-ahead
def lookahead_violations(cuts: int = 6) -> list[str]:
    """Recompute the book on data cut at t; everything up to t must match the full run. Cut dates
    include every fill day and the day after, so real trades are compared."""
    out = []
    full = book()
    rng = np.random.default_rng(0)
    fill_days = [pd.Timestamp(d) for d in full.fills["date"]] if len(full.fills) else []
    nxt = [full.sessions[full.sessions.index(d) + 1] for d in fill_days if full.sessions.index(d) + 1 < len(full.sessions)]
    pts = {pd.Timestamp(t) for t in rng.choice(full.sessions[2:-2], cuts, replace=False)} | set(fill_days) | set(nxt)
    compared = 0
    for t in sorted(pts):
        part = book(BARS.loc[:t], IRX.loc[:t])
        f_full = full.fills[pd.to_datetime(full.fills["date"]) <= t].reset_index(drop=True)
        f_part = part.fills.reset_index(drop=True) if len(part.fills) else part.fills
        if f_full.empty and f_part.empty:
            pass
        else:
            compared += len(f_full)
            try:
                pd.testing.assert_frame_equal(f_part, f_full, check_dtype=False)
            except AssertionError as e:
                out.append(f"{t.date()}: fills differ ({str(e).splitlines()[0]})")
        if not part.conditions.loc[:t].equals(full.conditions.loc[:t]):
            out.append(f"{t.date()}: buy/exit conditions up to {t.date()} differ")
        if not part.equity.loc[:t].iloc[:-1].equals(full.equity.loc[:t].iloc[:-1]):
            out.append(f"{t.date()}: equity before {t.date()} differs")
    if compared < 4:
        out.append(f"check compared only {compared} fills")
    return out


def test_shadow_book_never_looks_ahead():
    assert book().fills is not None and len(book().fills) >= 2           # the check exercises real trading
    assert lookahead_violations() == []


def test_breakage_signals_from_tomorrow_are_caught(monkeypatch):
    real = E.run_signal_engine

    def leaky(bars, strategies):
        s = real(bars, strategies)
        cols = [c for c in ("signal", "target_position", "strength") if c in s]
        s[cols] = s.groupby("strategy")[cols].shift(-1).fillna(0)          # tomorrow's view, today
        return s
    monkeypatch.setattr(E, "run_signal_engine", leaky)
    assert lookahead_violations()


# ============================================================ never trades
def test_shadow_book_places_and_records_nothing(tmp_path):
    p = PaperStore(tmp_path / "paper.sqlite", AuditLog(tmp_path / "a.sqlite", track_run=False), 1e5)
    before = (p.account(), p.orders(), p.positions(), p.sessions().to_dict() if hasattr(p.sessions(), "to_dict") else p.sessions())
    b = book()
    assert b.started and b.fills is not None
    after = (p.account(), p.orders(), p.positions(), p.sessions().to_dict() if hasattr(p.sessions(), "to_dict") else p.sessions())
    assert before == after
    src = inspect.getsource(E)
    for banned in ("PaperStore", "PaperBroker", "add_order", "save_session", "save_portfolio", "include_locked=True"):
        assert banned not in src, banned
    assert "default_loader" in src                       # warm-up only through the audited paper loader


def test_shadow_book_matches_buy_and_hold_benchmark_window():
    b = book()
    assert b.equity.index.equals(b.buy_hold.index) and b.equity.index[0] == b.sessions[0]
    assert b.equity.iloc[0] == pytest.approx(b.capital, rel=1e-3)


# ============================================================ the Live page
@pytest.fixture
def live_page(tmp_path, monkeypatch):
    from streamlit.testing.v1 import AppTest
    setup_users(tmp_path, monkeypatch)
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    monkeypatch.setenv("ONYX_PAPER_DB", str(tmp_path / "paper.sqlite"))
    monkeypatch.setattr(E, "_paper_loader", lambda cfg, t: (BARS, IRX))
    st.cache_data.clear()
    yield lambda user: sign_in(AppTest.from_file(str(PROJECT_ROOT / "src/dashboard/views/live.py"),
                                                 default_timeout=120).run(), user)
    st.cache_data.clear()


def test_live_page_shows_the_shadow_book_and_says_it_is_not_traded(live_page):
    at = live_page("viewer")
    assert not at.exception
    text = " ".join(m.value for m in at.markdown)
    assert "SHADOW - hypothetical, not traded" in text and "places no orders" in text
    labels = {m.label for m in at.metric}
    assert {"Shadow position", "Shadow value", "Next open"} <= labels
    assert at.get("plotly_chart") and at.dataframe
    assert "refresh_now" not in {b.key for b in at.button}                  # viewers: no refresh button
    assert any("Operators can press Refresh now" in c.value for c in at.caption)


def test_live_page_operator_sees_refresh(live_page):
    at = live_page("op")
    assert "refresh_now" in {b.key for b in at.button}


def test_live_page_before_the_first_paper_session(tmp_path, monkeypatch):
    from streamlit.testing.v1 import AppTest
    setup_users(tmp_path, monkeypatch)
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    monkeypatch.setattr(E, "_paper_loader", lambda cfg, t: (BARS.loc[:LOCKED_END], IRX.loc[:LOCKED_END]))
    st.cache_data.clear()
    at = sign_in(AppTest.from_file(str(PROJECT_ROOT / "src/dashboard/views/live.py"), default_timeout=120).run())
    st.cache_data.clear()
    assert any("No trading session after 2026-12-01" in i.value for i in at.info) and not at.metric


# ============================================================ Refresh now (operator only, server-side)
def refresh_violations() -> list[str]:
    out, calls = [], []
    fake = lambda cmd, **kw: calls.append(cmd) or SimpleNamespace(returncode=0, stdout="ok", stderr="")  # noqa: E731
    s = store()
    for label, sess in (("viewer", start("viewer", "viewer")), ("no session", None),
                        ("forged role", start("viewer", "operator"))):
        try:
            A.refresh_data(s, sess, run=fake)
            out.append(f"{label}: allowed")
        except NotAuthorized:
            pass
        except Exception as e:  # noqa: BLE001
            out.append(f"{label}: not refused by the check ({e})")
    if calls:
        out.append(f"refresh ran {len(calls)} time(s) for a refused user")
    _, res = A.refresh_data(s, start("op", "operator"), run=fake)
    if res["returncode"] != 0 or len(calls) != 1 or calls[0][-3:] != ["paper", "run", "--refresh"]:
        out.append(f"operator refresh did not run the paper refresh: {calls}")
    ev = s.audit.table("control_events")
    mine = ev[ev.event.isin(["dashboard_refresh_requested", "dashboard_refresh_finished"])]
    if set(mine.actor) != {"op"} or len(mine) != 2:
        out.append("refresh not logged with the user")
    return out


def test_refresh_is_operator_only_and_logged(tmp_path, monkeypatch):
    setup_users(tmp_path, monkeypatch)
    assert refresh_violations() == []


def test_breakage_refresh_without_role_check_is_caught(tmp_path, monkeypatch):
    setup_users(tmp_path, monkeypatch)
    monkeypatch.setattr(A, "authorize", lambda auth, sess, action, role="operator": sess)
    assert refresh_violations()


# ============================================================ daily schedule
def test_schedule_runs_after_the_close_every_day():
    h, m = D.local_time(now=datetime(2026, 12, 4, 12, tzinfo=timezone.utc))
    local = datetime(2026, 12, 4, h, m).astimezone()                 # this machine's zone
    assert local.astimezone(timezone.utc).hour == 23 and m == 0      # 23:00 UTC: after the 21:00 UTC close (winter)
    line = D.cron_line(h, m)
    assert line.startswith(f"{m} {h} * * * ") and line.endswith(D.TAG) and "paper run --refresh" in line
    x = xml.dom.minidom.parseString(D.plist(h, m))
    assert D.LABEL in x.toxml() and "--refresh" in x.toxml()


def test_schedule_install_and_remove_touch_only_their_own_cron_line():
    tab = ["MAILTO=me", "5 4 * * * /usr/bin/backup"]

    def run(cmd, input=None, **kw):
        if cmd == ["crontab", "-l"]:
            return SimpleNamespace(returncode=0, stdout="\n".join(tab) + "\n")
        if cmd == ["crontab", "-"]:
            tab[:] = [ln for ln in input.splitlines() if ln]
            return SimpleNamespace(returncode=0)
        raise AssertionError(cmd)
    D.install("Linux", run=run)
    D.install("Linux", run=run)                                         # idempotent
    assert sum(D.TAG in ln for ln in tab) == 1 and "5 4 * * * /usr/bin/backup" in tab
    assert "INSTALLED" in D.status("Linux", run=run)
    D.remove("Linux", run=run)
    assert tab == ["MAILTO=me", "5 4 * * * /usr/bin/backup"]
    assert "not installed" in D.status("Linux", run=run)


def test_schedule_refuses_windows_and_missing_cron():
    with pytest.raises(RuntimeError):
        D.install("Windows")

    def no_cron(cmd, **kw):
        raise FileNotFoundError("crontab")
    with pytest.raises(RuntimeError, match="cron is not available"):
        D.install("Linux", run=no_cron)


def test_mac_install_writes_a_launch_agent(tmp_path, monkeypatch):
    monkeypatch.setattr(D.Path, "home", lambda: tmp_path)
    calls = []
    D.install("Darwin", run=lambda cmd, **kw: calls.append(cmd) or SimpleNamespace(returncode=0))
    p = tmp_path / "Library" / "LaunchAgents" / f"{D.LABEL}.plist"
    assert p.exists() and ["launchctl", "load", "-w", str(p)] in calls
    assert "INSTALLED" in D.status("Darwin")
    D.remove("Darwin", run=lambda cmd, **kw: SimpleNamespace(returncode=0))
    assert not p.exists()


def test_nothing_is_scheduled_by_the_dashboard_itself():
    """Installing a schedule changes the user's computer: only the explicit CLI command does it."""
    for f in (PROJECT_ROOT / "src" / "dashboard").rglob("*.py"):
        assert "scheduling" not in f.read_text(), f
    assert subprocess.run  # (the CLI is `python main.py schedule install`)


# ============================================================ Overview page and explainers
def _page(name, tmp_path, monkeypatch, **env):
    from streamlit.testing.v1 import AppTest
    setup_users(tmp_path, monkeypatch)
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    monkeypatch.setenv("ONYX_PAPER_DB", str(tmp_path / "paper.sqlite"))
    for k, v in env.items():
        monkeypatch.setenv(k, str(v))
    monkeypatch.setattr(E, "_paper_loader", lambda cfg, t: (BARS, IRX))
    st.cache_data.clear()
    at = sign_in(AppTest.from_file(str(PROJECT_ROOT / f"src/dashboard/views/{name}.py"), default_timeout=240).run(),
                 "viewer")
    st.cache_data.clear()
    return at


def test_overview_states_the_answer_from_the_validation_record(tmp_path, monkeypatch):
    import json
    at = _page("overview", tmp_path, monkeypatch)
    assert not at.exception
    text = " ".join(m.value for m in at.markdown)
    assert "No strategy has shown an edge" in text and "Hypothetical, not traded" in text
    assert {"Frozen code", "Locked test", "Kill switch", "Paper mode"} <= {m.label for m in at.metric}
    fake = {"systems": {"combined": {"status": "passed", "evidence": {}}, "rsi": {"status": "failed", "evidence": {}}}}
    (tmp_path / "vs.json").write_text(json.dumps(fake))
    at = _page("overview", tmp_path, monkeypatch, ONYX_VALIDATION_STATUS=tmp_path / "vs.json")
    text = " ".join(m.value for m in at.markdown)
    assert "1 of 2" in text and "No strategy has shown an edge" not in text      # never a hard-coded verdict


@pytest.mark.parametrize("name", sorted(p.stem for p in (PROJECT_ROOT / "src/dashboard/views").glob("*.py")))
def test_every_page_has_a_plain_english_explainer(name, tmp_path, monkeypatch):
    at = _page(name, tmp_path, monkeypatch)
    assert not at.exception
    assert any(x.label == "What am I looking at?" for x in at.expander), name
