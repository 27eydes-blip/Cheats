"""Overview: the answer first, the system's status at a glance, and a guide to every page."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

import pandas as pd  # noqa: E402
import streamlit as st  # noqa: E402

from src.dashboard.common import explain, footer, header, shadow  # noqa: E402
from src.logging_utils.audit_log import AuditLog  # noqa: E402
from src.paper.store import PaperStore  # noqa: E402
from src.paper.validation_status import load_status  # noqa: E402

GUIDE = [("Live (shadow)", "What the combined system would hold today and would do at the next open. Hypothetical, not traded."),
         ("Backtest Results", "How each strategy did on GOOG in development (2005-2017) and validation (2018-2022), "
                              "against buy-and-hold and random timing."),
         ("Strategy Signals", "Each strategy's daily buy / exit votes on a price chart."),
         ("Risk Status", "The risk limits, the kill switch and how often the risk engine refused a trade."),
         ("Paper Trading", "The simulated account, kill switch and approval queue (operators only)."),
         ("Data Quality", "Where the prices come from and every check they passed or flagged."),
         ("AI Analysis", "Plain-English AI summaries (switched off)."),
         ("Audit Log", "The append-only record of every run, signal, decision, rejection and sign-in.")]
NAMES = {"combined": "Combined system (vote)", "ma_crossover": "50/200-day moving-average crossover",
         "ma_crossover_fast": "20/50-day moving-average crossover", "rsi": "RSI", "macd": "MACD",
         "bollinger": "Bollinger bands", "zscore_mean_reversion": "Mean reversion (z-score)", "momentum": "Momentum",
         "breakout": "Breakout", "volume": "Volume", "trend_following": "Trend following", "vwap": "VWAP (approx.)"}


@st.cache_data(ttl=300, show_spinner="Checking the freeze...")
def _freeze() -> tuple[bool, int, int]:
    import json

    from src.backtest.freeze import verify_freeze
    from src.backtest.locked import locked_call_count
    from src.config import PROJECT_ROOT
    try:
        ok = bool(verify_freeze()["ok"])
    except Exception:  # noqa: BLE001 - e.g. price data missing in this checkout
        ok = False
    log = PROJECT_ROOT / "metadata" / "freeze_log.json"
    return ok, len(json.loads(log.read_text())) if log.exists() else 0, int(locked_call_count()["calls"])


def main() -> None:
    c = header("Overview", "The answer first, then the system's status and where to find everything.")
    explain("This is a **research and paper-trading** system. It tested ten fixed trading rules, and a vote that "
            "combines them, on real price history with trading costs.",
            "**Passing** meant beating simply buying and holding the stock, after costs, in the validation years "
            "(2018 to mid-2022) on GOOG **and** on most of 23 other stocks and funds.",
            "Nothing trades real money: there is no broker connection.")

    status = load_status(c.status_path) or {}
    systems = status.get("systems", {})
    passed = [k for k, v in systems.items() if v.get("status") == "passed"]
    st.subheader("The answer")
    if not systems:
        st.info("No validation record in this checkout (metadata/validation_status.json).")
    elif passed:
        st.markdown(f'<div class="verdict"><b>{len(passed)} of {len(systems)}</b> systems passed validation: '
                    f'{", ".join(passed)}.</div>', unsafe_allow_html=True)
    else:
        st.markdown(f'<div class="verdict"><b>No strategy has shown an edge.</b> All {len(systems)} systems failed '
                    'validation: none beat buy-and-hold after costs consistently.</div>', unsafe_allow_html=True)
    if systems:
        rows = []
        for k, v in systems.items():
            e = v.get("evidence", {})
            rows.append({"system": NAMES.get(k, k), "validation return": e.get("validation_total_return_breaker_off"),
                         "buy-and-hold GOOG": e.get("buy_and_hold_GOOG"),
                         "beat GOOG?": "yes" if e.get("beat_goog") else "no",
                         "of 23 tickers beaten": f"{e.get('phase5_tickers_beaten', 'n/a')} of {e.get('phase5_tickers', 23)}",
                         "result": v.get("status", "n/a").upper()})
        df = pd.DataFrame(rows).sort_values("validation return", ascending=False)
        st.dataframe(df, width="stretch", hide_index=True,
                     column_config={"validation return": st.column_config.NumberColumn(format="percent"),
                                    "buy-and-hold GOOG": st.column_config.NumberColumn(format="percent")})
        st.caption("Validation period 2018-01 to 2022-06, after costs, drawdown breaker off. "
                   "Passing needed both: beat GOOG buy-and-hold AND beat buy-and-hold on a majority of the 23 tickers.")

    st.subheader("System status")
    ok, freezes, locked = _freeze()
    k = PaperStore(c.paper_db, AuditLog(c.audit_db, run_id="dashboard", track_run=False),
                   c.cfg["backtest"]["initial_capital"]).kill_switch()
    config_kill = bool(c.cfg["paper"]["kill_switch"] or c.cfg["risk"]["kill_switch"])
    a, b, cc, d = st.columns(4)
    a.metric("Frozen code", f"Freeze #{freezes}", "verified" if ok else "NOT verified (data missing or changed)",
             delta_color="normal" if ok else "inverse")
    b.metric("Locked test", f"{locked} calls", "never run" if locked == 0 else "has been run", delta_color="off")
    cc.metric("Kill switch", "ON" if (k["on"] or config_kill) else "off")
    d.metric("Paper mode", c.cfg["paper"]["autonomy_mode"].replace("_", " "))

    book, _ = shadow(c)
    st.subheader("Shadow book today")
    if book is None:
        st.write("Price data not available in this checkout (`python main.py data`).")
    elif not book.started:
        st.write(f"Starts with the first session after 2026-12-01 (data through "
                 f"{book.data_through.date() if book.data_through is not None else 'n/a'}). See **Live (shadow)**.")
    else:
        s = book.summary()
        st.write(f"**{'Holding ' + format(book.shares, ',') + ' ' + book.ticker if book.shares else 'Flat (cash)'}** · "
                 f"shadow value ${s['equity']:,.0f} ({s['return']:+.2%}) vs buy-and-hold {s['buy_hold_return']:+.2%} "
                 f"since {s['first']} · next open: **{s['next_action']}** · data through {s['data_through']}. "
                 "Hypothetical, not traded: see **Live (shadow)**.")

    st.subheader("Where to find things")
    st.markdown("\n".join(f"- **{t}**: {d}" for t, d in GUIDE))
    footer()


main()
