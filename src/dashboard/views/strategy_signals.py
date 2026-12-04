"""Strategy Signals page: signals up to the end of VALIDATION, plus paper-era signals from the audit log.

Locked-period sessions (2022-06-13 .. 2026-12-01) are never shown here: the locked test has
not been run, and showing signals on those prices would let anyone eyeball its result.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import pandas as pd  # noqa: E402
import plotly.graph_objects as go  # noqa: E402
import streamlit as st  # noqa: E402

from src.dashboard.common import explain, BETTER, GOLD, SILVER, WORSE, footer, header, plot_layout  # noqa: E402
from src.logging_utils.audit_log import AuditLog  # noqa: E402

c = header("Strategy Signals", "+1 long · 0 no view · -1 bearish/exit vote (shorting disabled). Signals at the close "
                               "of day t; orders would fill at the next open. Shown through the end of validation "
                               "(2022-06-10) only - the locked period is never displayed.")
explain(
        "The chart is GOOG's price. **Blue up-triangles** mark days the selected system's buy (entry) condition was met; **red down-triangles** mark its exit condition.",
        'It stops at the end of validation (mid-2022): the later period is the locked test, which stays unseen.',
        'The table at the bottom shows the votes recorded by paper trading after 2026-12-01.')


@st.cache_data(show_spinner="Computing signals with the frozen strategies...")
def signals(_cfg_key: str) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    from src.data.pipeline import load_processed
    from src.data.splits import history_through
    from src.engine.decision_policy import DecisionPolicy
    from src.engine.signal_engine import run_signal_engine
    from src.strategies.registry import build_all
    cfg = c.cfg
    bars = history_through(load_processed(cfg, cfg["data"]["primary_ticker"]), cfg, "validation")
    sig = run_signal_engine(bars, build_all(cfg))
    return bars, sig, DecisionPolicy(cfg).evaluate(sig)


try:
    bars, sig, cond = signals(c.cfg["data"]["primary_ticker"])
except Exception as e:                                    # data not downloaded in this checkout
    st.info(f"Processed data not available ({type(e).__name__}). Run `python main.py data`.")
    bars = None
if bars is not None:
    names = list(dict.fromkeys(sig["strategy"]))
    period = st.radio("Window", ["Validation (2017-12-28 .. 2022-06-10)", "Last 250 sessions of validation",
                                 "Development (2004 .. 2017)"], horizontal=True)
    if period.startswith("Validation"):
        lo, hi = pd.Timestamp("2017-12-28"), bars.index[-1]
    elif period.startswith("Last"):
        lo, hi = bars.index[-250], bars.index[-1]
    else:
        lo, hi = bars.index[0], pd.Timestamp("2017-12-27")
    choice = st.selectbox("System", ["combined (decision policy)"] + names)
    b = bars.loc[lo:hi]
    fig = go.Figure(go.Scatter(x=b.index, y=b["close"], name="GOOG close (adjusted)", line=dict(color=SILVER, width=1.2)))
    if choice.startswith("combined"):
        cc = cond.loc[lo:hi]
        ent, ex = cc.index[cc["entry_condition"]], cc.index[cc["exit_condition"]]
        label = "policy"
    else:
        tp = sig[sig["strategy"] == choice].set_index("date")["target_position"].loc[lo:hi]
        ch = tp.diff().fillna(0)
        ent, ex = tp.index[ch > 0], tp.index[ch < 0]
        label = choice
    fig.add_trace(go.Scatter(x=ent, y=b["close"].reindex(ent), mode="markers", name=f"{label}: entry condition",
                             marker=dict(color=BETTER, size=7, symbol="triangle-up")))
    fig.add_trace(go.Scatter(x=ex, y=b["close"].reindex(ex), mode="markers", name=f"{label}: exit condition",
                             marker=dict(color=WORSE, size=7, symbol="triangle-down")))
    fig.update_layout(**plot_layout(420, yaxis=dict(gridcolor="#1c1c1c", type="log", tickformat="$,.0f")))
    st.plotly_chart(fig, width="stretch")

    st.subheader("Signal map, last 60 sessions of the window")
    last = sorted(sig.loc[(sig["date"] >= lo) & (sig["date"] <= hi), "date"].unique())[-60:]
    w = sig[sig["date"].isin(last)].pivot(index="strategy", columns="date", values="signal").reindex(names)
    hm = go.Figure(go.Heatmap(z=w.values, x=[str(pd.Timestamp(d).date()) for d in w.columns], y=w.index, zmin=-1, zmax=1,
                              colorscale=[[0, WORSE], [0.5, "#2a2a2a"], [1, BETTER]], showscale=False, xgap=1, ygap=2,
                              hovertemplate="%{y} %{x}: %{z}<extra></extra>"))
    hm.update_layout(**plot_layout(360, hovermode="closest", margin=dict(l=150, r=10, t=10, b=60)))
    st.plotly_chart(hm, width="stretch")

    st.subheader(f"Signals on {hi.date()}")
    today = sig[sig["date"] == hi][["strategy", "signal", "strength", "reason"]]
    st.dataframe(today, width="stretch", hide_index=True)
    row = cond.loc[hi]
    st.markdown(f"Decision policy at that close: <span style='color:{GOLD}'>{row['reason']}</span>",
                unsafe_allow_html=True)

st.subheader("Paper-trading era (sessions after 2026-12-01)")
paper = AuditLog(c.audit_db, run_id="dashboard", track_run=False).recent("signals", 500, run_id_like="paper")
if paper.empty:
    st.write("No paper-trading session has been processed yet (the data end at the locked test end, 2026-12-01).")
else:
    st.dataframe(paper[["session_date", "strategy", "signal", "strength", "reason"]], width="stretch", hide_index=True)
footer()
