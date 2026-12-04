"""Risk Status page: limits (frozen config), kill switches, paper risk state, rejections and events."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import pandas as pd  # noqa: E402
import streamlit as st  # noqa: E402

from src.dashboard.common import explain, footer, header  # noqa: E402
from src.logging_utils import rejection_counts as rc  # noqa: E402
from src.logging_utils.audit_log import AuditLog  # noqa: E402
from src.paper.store import PaperStore  # noqa: E402

c = header("Risk Status", "The risk engine is independent of the strategies and can reject any trade. Limits below "
                          "are the pre-registered values in the frozen config.")
explain(
        'The **risk engine** sits between the strategies and any trade and can refuse it: stop-loss, daily-loss halt, 25% drawdown breaker, kill switch.',
        '**Rejection counts**: *rows* are raw log lines, *intents* are distinct trades refused (a refusal repeated over consecutive days counts once), *trips* are breaker activations.',
        'The kill switch stops new orders immediately; forced exits that close a losing position still go through.')
r = c.cfg["risk"]
a, b, cc, d = st.columns(4)
a.metric("Max position", f"{r['max_position_pct']:.0%}")
b.metric("Stop-loss", f"{r['stop_loss_pct']:.0%}")
cc.metric("Daily-loss halt", f"{r['max_daily_loss_pct']:.0%}")
d.metric("Drawdown breaker", f"{r['max_drawdown_pct']:.0%}")
st.dataframe(pd.DataFrame([{"limit": k, "value": str(v)} for k, v in sorted(r.items())]), width="stretch", hide_index=True)

audit = AuditLog(c.audit_db, run_id="dashboard", track_run=False)
store = PaperStore(c.paper_db, audit, c.cfg["backtest"]["initial_capital"])
k = store.kill_switch()
cfg_kill = bool(c.cfg["paper"]["kill_switch"] or r["kill_switch"])
st.subheader("Kill switches")
x, y = st.columns(2)
x.metric("Config kill switch", "ON" if cfg_kill else "OFF")
y.metric("Dashboard / CLI kill switch", "ON" if k["on"] else "OFF")
if k["on"]:
    st.error(f"Kill switch ON since {k['updated_at_utc']} by {k['actor']}: {k['reason']}")

st.subheader("Paper account risk state")
acc = store.account()
state = json.loads(acc["risk_state"]) if acc["risk_state"] else None
if not state:
    st.write("No paper session processed yet: peak equity, breaker and halts start with the first session after "
             "2026-12-01.")
else:
    p, q, s = st.columns(3)
    p.metric("Peak equity", f"{state['peak_equity']:,.0f}" if state["peak_equity"] else "n/a")
    q.metric("Drawdown breaker", "TRIPPED " + str(state["breaker_trip_date"]) if state["breaker_tripped"] else "armed")
    s.metric("Last marked", state["last_mark_date"] or "n/a")

st.subheader("Rejections by rule (latest completed run)")
st.caption("Rows: one per refused trade per session. Unique intents: a refusal of the same trade idea on consecutive "
           "sessions counts once (a tripped breaker stays tripped and refuses the same entry signal every day). "
           "Breaker trips: drawdown-breaker trips. Only completed runs are counted; an aborted or repeated run is "
           "never mixed in.")
shown = False
for label, prefix in (("Phase 5 multi-ticker", "phase5_"), ("Phase 4 GOOG", "phase4_2"),
                      ("Paper trading", "paper_run")):
    rid, rej, ev = rc.latest_completed(audit, prefix)
    if rid is None:
        continue
    shown = True
    st.markdown(f"**{label}** (run `{rid}`)")
    st.dataframe(rc.summarize(rej, ev), width="stretch", hide_index=True)
if not shown:
    st.info("No completed run has been recorded yet. Runs made before the 2026-12-03 audit fixes have no "
            "completion record, so their rows are not counted here.")
with st.expander("All audit rows, every run (raw row counts)"):
    st.dataframe(audit.group_counts("rejections", "rule"), width="stretch", hide_index=True)
    st.caption(f"{audit.count('rejections'):,} rejection rows in total, including repeated daily refusals and "
               "runs that were repeated or aborted. Every row carries the rule that triggered it.")
st.subheader("Latest risk events")
st.dataframe(audit.recent("risk_events", 100)[["event_date", "ticker", "event", "message", "run_id", "logged_at_utc"]],
             width="stretch", hide_index=True)
footer()
