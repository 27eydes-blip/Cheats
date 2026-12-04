"""Operator actions from the dashboard: kill switch and simulated-order approval.

Each function re-checks the session and the operator role against the user database at the moment
of the action (:func:`src.auth.session.authorize`) before touching the paper store, and records the
signed-in username as the actor. Hiding buttons from viewers is only cosmetic; this is the check.
"""

from __future__ import annotations

from typing import Any

from src.auth.session import Session, authorize
from src.auth.store import AuthStore
from src.paper.store import PaperStore


def set_kill_switch(auth: AuthStore, sess: Session | None, store: PaperStore, on: bool, reason: str
                    ) -> tuple[Session, int]:
    """Switch the runtime kill switch. Returns (refreshed session, orders cancelled)."""
    live = authorize(auth, sess, "kill_switch_on" if on else "kill_switch_off")
    return live, store.set_kill_switch(on, live.username, reason)


def decide_order(auth: AuthStore, sess: Session | None, store: PaperStore, order_id: int, approve: bool,
                 reason: str) -> tuple[Session, dict[str, Any]]:
    """Approve or reject a simulated order waiting for approval."""
    live = authorize(auth, sess, f"order_{'approve' if approve else 'reject'}:{order_id}")
    return live, store.decide(order_id, approve, live.username, reason)


def refresh_data(auth: AuthStore, sess: Session | None, *, timeout: int = 900, run=None) -> tuple[Session, dict[str, Any]]:
    """Fetch the latest daily prices and process new paper sessions (``python main.py paper run --refresh``).

    Operator only, re-checked now. The paper account keeps its mode (research_only by default:
    signals are recorded, nothing is placed). Returns (refreshed session, {"returncode", "output"})."""
    import subprocess
    import sys

    from src.config import PROJECT_ROOT
    live = authorize(auth, sess, "refresh_data")
    auth._log("dashboard_refresh_requested", live.username, f"{live.username} pressed Refresh now",
              command="paper run --refresh")
    run = run or subprocess.run
    p = run([sys.executable, str(PROJECT_ROOT / "main.py"), "paper", "run", "--refresh"], cwd=PROJECT_ROOT,
            capture_output=True, text=True, timeout=timeout)
    auth._log("dashboard_refresh_finished", live.username, f"refresh finished with exit code {p.returncode}",
              returncode=p.returncode)
    return live, {"returncode": p.returncode, "output": (p.stdout or "") + (p.stderr or "")}
