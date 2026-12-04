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
