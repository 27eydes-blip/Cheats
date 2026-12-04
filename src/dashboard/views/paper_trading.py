"""Paper Trading page: the KILL SWITCH button, the HUMAN-APPROVAL queue, account, orders, sessions.

The kill switch and approvals need the operator role. Viewers do not see the buttons, and every
action goes through :mod:`src.auth.actions`, which re-checks the session and the role against the
user database at the moment of the action and records the signed-in user as the actor.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import pandas as pd  # noqa: E402
import streamlit as st  # noqa: E402

from src.auth import actions  # noqa: E402
from src.auth.session import NotAuthorized  # noqa: E402
from src.dashboard.common import explain, SESSION_KEY, footer, header  # noqa: E402
from src.logging_utils.audit_log import AuditLog  # noqa: E402
from src.paper.store import PaperStore, PaperStoreError  # noqa: E402
from src.paper.validation_status import load_status, order_permission, system_status  # noqa: E402



def _act(fn, *args):
    """Run an operator action through the server-side check; show refusals instead of acting."""
    try:
        live, out = fn(*args)
    except NotAuthorized as e:
        st.error(str(e))
        return None
    except PaperStoreError as e:
        st.error(str(e))
        return None
    st.session_state[SESSION_KEY] = live
    return out


def main() -> None:
    c = header("Paper Trading", "Simulated only: there is no broker connection. Default mode research_only places no orders.")
    explain(
            'The **simulated** account: fake money, no broker. It is in **research_only** mode, so it records signals and places nothing.',
            '**Kill switch** and **approval queue** need the operator role; every press is checked on the server and logged with your name.',
            'To see what the system *would* hold, open **Live (shadow)**.')
    cfg, paper_db, audit_db, status_path = c.cfg, c.paper_db, c.audit_db, c.status_path
    operator = c.user.role == "operator"
    sess = lambda: st.session_state.get(SESSION_KEY)  # noqa: E731  (read at the moment of the click)
    audit = AuditLog(audit_db, run_id="dashboard", track_run=False)
    store = PaperStore(paper_db, audit, cfg["backtest"]["initial_capital"])
    p = cfg["paper"]
    status = load_status(status_path)
    allowed, why = order_permission(p["system"], status, list(p.get("enable_failed_systems", [])))
    if p["autonomy_mode"] == "research_only":
        allowed, why = False, "research_only mode: signals and AI summaries only"

    st.subheader("Status")
    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Autonomy mode", p["autonomy_mode"])
    c2.metric("System", p["system"])
    c3.metric("Validation", system_status(status, p["system"]).upper())
    c4.metric("Simulated orders", "ALLOWED" if allowed else "OFF")
    if not allowed:
        st.info(f"No simulated orders will be placed: {why}")
    elif system_status(status, p["system"]) != "passed":
        st.warning(why)

    # ------------------------------------------------------------- kill switch
    st.subheader("Kill switch")
    k = store.kill_switch()
    config_kill = bool(p["kill_switch"] or cfg["risk"]["kill_switch"])
    if config_kill:
        st.markdown('<div class="banner on">CONFIG KILL SWITCH ON (settings/operations file). '
                    'It can only be released by editing the config.</div>', unsafe_allow_html=True)
    if k["on"]:
        st.markdown(f'<div class="banner on">KILL SWITCH ON since {k["updated_at_utc"]} by {k["actor"]}: '
                    f'{k["reason"]}</div>', unsafe_allow_html=True)
    else:
        st.markdown('<div class="banner off">Runtime kill switch OFF</div>', unsafe_allow_html=True)
    if not operator:
        st.caption("Kill switch and approvals need the operator role. You are signed in as a viewer (read-only).")
    elif k["on"]:
        reason = st.text_input("Reason for releasing", key="release_reason")
        if st.button("Release kill switch", key="kill_off"):
            if _act(actions.set_kill_switch, c.auth, sess(), store, False, reason) is not None:
                st.success("Kill switch released.")
                st.rerun()
    else:
        reason = st.text_input("Reason (required)", key="kill_reason")
        if st.button("ACTIVATE KILL SWITCH", key="kill_on", type="primary"):
            n = _act(actions.set_kill_switch, c.auth, sess(), store, True, reason)
            if n is not None:
                st.warning(f"Kill switch ON. {n} open policy order(s) cancelled. Forced risk exits still execute.")
                st.rerun()

    # ---------------------------------------------------------- approval queue
    st.subheader("Approval queue (human_approval mode)")
    pending = store.pending_approvals()
    if not pending:
        st.write("No orders waiting for approval.")
    for o in pending:
        with st.container(border=True):
            st.write(f"**#{o['id']}** {o['side']} {o['quantity']} {o['ticker']} @ ref {o['reference_price']:.2f} "
                     f"(decided at the close of {o['decision_date']}; fills at the next open if approved) "
                     f"- {o['reason']}")
            if not operator:
                continue
            a, r = st.columns(2)
            if a.button("Approve", key=f"approve_{o['id']}", disabled=store.kill_switch()["on"] or config_kill):
                if _act(actions.decide_order, c.auth, sess(), store, o["id"], True, "approved in dashboard") is not None:
                    st.rerun()
            if r.button("Reject", key=f"reject_{o['id']}"):
                if _act(actions.decide_order, c.auth, sess(), store, o["id"], False, "rejected in dashboard") is not None:
                    st.rerun()

    # ------------------------------------------------------------- read-only
    st.subheader("Account")
    acc = store.account()
    st.write(f"Cash {acc['cash']:,.2f} | last processed session {acc['last_session'] or 'none yet'} | "
             f"positions: {store.positions() or 'none'}")
    st.subheader("Orders")
    st.dataframe(pd.DataFrame(store.orders()), width="stretch")
    st.subheader("Sessions")
    st.dataframe(store.sessions(), width="stretch")
    st.subheader("AI summaries (research only; never used to trade)")
    st.dataframe(store.ai_summaries(), width="stretch")
    st.subheader("Recent control events")
    st.dataframe(audit.table("control_events").tail(20), width="stretch")
    footer()



main()
