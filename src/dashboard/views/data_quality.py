"""Data Quality page: every dataset's source, range, hashes and validation outcome."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import pandas as pd  # noqa: E402
import streamlit as st  # noqa: E402

from src.dashboard.common import explain, footer, header  # noqa: E402

c = header("Data Quality", "Daily bars from yfinance (unofficial, unlicensed: replace with a licensed feed before any "
                           "real-money use). Raw files are never edited; every transformation is logged.")
explain(
        'Prices come from **Yahoo Finance** (free, unofficial). Every download is fingerprinted, and the raw files are never edited.',
        'Each dataset is **checked** (missing days, impossible prices, splits, huge one-day moves). **PASS** means usable; **FLAG** marks something kept but worth a human look; nothing is deleted.',
        'Findings inside the locked test period (after mid-2022) are counted but not shown, so nobody can peek at that period.')
log = c.json(c.metadata / "data_log.json")
summ: dict = {}
for name in ("data_quality.json", "data_quality_universe.json"):
    j = c.json(c.reports / name)
    if j:
        summ.update(j.get("datasets", {}))
        val_end = j.get("validation_end")
if not log:
    st.warning("metadata/data_log.json not found. Run `python main.py data`.")
else:
    rows = []
    for t, d in log["datasets"].items():
        v = d.get("validation", {})
        s_ = summ.get(t)
        row = {"ticker": t, "first": v.get("first_date"), "data through": v.get("last_date"),
               "passed": "PASS" if v.get("passed") else "FAIL"}
        if s_:
            n = s_["counts_through_validation_end"]
            row |= {"rows (to validation end)": s_["rows_through_validation_end"], "ERROR": n.get("ERROR", 0),
                    "WARNING": n.get("WARNING", 0), "FLAG": n.get("FLAG", 0), "INFO": n.get("INFO", 0),
                    "locked-period findings (withheld)": s_["locked_period_findings_withheld"]}
        row |= {"validated": str(v.get("validated_at_utc", ""))[:19],
                "processed sha256": str(v.get("processed_file_sha256", ""))[:12]}
        rows.append(row)
    df = pd.DataFrame(rows)
    a, b, cc, d = st.columns(4)
    a.metric("Datasets", len(df))
    b.metric("Passed validation", int((df["passed"] == "PASS").sum()))
    if "ERROR" in df:
        cc.metric("Errors", int(df["ERROR"].fillna(0).sum()))
        d.metric("Flags for review (to validation end)", int(df["FLAG"].fillna(0).sum()))
    st.dataframe(df, width="stretch", hide_index=True)
    st.caption("Locked period withheld: finding details and row counts stop at the validation end"
               + (f" ({val_end})" if summ else "") + "; later findings are only counted. Validation itself "
               "checks every row." + ("" if summ else " Run `python main.py data --report-only` to rebuild "
                                                        "the redacted summary."))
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
