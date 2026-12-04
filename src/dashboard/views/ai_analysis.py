"""AI Analysis page: AI layer status, every logged AI call, stored summaries and reviews."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import streamlit as st  # noqa: E402

from src.dashboard.common import explain, footer, header  # noqa: E402
from src.logging_utils.audit_log import AuditLog  # noqa: E402
from src.paper.store import PaperStore  # noqa: E402

c = header("AI Analysis", "Claude writes research summaries from deterministic JSON. It can never place, approve or "
                          "size an order, and the trading path never reads its output.")
explain(
        'Claude can write plain-English summaries of results and daily signals. It can **never** place, approve or change a trade.',
        'It is **switched off**: no API key is set and no real call has been made.')
ai = c.cfg["ai"]
a, b, cc = st.columns(3)
a.metric("AI layer", "ON" if ai["enabled"] else "OFF")
b.metric("Model (requested)", ai["model"])
cc.metric("Effort", ai.get("effort", "medium"))
if not ai["enabled"]:
    st.info("The AI layer is OFF (client instruction). Everything else in the system works without it; any request "
            "is logged with status 'disabled' and the fallback text is shown.")
audit = AuditLog(c.audit_db, run_id="dashboard", track_run=False)
st.subheader("AI calls (audit log)")
calls = audit.recent("ai_calls", 200)
st.write(f"{audit.count('ai_calls'):,} calls logged.")
if not calls.empty:
    st.dataframe(audit.group_counts("ai_calls", "status"), width="stretch", hide_index=True)
    st.dataframe(calls[["purpose", "status", "detail", "logged_at_utc", "model_requested", "model_served",
                        "request_id", "stop_reason"]], width="stretch", hide_index=True)
store = PaperStore(c.paper_db, audit, c.cfg["backtest"]["initial_capital"])
st.subheader("Paper-session summaries")
s = store.ai_summaries()
if s.empty:
    st.write("None yet.")
else:
    st.dataframe(s, width="stretch", hide_index=True)
rev = c.json(c.reports / "phase6" / "ai_backtest_review.json")
st.subheader("Backtest review")
if rev:
    st.write(f"Status: **{rev['status']}** ({rev['detail']})")
    if rev.get("review"):
        st.write(rev["review"]["plain_english_review"])
    st.write(f"Deterministic verdict, systems that beat buy-and-hold: {rev['facts']['beat_buy_and_hold'] or 'none'}")
else:
    st.write("No review generated (`python main.py ai-review`).")
footer()
