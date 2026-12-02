"""SQLite audit log.

Phase 3 tables:
* ``rejections``  - every trade rejected by the risk engine: the rule that
  triggered, every rule that failed, the values checked, and a UTC timestamp.
* ``risk_events`` - every state change of the risk engine (stop-loss triggered,
  daily-loss halt, drawdown breaker tripped / reset, kill switch, engine start).

Phase 8 extends this module with signals, decisions, orders, AI calls and
config snapshots. Rows are only ever inserted, never updated or deleted.
"""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

_SCHEMA = """
CREATE TABLE IF NOT EXISTS rejections (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    logged_at_utc   TEXT NOT NULL,
    run_id          TEXT,
    decision_date   TEXT NOT NULL,
    ticker          TEXT,
    side            TEXT,
    quantity        REAL,
    reference_price REAL,
    source          TEXT,
    rule            TEXT NOT NULL,
    all_rules       TEXT NOT NULL,
    rule_values     TEXT NOT NULL,
    message         TEXT
);
CREATE TABLE IF NOT EXISTS risk_events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    logged_at_utc   TEXT NOT NULL,
    run_id          TEXT,
    event_date      TEXT,
    ticker          TEXT,
    event           TEXT NOT NULL,
    event_values    TEXT NOT NULL,
    message         TEXT
);
"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json(values: dict[str, Any]) -> str:
    return json.dumps(values, default=str, sort_keys=True)


class AuditLog:
    """Append-only SQLite audit log.

    Args:
        path: Database file path, or ``":memory:"`` for an in-memory log (tests).
        run_id: Optional identifier stored on every row (e.g. a backtest run).
    """

    def __init__(self, path: str | Path, run_id: str | None = None) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.path = str(path)
        self.run_id = run_id
        self._conn = sqlite3.connect(self.path)
        self._conn.executescript(_SCHEMA)
        self._conn.commit()

    def log_rejection(self, *, decision_date: Any, ticker: str | None, side: str | None,
                      quantity: float | None, reference_price: float | None, source: str | None,
                      rule: str, all_rules: list[str], values: dict[str, Any], message: str) -> None:
        """Insert one rejection row."""
        self._conn.execute(
            "INSERT INTO rejections (logged_at_utc, run_id, decision_date, ticker, side, quantity, "
            "reference_price, source, rule, all_rules, rule_values, message) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (_now(), self.run_id, str(pd.Timestamp(decision_date).date()), ticker, side,
             None if quantity is None else float(quantity),
             None if reference_price is None else float(reference_price), source, rule,
             json.dumps(all_rules), _json(values), message))
        self._conn.commit()

    def log_event(self, *, event_date: Any, ticker: str | None, event: str,
                  values: dict[str, Any], message: str) -> None:
        """Insert one risk-event row."""
        d = None if event_date is None else str(pd.Timestamp(event_date).date())
        self._conn.execute(
            "INSERT INTO risk_events (logged_at_utc, run_id, event_date, ticker, event, event_values, "
            "message) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (_now(), self.run_id, d, ticker, event, _json(values), message))
        self._conn.commit()

    def rejections(self) -> pd.DataFrame:
        """All rejection rows."""
        return pd.read_sql_query("SELECT * FROM rejections ORDER BY id", self._conn)

    def events(self) -> pd.DataFrame:
        """All risk-event rows."""
        return pd.read_sql_query("SELECT * FROM risk_events ORDER BY id", self._conn)

    def close(self) -> None:
        """Close the connection."""
        self._conn.close()
