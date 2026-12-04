"""Audit Log page: browse every append-only audit table."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import pandas as pd  # noqa: E402
import streamlit as st  # noqa: E402

from src.dashboard.common import explain, footer, header  # noqa: E402
from src.logging_utils.audit_log import TABLES, AuditLog  # noqa: E402

c = header("Audit Log", "Append-only SQLite record: signals, decisions, risk rejections (with the rule), risk events, "
                        "simulated orders, AI calls, control events and config snapshots with code versions.")
explain(
        'An **append-only** record: rows can be added but never edited or deleted (the database refuses).',
        'Pick a table to browse: runs, signals, decisions, risk rejections, order events, and control events (including every sign-in and kill-switch press).')
audit = AuditLog(c.audit_db, run_id="dashboard", track_run=False)
counts = pd.DataFrame([{"table": t, "rows": audit.count(t)} for t in TABLES])
st.dataframe(counts, width="stretch", hide_index=True)
table = st.selectbox("Table", TABLES, index=TABLES.index("control_events"))
run = st.text_input("Filter by run id (contains)", "")
limit = st.select_slider("Rows", [50, 200, 1000, 5000], value=200)
df = audit.recent(table, limit, run_id_like=run or None)
st.dataframe(df, width="stretch", hide_index=True)
st.download_button("Download these rows (CSV)", df.to_csv(index=False).encode(), f"onyx_audit_{table}.csv", "text/csv")
snap = audit.recent("config_snapshots", 1)
if not snap.empty:
    s = snap.iloc[0]
    st.caption(f"Latest config snapshot: config {s['config_hash'][:12]}, operations {str(s['operations_hash'])[:12]}, "
               f"code {str(s['code_version'])[:10]} at {s['logged_at_utc'][:19]}")
footer()
