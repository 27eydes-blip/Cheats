"""Shared pieces of the Streamlit dashboard: paths, brand header, disclaimer, chart style.

Every page calls :func:`header` first and :func:`footer` last, so the disclaimer is on
every page (top and bottom). Paths come from config, or from these environment variables
(tests and demos): ONYX_CONFIG, ONYX_OPERATIONS, ONYX_PAPER_DB, ONYX_AUDIT_DB,
ONYX_REPORTS, ONYX_METADATA, ONYX_VALIDATION_STATUS.

Every page requires sign-in (:func:`header` runs the gate before anything else; see
``src/auth``). The dashboard is read-only except for the Paper Trading page's kill switch and
approval buttons, which need the operator role, re-checked server-side at the moment of the action. Nothing here can reach a broker (none exists) and nothing reads locked-period
results (the locked test has not been run).
"""

from __future__ import annotations

import json
import os
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import streamlit as st  # noqa: E402

from src.auth.config import AuthConfigError, load_auth_config  # noqa: E402
from src.auth.session import Session, check, logout, start  # noqa: E402
from src.auth.store import AuthStore  # noqa: E402
from src.config import DISCLAIMER, load_config  # noqa: E402
from src.logging_utils.audit_log import AuditLog  # noqa: E402
from src.operations import load_operations  # noqa: E402

GOLD, SILVER, DIM, BG, PANEL, GRID = "#C9A96E", "#C9CDD2", "#8B9096", "#0A0A0A", "#111111", "#1c1c1c"
BETTER, WORSE = "#338ced", "#eb6263"
PAGES = ("Overview", "Live (shadow)", "Data Quality", "Strategy Signals", "Backtest Results", "Risk Status", "AI Analysis", "Paper Trading",
         "Audit Log")

CSS = """<style>
.stApp {background:#0A0A0A; color:#C9CDD2;}
h1 {letter-spacing:.28em; font-weight:500; color:#E6E6E6; font-size:clamp(20px,3.2vw,30px) !important;}
h2, h3 {letter-spacing:.14em; font-weight:500; color:#E6E6E6;}
.gold {color:#C9A96E; letter-spacing:.34em; font-size:11.5px; text-transform:uppercase; margin-top:-6px;}
.disclaimer {border:1px solid #262626; border-left:3px solid #C9A96E; padding:10px 14px; margin:10px 0 18px;
  font-size:12.5px; color:#8B9096; background:#0e0e0e; border-radius:4px;}
.banner {border:1px solid #2a2a2a; border-radius:10px; padding:12px 16px; margin:6px 0;}
.on {border-color:#eb6263; color:#eb6263;} .off {color:#6fbf73;}
.verdict {font-size:clamp(16px,2.2vw,20px); color:#EDEDED;} .verdict b {color:#C9A96E; font-weight:500;}
[data-testid="stMetricValue"] {font-family:"JetBrains Mono", ui-monospace, monospace; color:#EDEDED;}
[data-testid="stMetricLabel"] p {letter-spacing:.12em; text-transform:uppercase; font-size:11px; color:#8B9096;}
</style>"""


@dataclass
class Ctx:
    """Configuration and paths for one page render."""

    cfg: dict[str, Any]
    reports: Path
    metadata: Path
    paper_db: Path
    audit_db: Path
    status_path: Path
    user: Session | None = None
    auth: AuthStore | None = None

    def json(self, path: Path) -> Any:
        """Load a JSON file, or None if missing."""
        return json.loads(path.read_text()) if path.exists() else None


def ctx() -> Ctx:
    """Resolve config and paths (environment overrides for tests/demos)."""
    cfg = load_operations(load_config(os.environ.get("ONYX_CONFIG") or None), os.environ.get("ONYX_OPERATIONS") or None)
    env = lambda k, d: Path(os.environ.get(k) or d)  # noqa: E731
    return Ctx(cfg=cfg, reports=env("ONYX_REPORTS", ROOT / "reports"), metadata=env("ONYX_METADATA", ROOT / "metadata"),
               paper_db=env("ONYX_PAPER_DB", ROOT / cfg["paper"]["account_db"]),
               audit_db=env("ONYX_AUDIT_DB", ROOT / cfg["logging"]["audit_db"]),
               status_path=env("ONYX_VALIDATION_STATUS", ROOT / cfg["paper"]["validation_status"]))


SESSION_KEY = "onyx_auth_session"


def _brand() -> None:
    st.markdown(CSS, unsafe_allow_html=True)
    st.title("ONYX MERIDIAN - AI Trading Solutions")
    st.markdown('<div class="gold">Precision Beyond Prediction</div>', unsafe_allow_html=True)
    st.markdown(f'<div class="disclaimer"><b>{DISCLAIMER}</b></div>', unsafe_allow_html=True)


def refuse_to_start(err: Exception) -> None:
    """Fail closed: a missing or invalid auth configuration shows only this message."""
    _brand()
    st.error(f"Dashboard refused to start: authentication is not configured correctly. {err}")
    footer()
    st.stop()


def auth_config_or_stop():
    """The validated auth settings, or stop the script (fail closed)."""
    try:
        return load_auth_config()
    except AuthConfigError as e:
        refuse_to_start(e)


def require_login(audit_db: Path) -> tuple[Session, AuthStore]:
    """Sign-in gate. Returns the live session, or shows the sign-in form and stops the script so
    nothing else on the page runs (no data is read before this returns)."""
    cfg = auth_config_or_stop()
    auth = AuthStore(cfg, AuditLog(audit_db, run_id="dashboard", track_run=False))
    sess, why = check(auth, st.session_state.get(SESSION_KEY))
    if sess is not None:
        st.session_state[SESSION_KEY] = sess
        with st.sidebar:
            st.caption(f"Signed in as **{sess.username}** ({sess.role}). "
                       f"Idle timeout {cfg.session_timeout_s // 60} min.")
            if st.button("Log out", key="auth_logout"):
                logout(auth, sess)
                st.session_state.pop(SESSION_KEY, None)
                st.rerun()
        return sess, auth
    st.session_state.pop(SESSION_KEY, None)
    _brand()
    st.header("Sign in")
    if why == "expired":
        st.warning("You were signed out after a period of inactivity.")
    elif why == "revoked":
        st.warning("Your account was disabled or removed.")
    with st.form("auth_login"):
        user = st.text_input("Username", key="auth_username")
        pw = st.text_input("Password", type="password", key="auth_password")
        sent = st.form_submit_button("Sign in")
    if sent:
        res = auth.authenticate(user, pw)
        if res.ok:
            st.session_state[SESSION_KEY] = start(res.username, res.role)
            st.rerun()
        elif res.reason == "locked":
            st.error("Too many failed sign-ins: this account is locked. Try again later or ask an administrator.")
        else:
            st.error("Wrong username or password.")
    footer()
    st.stop()
    raise RuntimeError("unreachable")       # st.stop() never returns


def header(page: str, subtitle: str = "") -> Ctx:
    """Sign-in gate, then brand header + disclaimer. Returns the page context."""
    c = ctx()
    c.user, c.auth = require_login(c.audit_db)
    _brand()
    st.header(page)
    if subtitle:
        st.caption(subtitle)
    return c


def footer() -> None:
    """Disclaimer again at the bottom of every page."""
    st.divider()
    st.caption(DISCLAIMER)


def plot_layout(height: int = 380, **extra: Any) -> dict[str, Any]:
    """Plotly layout in the ONYX MERIDIAN style."""
    base = dict(height=height, paper_bgcolor=PANEL, plot_bgcolor=PANEL, margin=dict(l=50, r=12, t=24, b=40),
                font=dict(color=SILVER, size=11), hovermode="x unified",
                legend=dict(orientation="h", x=0, y=-0.18, yanchor="top"),
                xaxis=dict(gridcolor=GRID, zeroline=False), yaxis=dict(gridcolor=GRID, zeroline=False))
    base.update(extra)
    return base


def missing(what: str, how: str) -> None:
    """Standard message when a generated output is not present (outputs are not committed)."""
    st.info(f"{what} not found in this checkout (generated outputs are not committed). Run: `{how}`")


def explain(*points: str) -> None:
    """A collapsed plain-English "What am I looking at?" box under a page title."""
    with st.expander("What am I looking at?"):
        st.markdown("\n".join(f"- {p}" for p in points))


def audit_cfg(c: Ctx) -> dict[str, Any]:
    """The config with the audit log pointed at this dashboard's log (so warm-up reads made for
    the shadow book are recorded in the same log the dashboard shows, and tests stay isolated)."""
    import copy
    cfg = copy.deepcopy(c.cfg)
    cfg["logging"]["audit_db"] = str(c.audit_db)
    return cfg


def _data_stamp(cfg: dict[str, Any]) -> tuple:
    from src.data.pipeline import processed_path
    out = []
    for t in (cfg["paper"]["ticker"], "^IRX"):
        p = processed_path(cfg, t)
        out.append((t, p.stat().st_mtime_ns if p.exists() else None))
    return tuple(out)


@st.cache_data(ttl=600, show_spinner="Computing the shadow book from the latest prices...")
def _shadow_cached(stamp: tuple, audit_db: str, _cfg: dict[str, Any]):
    from src.shadow.engine import shadow_book
    return shadow_book(_cfg)


def shadow(c: Ctx):
    """(ShadowBook, None) or (None, why) when the price data is not available."""
    cfg = audit_cfg(c)
    try:
        return _shadow_cached(_data_stamp(cfg), str(c.audit_db), cfg), None
    except (FileNotFoundError, RuntimeError, KeyError, ValueError) as e:
        return None, str(e)
