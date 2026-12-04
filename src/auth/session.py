"""Signed-in sessions and server-side permission checks (no Streamlit here, so it is testable).

A session lives in the server's memory for one browser tab (Streamlit ``session_state``); the
browser never holds a token. Every page render calls :func:`check` (inactivity timeout, user still
active, role re-read from the user database) and every operator action calls :func:`authorize`
at the moment of the action, so a demoted, disabled or timed-out user cannot act even if a button
is still on their screen.
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass, replace

from src.auth import store as S
from src.auth.store import AuthStore

OPERATOR = "operator"


@dataclass(frozen=True)
class Session:
    username: str
    role: str
    session_id: str
    login_at: float
    last_seen: float


class NotAuthorized(PermissionError):
    """An action was refused by the server-side check."""


def start(username: str, role: str) -> Session:
    now = S.clock()
    return Session(username, role, secrets.token_hex(16), now, now)


def check(auth: AuthStore, sess: Session | None) -> tuple[Session | None, str]:
    """Validate a session now. Returns (refreshed session, "ok") or (None, why) and logs why."""
    if sess is None:
        return None, "not_signed_in"
    now = S.clock()
    idle = now - sess.last_seen
    if idle > auth.cfg.session_timeout_s:
        auth._log("auth_session_expired", sess.username, f"{sess.username} signed out after {int(idle)} s idle "
                  f"(limit {auth.cfg.session_timeout_s} s)", session_id=sess.session_id, idle_s=int(idle))
        return None, "expired"
    role = auth.current_role(sess.username)
    if role is None:
        auth._log("auth_session_revoked", sess.username, f"{sess.username} signed out: user removed or disabled",
                  session_id=sess.session_id)
        return None, "revoked"
    return replace(sess, role=role, last_seen=now), "ok"


def logout(auth: AuthStore, sess: Session) -> None:
    auth._log("auth_logout", sess.username, f"{sess.username} signed out", session_id=sess.session_id)


def authorize(auth: AuthStore, sess: Session | None, action: str, role: str = OPERATOR) -> Session:
    """Server-side check at the moment of an action: a live session AND the role as stored now.
    Raises :class:`NotAuthorized` (logged) otherwise; returns the refreshed session."""
    live, why = check(auth, sess)
    stored = auth.current_role(sess.username) if live else None
    if live is None or stored != role:
        who = sess.username if sess else "anonymous"
        reason = why if live is None else f"role is {stored}, {role} required"
        auth._log("auth_action_denied", who, f"{action} refused for {who}: {reason}", action=action, reason=reason,
                  session_id=sess.session_id if sess else None)
        raise NotAuthorized(f"{action} refused: {reason}")
    return live
