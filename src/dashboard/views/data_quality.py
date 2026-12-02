"""Data Quality page: every dataset's source, range, hashes and validation outcome."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import pandas as pd  # noqa: E402
import streamlit as st  # noqa: E402

from src.dashboard.common import footer, header  # noqa: E402

c = header("Data Quality", "Daily bars from yfinance (unofficial, unlicensed: replace with a licensed feed before any "
                           "real-money use). Raw files are never edited; every transformation is logged.")
log = c.json(c.metadata / "data_log.json")
if not log:
    st.warning("metadata/data_log.json not found. Run `python main.py data`.")
else:
    rows = []
    for t, d in log["datasets"].items():
        v = d.get("validation", {})
        n = v.get("counts", {})
        rows.append({"ticker": t, "rows": v.get("rows"), "first": v.get("first_date"), "last": v.get("last_date"),
                     "passed": "PASS" if v.get("passed") else "FAIL", "ERROR": n.get("ERROR", 0),
                     "WARNING": n.get("WARNING", 0), "FLAG": n.get("FLAG", 0), "INFO": n.get("INFO", 0),
                     "validated": str(v.get("validated_at_utc", ""))[:19],
                     "processed sha256": str(v.get("processed_file_sha256", ""))[:12]})
    df = pd.DataFrame(rows)
    a, b, cc, d = st.columns(4)
    a.metric("Datasets", len(df))
    b.metric("Passed validation", int((df["passed"] == "PASS").sum()))
    cc.metric("Errors", int(df["ERROR"].sum()))
    d.metric("Flags for review", int(df["FLAG"].sum()))
    st.dataframe(df, width="stretch", hide_index=True)
    st.caption(f"Dates: {log.get('date_convention', '')}")
    st.caption(log.get("source_note", ""))
    ch = log.get("validator_changes", [])
    if ch:
        st.subheader("Validator changes")
        for x in ch:
            st.markdown(f"- **{x.get('rule', x.get('id', 'change'))}** ({str(x.get('applied_at_utc', x.get('changed_at_utc', '')))[:10]}): "
                        f"{x.get('reason', x.get('description', ''))}")
for name in ("data_quality.md", "data_quality_universe.md"):
    p = c.reports / name
    if p.exists():
        with st.expander(f"Full report: {name}"):
            st.markdown(p.read_text())
footer()
