"""SQLite audit log.

Phase 3 tables:
* ``rejections``  - every trade rejected by the risk engine: the rule that
  triggered, every rule that failed, the values checked, and a UTC timestamp.
* ``risk_events`` - every state change of the risk engine (stop-loss triggered,
  daily-loss halt, drawdown breaker tripped / reset, kill switch, engine start).

Phase 6-7 extensions:
* ``ai_calls``        - every AI request: purpose, full prompt, raw response, model requested
  and model actually served, request id, token usage, outcome (ok / schema_invalid /
  semantic_invalid / refusal / error / disabled / unavailable) and why.
* ``signals``         - every strategy signal the paper runner computed for a session.
* ``decisions``       - every decision-policy outcome and what the runner did with it.
* ``order_events``    - every change of a simulated order (proposed, awaiting approval,
  approved, rejected, blocked, risk-rejected, queued, filled, expired, cancelled).
* ``control_events``  - kill switch on/off, approvals and rejections by a person, mode in force.
* ``config_snapshots``- config + operations values and their hashes, code version (git commit).
* ``runs``            - Phase 8: every ``main.py`` command, start and end rows, with config hash,
  operations hash, number of freezes, locked-test call count and code version.

Rows are only ever inserted, never updated or deleted. Since the 2026-12-03 audit fixes this is
enforced IN THE DATABASE: every table has BEFORE UPDATE / BEFORE DELETE triggers that abort.

Attribution (2026-12-03 audit fix H2): every row carries ``system``, ``breaker``, ``period`` and
``window`` (``"n/a"`` where a field does not apply) and ``parent_run_id`` (the ``main.py`` command
that produced it, linking to the ``runs`` table). A writer sets the context with
:meth:`AuditLog.context`. The first row a run writes also registers it in ``runs`` (event
``start``); :meth:`AuditLog.close` writes its ``end`` row, so an aborted run is visibly incomplete.
"""

from __future__ import annotations

import json
import os
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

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
CREATE TABLE IF NOT EXISTS ai_calls (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    logged_at_utc   TEXT NOT NULL,
    run_id          TEXT,
    purpose         TEXT NOT NULL,
    model_requested TEXT,
    model_served    TEXT,
    request_id      TEXT,
    status          TEXT NOT NULL,
    detail          TEXT,
    prompt          TEXT,
    response_text   TEXT,
    parsed          TEXT,
    usage           TEXT,
    stop_reason     TEXT
);
CREATE TABLE IF NOT EXISTS signals (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    logged_at_utc   TEXT NOT NULL,
    run_id          TEXT,
    session_date    TEXT NOT NULL,
    ticker          TEXT NOT NULL,
    strategy        TEXT NOT NULL,
    signal          REAL,
    strength        REAL,
    reason          TEXT
);
CREATE TABLE IF NOT EXISTS decisions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    logged_at_utc   TEXT NOT NULL,
    run_id          TEXT,
    session_date    TEXT NOT NULL,
    ticker          TEXT NOT NULL,
    system          TEXT NOT NULL,
    action          TEXT NOT NULL,
    outcome         TEXT NOT NULL,
    reason          TEXT,
    decision_values TEXT
);
CREATE TABLE IF NOT EXISTS order_events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    logged_at_utc   TEXT NOT NULL,
    run_id          TEXT,
    order_id        INTEGER,
    session_date    TEXT,
    ticker          TEXT,
    side            TEXT,
    quantity        REAL,
    status          TEXT NOT NULL,
    actor           TEXT NOT NULL,
    event_values    TEXT,
    message         TEXT
);
CREATE TABLE IF NOT EXISTS control_events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    logged_at_utc   TEXT NOT NULL,
    run_id          TEXT,
    event           TEXT NOT NULL,
    actor           TEXT NOT NULL,
    event_values    TEXT,
    message         TEXT
);
CREATE TABLE IF NOT EXISTS runs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    logged_at_utc   TEXT NOT NULL,
    run_id          TEXT,
    command         TEXT NOT NULL,
    event           TEXT NOT NULL,
    status          TEXT,
    config_hash     TEXT,
    operations_hash TEXT,
    freezes         INTEGER,
    locked_calls    INTEGER,
    code_version    TEXT,
    detail          TEXT
);
CREATE TABLE IF NOT EXISTS config_snapshots (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    logged_at_utc   TEXT NOT NULL,
    run_id          TEXT,
    config_hash     TEXT NOT NULL,
    operations_hash TEXT,
    code_version    TEXT,
    config_json     TEXT NOT NULL,
    operations_json TEXT
);
"""


TABLES = ("rejections", "risk_events", "ai_calls", "signals", "decisions", "order_events", "control_events",
          "config_snapshots", "runs")


CONTEXT_FIELDS = ("system", "breaker", "period", "window")
CONTEXT_COLS = (*CONTEXT_FIELDS, "parent_run_id")
NA = "n/a"
PARENT_ENV = "ONYX_PARENT_RUN_ID"
COMPLETED = "completed"


def new_run_id(prefix: str) -> str:
    """Unique run id: prefix, UTC time to the microsecond, and a random suffix (audit fix L3)."""
    return f"{prefix}_{datetime.now(timezone.utc):%Y%m%dT%H%M%S%f}_{uuid.uuid4().hex[:6]}"


def set_parent_run(run_id: str | None) -> None:
    """Record the current ``main.py`` command's run id; every AuditLog row written in this
    process (and in worker processes it starts) links to it."""
    if run_id:
        os.environ[PARENT_ENV] = run_id
    else:
        os.environ.pop(PARENT_ENV, None)


def parent_run() -> str | None:
    """The current command's run id, if any."""
    return os.environ.get(PARENT_ENV) or None


def _ctx_value(key: str, value: Any) -> str:
    if value is None:
        return NA
    if key == "breaker" and isinstance(value, bool):
        return "on" if value else "off"
    return str(value)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json(values: dict[str, Any]) -> str:
    return json.dumps(values, default=str, sort_keys=True)


class AuditLog:
    """Append-only SQLite audit log.

    Args:
        path: Database file path, or ``":memory:"`` for an in-memory log (tests).
        run_id: Optional identifier stored on every row (e.g. a backtest run).
        track_run: Register the run in ``runs`` (start on its first row, end on close). False for
            long-lived readers such as the dashboard, whose rows carry an ``actor`` instead.
    """

    def __init__(self, path: str | Path, run_id: str | None = None, *, track_run: bool = True) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.path = str(path)
        self.run_id = run_id
        self._conn = sqlite3.connect(self.path, timeout=60)
        self._conn.executescript(_SCHEMA)
        for t in TABLES:
            have = {r[1] for r in self._conn.execute(f"PRAGMA table_info({t})")}
            for c in CONTEXT_COLS:
                if c not in have:
                    self._conn.execute(f"ALTER TABLE {t} ADD COLUMN {c} TEXT")
            for op in ("UPDATE", "DELETE"):
                self._conn.execute(
                    f"CREATE TRIGGER IF NOT EXISTS {t}_append_only_{op.lower()} BEFORE {op} ON {t} "
                    f"BEGIN SELECT RAISE(ABORT, 'audit log is append-only: {op} on {t} refused'); END")
        self._conn.commit()
        self._ctx = {k: NA for k in CONTEXT_FIELDS}
        self._registered = not track_run
        self._ended = not track_run

    # ------------------------------------------------------------ context
    def set_context(self, **fields: Any) -> None:
        """Set system / breaker / period / window for every following row."""
        bad = set(fields) - set(CONTEXT_FIELDS)
        if bad:
            raise ValueError(f"unknown audit context field(s) {sorted(bad)}")
        self._ctx.update({k: _ctx_value(k, v) for k, v in fields.items()})

    @contextmanager
    def context(self, **fields: Any) -> Iterator["AuditLog"]:
        """Temporarily set the attribution context (restored on exit)."""
        old = dict(self._ctx)
        self.set_context(**fields)
        try:
            yield self
        finally:
            self._ctx = old

    def _stamp(self, row: dict[str, Any]) -> dict[str, Any]:
        parent = parent_run()
        ctx = {**self._ctx, "parent_run_id": NA if parent is None or parent == self.run_id else parent}
        out = {"logged_at_utc": _now(), "run_id": self.run_id, **row}
        for k, v in ctx.items():
            if out.get(k) is None:
                out[k] = v
        return out

    def _register(self) -> None:
        """First row of a (child) run: record its start in ``runs`` (audit fixes H2 / L2)."""
        if self._registered or not self.run_id:
            return
        self._registered = True
        if self.run_id == parent_run():
            return
        self._write("runs", {"command": f"child:{self.run_id.split('_')[0]}", "event": "start", "status": None,
                             "detail": _json({"path": self.path})})

    def log_rejection(self, *, decision_date: Any, ticker: str | None, side: str | None,
                      quantity: float | None, reference_price: float | None, source: str | None,
                      rule: str, all_rules: list[str], values: dict[str, Any], message: str) -> None:
        """Insert one rejection row."""
        self._insert("rejections", {
            "decision_date": str(pd.Timestamp(decision_date).date()), "ticker": ticker, "side": side,
            "quantity": None if quantity is None else float(quantity),
            "reference_price": None if reference_price is None else float(reference_price), "source": source,
            "rule": rule, "all_rules": json.dumps(all_rules), "rule_values": _json(values), "message": message})

    def log_event(self, *, event_date: Any, ticker: str | None, event: str,
                  values: dict[str, Any], message: str) -> None:
        """Insert one risk-event row."""
        d = None if event_date is None else str(pd.Timestamp(event_date).date())
        self._insert("risk_events", {"event_date": d, "ticker": ticker, "event": event, "event_values": _json(values),
                                     "message": message})

    def log_rejections_bulk(self, rows: list[dict[str, Any]]) -> int:
        """Insert many rejections in one transaction (keys as the arguments of :meth:`log_rejection`)."""
        return self._insert_many("rejections", [{
            "decision_date": str(pd.Timestamp(r["decision_date"]).date()), "ticker": r.get("ticker"),
            "side": r.get("side"), "quantity": None if r.get("quantity") is None else float(r["quantity"]),
            "reference_price": None if r.get("reference_price") is None else float(r["reference_price"]),
            "source": r.get("source"), "rule": r["rule"], "all_rules": json.dumps(list(r["all_rules"])),
            "rule_values": _json(r.get("values", {})), "message": r.get("message")} for r in rows])

    def log_events_bulk(self, rows: list[dict[str, Any]]) -> int:
        """Insert many risk events in one transaction (keys as the arguments of :meth:`log_event`)."""
        return self._insert_many("risk_events", [{
            "event_date": None if r.get("event_date") is None else str(pd.Timestamp(r["event_date"]).date()),
            "ticker": r.get("ticker"), "event": r["event"], "event_values": _json(r.get("values", {})),
            "message": r.get("message")} for r in rows])

    # ------------------------------------------------------- Phase 6-7 rows
    def _write(self, table: str, row: dict[str, Any]) -> int:
        row = self._stamp(row)
        cols = ", ".join(row)
        cur = self._conn.execute(f"INSERT INTO {table} ({cols}) VALUES ({', '.join('?' * len(row))})",
                                 tuple(row.values()))
        self._conn.commit()
        return int(cur.lastrowid)

    def _insert(self, table: str, row: dict[str, Any]) -> int:
        if table != "runs":
            self._register()
        return self._write(table, row)

    def _insert_many(self, table: str, rows: list[dict[str, Any]]) -> int:
        if not rows:
            return 0
        self._register()
        stamped = [self._stamp(r) for r in rows]
        cols = list(stamped[0])
        self._conn.executemany(f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
                               [tuple(r.get(c) for c in cols) for r in stamped])
        self._conn.commit()
        return len(rows)

    def log_ai_call(self, *, purpose: str, status: str, detail: str | None, prompt: Any,
                    response_text: str | None, parsed: Any, model_requested: str | None,
                    model_served: str | None, request_id: str | None, usage: Any,
                    stop_reason: str | None) -> int:
        """Insert one AI-call row (prompt and raw response kept verbatim)."""
        return self._insert("ai_calls", {
            "purpose": purpose, "status": status, "detail": detail,
            "prompt": prompt if isinstance(prompt, str) else json.dumps(prompt, default=str, sort_keys=True),
            "response_text": response_text, "parsed": None if parsed is None else _json(parsed),
            "model_requested": model_requested, "model_served": model_served, "request_id": request_id,
            "usage": None if usage is None else json.dumps(usage, default=str, sort_keys=True),
            "stop_reason": stop_reason})

    def log_signal(self, *, session_date: Any, ticker: str, strategy: str, signal: Any, strength: Any,
                   reason: str | None) -> int:
        """Insert one strategy-signal row."""
        f = lambda v: None if v is None or (isinstance(v, float) and v != v) else float(v)  # noqa: E731
        return self._insert("signals", {"session_date": str(pd.Timestamp(session_date).date()), "ticker": ticker,
                                        "strategy": strategy, "signal": f(signal), "strength": f(strength),
                                        "reason": reason})

    def log_decision(self, *, session_date: Any, ticker: str, system: str, action: str, outcome: str,
                     reason: str | None, values: dict[str, Any]) -> int:
        """Insert one decision row (policy action + what the runner did with it)."""
        return self._insert("decisions", {"session_date": str(pd.Timestamp(session_date).date()), "ticker": ticker,
                                          "system": system, "action": action, "outcome": outcome,
                                          "reason": reason, "decision_values": _json(values)})

    def log_order_event(self, *, order_id: int | None, session_date: Any, ticker: str | None, side: str | None,
                        quantity: float | None, status: str, actor: str, values: dict[str, Any],
                        message: str) -> int:
        """Insert one order-event row."""
        d = None if session_date is None else str(pd.Timestamp(session_date).date())
        return self._insert("order_events", {"order_id": order_id, "session_date": d, "ticker": ticker, "side": side,
                                             "quantity": None if quantity is None else float(quantity),
                                             "status": status, "actor": actor, "event_values": _json(values),
                                             "message": message})

    def log_control(self, *, event: str, actor: str, values: dict[str, Any], message: str) -> int:
        """Insert one control-event row (kill switch, approvals, mode)."""
        return self._insert("control_events", {"event": event, "actor": actor, "event_values": _json(values),
                                               "message": message})

    def log_config_snapshot(self, *, config_hash: str, config: dict[str, Any], operations_hash: str | None,
                            operations: dict[str, Any] | None, code_version: str | None) -> int:
        """Insert one config snapshot."""
        return self._insert("config_snapshots", {
            "config_hash": config_hash, "config_json": _json(config), "operations_hash": operations_hash,
            "operations_json": None if operations is None else _json(operations), "code_version": code_version})

    def log_signals_bulk(self, rows: list[dict[str, Any]]) -> int:
        """Insert many signal rows in one transaction (keys as in :meth:`log_signal`)."""
        f = lambda v: None if v is None or (isinstance(v, float) and v != v) else float(v)  # noqa: E731
        return self._insert_many("signals", [
            {"session_date": str(pd.Timestamp(r["session_date"]).date()), "ticker": r["ticker"],
             "strategy": r["strategy"], "signal": f(r["signal"]), "strength": f(r["strength"]),
             "reason": r.get("reason"), **{k: _ctx_value(k, r[k]) for k in CONTEXT_FIELDS if k in r}}
            for r in rows])

    def log_decisions_bulk(self, rows: list[dict[str, Any]]) -> int:
        """Insert many decision rows in one transaction (keys as in :meth:`log_decision`)."""
        return self._insert_many("decisions", [
            {"session_date": str(pd.Timestamp(r["session_date"]).date()), "ticker": r["ticker"],
             "system": r["system"], "action": r["action"], "outcome": r["outcome"], "reason": r.get("reason"),
             "decision_values": _json(r.get("values", {})),
             **{k: _ctx_value(k, r[k]) for k in CONTEXT_FIELDS if k in r and k != "system"}}
            for r in rows])

    def log_run(self, *, command: str, event: str, status: str | None, config_hash: str | None,
                operations_hash: str | None, freezes: int | None, locked_calls: int | None,
                code_version: str | None, detail: dict[str, Any]) -> int:
        """Insert one run row (``event`` = start / end)."""
        return self._insert("runs", {"command": command, "event": event, "status": status,
                                     "config_hash": config_hash, "operations_hash": operations_hash,
                                     "freezes": freezes, "locked_calls": locked_calls,
                                     "code_version": code_version, "detail": _json(detail)})

    def table(self, name: str) -> pd.DataFrame:
        """All rows of one audit table (read-only)."""
        if name not in TABLES:
            raise ValueError(f"unknown audit table {name!r}")
        return pd.read_sql_query(f"SELECT * FROM {name} ORDER BY id", self._conn)

    def count(self, name: str) -> int:
        """Number of rows in one audit table."""
        if name not in TABLES:
            raise ValueError(f"unknown audit table {name!r}")
        return int(self._conn.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0])

    def recent(self, name: str, limit: int = 200, run_id_like: str | None = None) -> pd.DataFrame:
        """The latest ``limit`` rows of one table (newest first), optionally filtered by run id."""
        if name not in TABLES:
            raise ValueError(f"unknown audit table {name!r}")
        q, params = f"SELECT * FROM {name}", []
        if run_id_like:
            q += " WHERE run_id LIKE ?"
            params.append(f"%{run_id_like}%")
        q += " ORDER BY id DESC LIMIT ?"
        params.append(int(limit))
        return pd.read_sql_query(q, self._conn, params=params)

    def group_counts(self, name: str, column: str) -> pd.DataFrame:
        """Row counts by one column (e.g. rejections by rule)."""
        if name not in TABLES:
            raise ValueError(f"unknown audit table {name!r}")
        cols = {r[1] for r in self._conn.execute(f"PRAGMA table_info({name})")}
        if column not in cols:
            raise ValueError(f"{name} has no column {column!r}")
        return pd.read_sql_query(f"SELECT {column}, COUNT(*) AS n FROM {name} GROUP BY {column} ORDER BY n DESC",
                                 self._conn)

    def rejections(self) -> pd.DataFrame:
        """All rejection rows."""
        return pd.read_sql_query("SELECT * FROM rejections ORDER BY id", self._conn)

    def events(self) -> pd.DataFrame:
        """All risk-event rows."""
        return pd.read_sql_query("SELECT * FROM risk_events ORDER BY id", self._conn)

    def runs_status(self) -> pd.DataFrame:
        """One row per run id: command, parent, start and end time, final status
        (``completed`` / ``ok`` / ``exit N`` / ``error``, or ``incomplete`` when no end row exists)."""
        r = pd.read_sql_query("SELECT run_id, command, event, status, logged_at_utc, parent_run_id FROM runs "
                              "ORDER BY id", self._conn)
        if r.empty:
            return pd.DataFrame(columns=["run_id", "command", "parent_run_id", "started", "ended", "status"])
        start = r[r["event"] == "start"].groupby("run_id").agg(command=("command", "first"),
                                                             parent_run_id=("parent_run_id", "first"),
                                                             started=("logged_at_utc", "first"))
        end = r[r["event"] == "end"].groupby("run_id").agg(ended=("logged_at_utc", "last"), status=("status", "last"))
        out = start.join(end, how="left").reset_index()
        out["status"] = out["status"].fillna("incomplete")
        return out.sort_values("started")

    def completed_runs(self, prefix: str | None = None) -> list[str]:
        """Run ids that finished cleanly (oldest first), optionally only those starting with ``prefix``."""
        s = self.runs_status()
        s = s[s["status"].isin([COMPLETED, "ok"])]
        ids = [str(x) for x in s["run_id"]]
        return [x for x in ids if prefix is None or x.startswith(prefix)]

    def finish(self, status: str = COMPLETED) -> None:
        """Write this run's ``end`` row (once). Called by :meth:`close`."""
        if self._registered and not self._ended and self.run_id and self.run_id != parent_run():
            self._ended = True
            self._write("runs", {"command": f"child:{self.run_id.split('_')[0]}", "event": "end", "status": status,
                                 "detail": _json({})})

    def close(self) -> None:
        """Mark the run completed (if it wrote anything) and close the connection."""
        self.finish()
        self._conn.close()
