"""Live page: SHADOW positions of the frozen combined system in the paper-trading era.

Nothing on this page is traded. Every system failed validation, so the paper account stays in
research_only mode and places no orders; this page shows what the system WOULD hold, updated
once a day after the close (Refresh now, or the optional daily update).
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import pandas as pd  # noqa: E402
import plotly.graph_objects as go  # noqa: E402
import streamlit as st  # noqa: E402

from src.auth import actions  # noqa: E402
from src.auth.session import NotAuthorized  # noqa: E402
from src.dashboard.common import (GOLD, SESSION_KEY, SILVER, explain, footer, header, missing, plot_layout,  # noqa: E402
                                  shadow)

VOTE = {1: "Long", 0: "No view", -1: "Exit / bearish"}
ACTION = {"ENTER": "BUY at the next open", "EXIT": "SELL at the next open", "HOLD": "Do nothing"}


def refresh_box(c) -> None:
    """Operator-only Refresh now button (re-checked on the server when pressed)."""
    if c.user.role != "operator":
        st.caption("Operators can press Refresh now; the data also updates daily if the schedule is installed.")
        return
    if st.button("Refresh now (download today's prices)", key="refresh_now"):
        with st.spinner("Downloading the latest daily prices and processing new sessions..."):
            try:
                live, out = actions.refresh_data(c.auth, st.session_state.get(SESSION_KEY))
            except NotAuthorized as e:
                st.error(str(e))
                return
        st.session_state[SESSION_KEY] = live
        st.cache_data.clear()
        (st.success if out["returncode"] == 0 else st.error)(
            "Refreshed." if out["returncode"] == 0 else f"Refresh failed (exit {out['returncode']}).")
        with st.expander("Refresh output"):
            st.code(out["output"][-4000:] or "(no output)")


def main() -> None:
    c = header("Live (shadow positions)", "What the frozen combined system WOULD hold each day since 2026-12-02. "
               "Hypothetical: nothing here is traded.")
    st.markdown('<div class="banner on"><b>SHADOW - hypothetical, not traded.</b> Every system failed validation, so '
                'the paper account is in research_only mode and places no orders. This page shows what the frozen '
                'system would hold if it were allowed to trade, with the same rules, risk engine and costs as the '
                'backtests. There is no broker connection.</div>', unsafe_allow_html=True)
    explain("**Updated once a day**, after the market closes: the data is daily prices, not a live price feed.",
            "**Position**: what the system would hold now. **Next open**: what it would do at the next market "
            "open, decided from today's close (the risk engine could still refuse it).",
            "**Shadow value** starts at $100,000 on 2026-12-02 and includes trading costs and interest on cash. "
            "**Buy-and-hold** is simply holding GOOG over the same days, the benchmark every system failed to beat.",
            "**Votes**: what each strategy says today. The combined system buys when enough of them agree.",
            "A few days or weeks of results say nothing about skill: judge it over months, against buy-and-hold.")
    refresh_box(c)
    book, err = shadow(c)
    if book is None:
        missing("Price data", "python main.py data")
        st.caption(err or "")
        footer()
        return
    if not book.started:
        st.info(f"No trading session after 2026-12-01 in the data yet (data through "
                f"{book.data_through.date() if book.data_through is not None else 'n/a'}). The shadow book starts "
                "with the first new session: press Refresh now after the close, or install the daily update.")
        footer()
        return

    s = book.summary()
    na = book.next_action or {}
    m1, m2, m3, m4 = st.columns(4)
    m1.metric("Shadow position", f"{book.shares:,} {book.ticker}" if book.shares else "Flat")
    m2.metric("Shadow value", f"${s['equity']:,.0f}", f"{s['return']:+.2%} since {s['first']}")
    m3.metric(f"Buy-and-hold {book.ticker}", f"{s['buy_hold_return']:+.2%}", "same days")
    m4.metric("Next open", ACTION.get(na.get("action"), na.get("action", "n/a")))
    st.caption(f"Data through {s['data_through']} ({s['sessions']} session(s) since 2026-12-01). "
               f"Decision at the close of {na.get('decided_at_close_of').date()}: {na.get('reason', '')}. "
               "Shadow only: not placed.")

    if book.position:
        p = book.position
        st.subheader("Open shadow position")
        st.dataframe(pd.DataFrame([{"ticker": p["ticker"], "shares": p["shares"],
                                    "bought on": p["entry_date"].date(), "buy price (incl. costs)": round(p["entry_price"], 2),
                                    "last close": round(p["last_close"], 2), "sessions held": p["sessions_held"],
                                    "profit/loss if sold (after costs)": round(p["unrealised_pnl"], 2)}]),
                     width="stretch", hide_index=True)

    st.subheader("Shadow value vs buy-and-hold")
    fig = go.Figure()
    fig.add_trace(go.Scatter(x=book.buy_hold.index, y=book.buy_hold.values, name=f"Buy-and-hold {book.ticker}",
                             line=dict(color=SILVER, width=1.6)))
    fig.add_trace(go.Scatter(x=book.equity.index, y=book.equity.values, name="Shadow combined system",
                             line=dict(color=GOLD, width=2.4)))
    fig.update_layout(**plot_layout(360, yaxis=dict(tickformat="$,.0f", gridcolor="#1c1c1c")))
    st.plotly_chart(fig, width="stretch")
    st.caption("Above the grey line means the shadow system is ahead of simply holding the stock over the same days.")

    st.subheader("Today's strategy votes")
    st.dataframe(pd.DataFrame([{"strategy": k, "vote": VOTE.get(v, v)} for k, v in book.votes.items()]),
                 width="stretch", hide_index=True)

    st.subheader("Shadow trades")
    if book.fills is None or book.fills.empty:
        st.write("No shadow trades yet.")
    else:
        f = book.fills.copy()
        f["date"] = pd.to_datetime(f["date"]).dt.date
        st.dataframe(f.rename(columns={"ref_open": "open price", "fill": "fill price (incl. costs)"})
                     [["date", "side", "qty", "open price", "fill price (incl. costs)", "commission"]].round(2),
                     width="stretch", hide_index=True)
    if book.trades is not None and not book.trades.empty:
        st.caption("Closed shadow trades")
        t = book.trades[["entry_date", "exit_date", "shares", "pnl", "return", "sessions_held", "exit_reason"]].copy()
        for col in ("entry_date", "exit_date"):
            t[col] = pd.to_datetime(t[col]).dt.date
        t["pnl"], t["return"] = t["pnl"].round(2), t["return"].round(4)
        st.dataframe(t.rename(columns={"pnl": "profit/loss after costs"}), width="stretch", hide_index=True)
    footer()


main()
