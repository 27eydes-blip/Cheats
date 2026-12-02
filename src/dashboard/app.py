"""ONYX MERIDIAN - paper-trading control page (Streamlit).

    streamlit run src/dashboard/app.py

Phase 7 scope: the KILL SWITCH button and the HUMAN-APPROVAL queue, plus the account,
orders, decisions and AI summaries they act on. (The full multi-page dashboard is Phase 8.)
Everything here is simulated; there is no broker connection anywhere in the system.

Paths come from config (or ONYX_CONFIG / ONYX_OPERATIONS / ONYX_PAPER_DB / ONYX_AUDIT_DB for tests and demos).
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pandas as pd
import streamlit as st

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.config import DISCLAIMER, load_config  # noqa: E402
from src.logging_utils.audit_log import AuditLog  # noqa: E402
from src.operations import load_operations  # noqa: E402
from src.paper.store import PaperStore, PaperStoreError  # noqa: E402
from src.paper.validation_status import load_status, order_permission, system_status  # noqa: E402

ACTOR = os.environ.get("ONYX_ACTOR", "dashboard")
CSS = """<style>
.stApp {background:#0A0A0A; color:#C9CDD2;}
h1, h2, h3 {letter-spacing:.18em; font-weight:500; color:#E6E6E6;}
.gold {color:#C9A96E; letter-spacing:.3em; font-size:12px;}
.banner {border:1px solid #2a2a2a; border-radius:10px; padding:12px 16px; margin:6px 0;}
.on {border-color:#eb6263; color:#eb6263;} .off {color:#6fbf73;}
</style>"""


def _paths():
    cfg = load_operations(load_config(os.environ.get("ONYX_CONFIG") or None), os.environ.get("ONYX_OPERATIONS") or None)
    paper_db = Path(os.environ.get("ONYX_PAPER_DB") or ROOT / cfg["paper"]["account_db"])
    audit_db = Path(os.environ.get("ONYX_AUDIT_DB") or ROOT / cfg["logging"]["audit_db"])
    status_path = Path(os.environ.get("ONYX_VALIDATION_STATUS") or ROOT / cfg["paper"]["validation_status"])
    return cfg, paper_db, audit_db, status_path


def main() -> None:
    st.set_page_config(page_title="ONYX MERIDIAN - Paper Trading", layout="wide")
    st.markdown(CSS, unsafe_allow_html=True)
    st.title("ONYX MERIDIAN - AI Trading Solutions")
    st.markdown('<div class="gold">PRECISION BEYOND PREDICTION</div>', unsafe_allow_html=True)
    st.caption(DISCLAIMER)

    cfg, paper_db, audit_db, status_path = _paths()
    audit = AuditLog(audit_db, run_id="dashboard")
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
        reason = st.text_input("Reason for releasing", key="release_reason")
        if st.button("Release kill switch", key="kill_off"):
            try:
                store.set_kill_switch(False, ACTOR, reason)
                st.success("Kill switch released.")
                st.rerun()
            except PaperStoreError as e:
                st.error(str(e))
    else:
        st.markdown('<div class="banner off">Runtime kill switch OFF</div>', unsafe_allow_html=True)
        reason = st.text_input("Reason (required)", key="kill_reason")
        if st.button("ACTIVATE KILL SWITCH", key="kill_on", type="primary"):
            try:
                n = store.set_kill_switch(True, ACTOR, reason)
                st.warning(f"Kill switch ON. {n} open policy order(s) cancelled. Forced risk exits still execute.")
                st.rerun()
            except PaperStoreError as e:
                st.error(str(e))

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
            a, r = st.columns(2)
            if a.button("Approve", key=f"approve_{o['id']}", disabled=store.kill_switch()["on"] or config_kill):
                try:
                    store.decide(o["id"], True, ACTOR, "approved in dashboard")
                    st.rerun()
                except PaperStoreError as e:
                    st.error(str(e))
            if r.button("Reject", key=f"reject_{o['id']}"):
                store.decide(o["id"], False, ACTOR, "rejected in dashboard")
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
    st.caption(DISCLAIMER)


main()
