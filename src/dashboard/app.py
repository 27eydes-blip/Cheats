"""ONYX MERIDIAN dashboard (Streamlit, nine pages).

    streamlit run src/dashboard/app.py

Pages: Overview, Live (shadow positions, hypothetical, never traded), Data Quality, Strategy Signals, Backtest Results, Risk Status, AI Analysis, Paper Trading,
Audit Log. Every page requires sign-in and shows the disclaimer at the top and bottom. If the
authentication configuration is missing or invalid the dashboard refuses to start (fail closed).
Start it with ``python main.py serve`` (binds to 127.0.0.1). Everything is research and
simulation only; there is no broker connection anywhere in the system.
"""

from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))

import streamlit as st  # noqa: E402

from src.dashboard.common import auth_config_or_stop  # noqa: E402

st.set_page_config(page_title="ONYX MERIDIAN", layout="wide", initial_sidebar_state="auto")
auth_config_or_stop()            # fail closed before any page exists; each page then requires sign-in
PAGES = [("overview.py", "Overview", ":material/home:"),
         ("live.py", "Live (shadow)", ":material/monitoring:"),
         ("data_quality.py", "Data Quality", ":material/fact_check:"),
         ("strategy_signals.py", "Strategy Signals", ":material/insights:"),
         ("backtest_results.py", "Backtest Results", ":material/query_stats:"),
         ("risk_status.py", "Risk Status", ":material/shield:"),
         ("ai_analysis.py", "AI Analysis", ":material/psychology:"),
         ("paper_trading.py", "Paper Trading", ":material/receipt_long:"),
         ("audit_log.py", "Audit Log", ":material/history:")]
nav = st.navigation([st.Page(str(HERE / "views" / f), title=t, icon=i, url_path=f[:-3]) for f, t, i in PAGES])
nav.run()
