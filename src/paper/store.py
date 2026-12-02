"""Paper-account state (SQLite): account, positions, orders / approval queue, kill switch.

This is mutable STATE; the audit log is the append-only RECORD. Every state change made
here is also written to the audit log (order_events / control_events).

Order statuses:
  awaiting_approval  human_approval mode: waits for a person (dashboard / CLI)
  approved           approved by a person; fills at the next open
  queued             auto_paper mode or a forced risk exit; fills at the next open
  filled             filled by the paper broker
  rejected_by_human  a person rejected it
  expired            not approved before the next open, or no longer fillable
  cancelled_kill_switch  cancelled when the kill switch was switched on
  not_filled         failed the broker's fill-time checks (reason in note)
"""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from src.logging_utils.audit_log import AuditLog

OPEN_STATUSES = ("awaiting_approval", "approved", "queued")
FORCED_SOURCES = ("risk:stop_loss", "risk:drawdown_breaker")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS account (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    cash REAL NOT NULL, initial_capital REAL NOT NULL, created_at_utc TEXT NOT NULL,
    last_session TEXT, risk_state TEXT
);
CREATE TABLE IF NOT EXISTS positions (
    ticker TEXT PRIMARY KEY, shares INTEGER NOT NULL, entry_price REAL NOT NULL, entry_date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at_utc TEXT NOT NULL, decision_date TEXT NOT NULL, ticker TEXT NOT NULL, side TEXT NOT NULL,
    quantity INTEGER NOT NULL, reference_price REAL NOT NULL, source TEXT NOT NULL, system TEXT NOT NULL,
    mode TEXT NOT NULL, status TEXT NOT NULL, reason TEXT,
    decided_by TEXT, decided_at_utc TEXT, fill_date TEXT, fill_quantity INTEGER, fill_price REAL,
    commission REAL, note TEXT
);
CREATE TABLE IF NOT EXISTS control (
    key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at_utc TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
    session_date TEXT PRIMARY KEY, processed_at_utc TEXT NOT NULL, close REAL, cash REAL, shares INTEGER,
    equity REAL, action TEXT, outcome TEXT, detail TEXT
);
CREATE TABLE IF NOT EXISTS ai_summaries (
    session_date TEXT PRIMARY KEY, status TEXT NOT NULL, model_served TEXT, summary TEXT, payload TEXT,
    audit_call_id INTEGER
);
"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class PaperStoreError(RuntimeError):
    """Refused state change (e.g. approving while the kill switch is on)."""


class PaperStore:
    """SQLite paper account. ``audit`` receives a row for every change."""

    def __init__(self, path: str | Path, audit: AuditLog, initial_capital: float) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.path = str(path)
        self.audit = audit
        self.conn = sqlite3.connect(self.path)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(_SCHEMA)
        if self.conn.execute("SELECT COUNT(*) FROM account").fetchone()[0] == 0:
            self.conn.execute("INSERT INTO account (id, cash, initial_capital, created_at_utc) VALUES (1, ?, ?, ?)",
                              (float(initial_capital), float(initial_capital), _now()))
            self.conn.commit()

    # ------------------------------------------------------------ kill switch
    def kill_switch(self) -> dict[str, Any]:
        """Runtime kill switch: {"on": bool, "actor", "reason", "updated_at_utc"}."""
        r = self.conn.execute("SELECT * FROM control WHERE key = 'kill_switch'").fetchone()
        if r is None:
            return {"on": False, "actor": None, "reason": None, "updated_at_utc": None}
        return {"on": r["value"] == "on", "actor": r["actor"], "reason": r["reason"],
                "updated_at_utc": r["updated_at_utc"]}

    def set_kill_switch(self, on: bool, actor: str, reason: str) -> int:
        """Switch the runtime kill switch. ON immediately cancels every open POLICY order
        (awaiting approval, approved or queued); forced risk exits stay queued so a losing
        position can always be closed (client decision, Phase 3). Returns orders cancelled."""
        if not reason or not reason.strip():
            raise PaperStoreError("a written reason is required")
        self.conn.execute("INSERT INTO control (key, value, updated_at_utc, actor, reason) VALUES "
                          "('kill_switch', ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, "
                          "updated_at_utc=excluded.updated_at_utc, actor=excluded.actor, reason=excluded.reason",
                          ("on" if on else "off", _now(), actor, reason))
        cancelled = 0
        if on:
            for o in self.orders(statuses=OPEN_STATUSES):
                if o["source"] not in FORCED_SOURCES:
                    self._set_status(o, "cancelled_kill_switch", actor, f"kill switch on: {reason}")
                    cancelled += 1
        self.conn.commit()
        self.audit.log_control(event="kill_switch_on" if on else "kill_switch_off", actor=actor,
                               values={"reason": reason, "orders_cancelled": cancelled},
                               message=f"kill switch {'ON' if on else 'OFF'} by {actor}: {reason}")
        return cancelled

    # ----------------------------------------------------------------- orders
    def add_order(self, *, decision_date: Any, ticker: str, side: str, quantity: int, reference_price: float,
                  source: str, system: str, mode: str, status: str, reason: str, actor: str = "runner") -> int:
        """Record a new simulated order."""
        cur = self.conn.execute(
            "INSERT INTO orders (created_at_utc, decision_date, ticker, side, quantity, reference_price, source, "
            "system, mode, status, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (_now(), str(pd.Timestamp(decision_date).date()), ticker, side, int(quantity), float(reference_price),
             source, system, mode, status, reason))
        self.conn.commit()
        oid = int(cur.lastrowid)
        self.audit.log_order_event(order_id=oid, session_date=decision_date, ticker=ticker, side=side,
                                   quantity=quantity, status=status, actor=actor,
                                   values={"source": source, "system": system, "mode": mode,
                                           "reference_price": reference_price}, message=reason)
        return oid

    def order(self, order_id: int) -> dict[str, Any]:
        """One order as a dict."""
        r = self.conn.execute("SELECT * FROM orders WHERE id = ?", (int(order_id),)).fetchone()
        if r is None:
            raise PaperStoreError(f"no order {order_id}")
        return dict(r)

    def orders(self, statuses: tuple[str, ...] | None = None) -> list[dict[str, Any]]:
        """Orders (optionally filtered by status), oldest first."""
        if statuses:
            q = f"SELECT * FROM orders WHERE status IN ({','.join('?' * len(statuses))}) ORDER BY id"
            return [dict(r) for r in self.conn.execute(q, statuses)]
        return [dict(r) for r in self.conn.execute("SELECT * FROM orders ORDER BY id")]

    def pending_approvals(self) -> list[dict[str, Any]]:
        """The human-approval queue."""
        return self.orders(statuses=("awaiting_approval",))

    def _set_status(self, o: dict[str, Any], status: str, actor: str, note: str, **fields: Any) -> None:
        sets = {"status": status, "note": note, **fields}
        self.conn.execute(f"UPDATE orders SET {', '.join(f'{k} = ?' for k in sets)} WHERE id = ?",
                          (*sets.values(), o["id"]))
        self.conn.commit()
        self.audit.log_order_event(order_id=o["id"], session_date=o["decision_date"], ticker=o["ticker"],
                                   side=o["side"], quantity=fields.get("fill_quantity", o["quantity"]),
                                   status=status, actor=actor, values={k: v for k, v in fields.items()},
                                   message=note)

    def decide(self, order_id: int, approve: bool, actor: str, reason: str = "") -> dict[str, Any]:
        """A person approves or rejects an order waiting in the queue."""
        o = self.order(order_id)
        if o["status"] != "awaiting_approval":
            raise PaperStoreError(f"order {order_id} is '{o['status']}', not awaiting approval")
        if approve and self.kill_switch()["on"]:
            raise PaperStoreError("kill switch is ON: approvals are refused")
        status = "approved" if approve else "rejected_by_human"
        self._set_status(o, status, actor, reason or status, decided_by=actor, decided_at_utc=_now())
        self.audit.log_control(event=f"order_{status}", actor=actor, values={"order_id": order_id, "reason": reason},
                               message=f"order {order_id} {status} by {actor}")
        return self.order(order_id)

    def mark(self, order_id: int, status: str, actor: str, note: str, **fields: Any) -> None:
        """Broker / runner status change (filled, expired, not_filled ...)."""
        self._set_status(self.order(order_id), status, actor, note, **fields)

    # ---------------------------------------------------------- account state
    def account(self) -> dict[str, Any]:
        """Account row as a dict."""
        return dict(self.conn.execute("SELECT * FROM account WHERE id = 1").fetchone())

    def positions(self) -> dict[str, dict[str, Any]]:
        """Open positions by ticker."""
        return {r["ticker"]: dict(r) for r in self.conn.execute("SELECT * FROM positions")}

    def save_portfolio(self, cash: float, positions: dict[str, tuple[int, float, Any]]) -> None:
        """Replace cash and positions ({ticker: (shares, entry_price, entry_date)})."""
        self.conn.execute("UPDATE account SET cash = ? WHERE id = 1", (float(cash),))
        self.conn.execute("DELETE FROM positions")
        for t, (sh, px, d) in positions.items():
            if sh > 0:
                self.conn.execute("INSERT INTO positions VALUES (?, ?, ?, ?)",
                                  (t, int(sh), float(px), str(pd.Timestamp(d).date())))
        self.conn.commit()

    def save_session(self, session_date: Any, *, close: float, cash: float, shares: int, equity: float,
                     action: str, outcome: str, detail: dict[str, Any], risk_state: dict[str, Any]) -> None:
        """Record a processed session and the risk-engine state after it."""
        d = str(pd.Timestamp(session_date).date())
        self.conn.execute("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                          (d, _now(), close, cash, shares, equity, action, outcome,
                           json.dumps(detail, default=str, sort_keys=True)))
        self.conn.execute("UPDATE account SET last_session = ?, risk_state = ? WHERE id = 1",
                          (d, json.dumps(risk_state, default=str)))
        self.conn.commit()

    def sessions(self) -> pd.DataFrame:
        """Processed sessions."""
        return pd.read_sql_query("SELECT * FROM sessions ORDER BY session_date", self.conn)

    def save_ai_summary(self, session_date: Any, status: str, model_served: str | None, summary: str,
                        payload: Any, call_id: int | None) -> None:
        """Store the AI summary shown on the dashboard (never read by the trading path)."""
        self.conn.execute("INSERT OR REPLACE INTO ai_summaries VALUES (?, ?, ?, ?, ?, ?)",
                          (str(pd.Timestamp(session_date).date()), status, model_served, summary,
                           json.dumps(payload, default=str), call_id))
        self.conn.commit()

    def ai_summaries(self) -> pd.DataFrame:
        """Stored AI summaries."""
        return pd.read_sql_query("SELECT * FROM ai_summaries ORDER BY session_date", self.conn)

    def close(self) -> None:
        """Close the connection."""
        self.conn.close()
