"""Rejection counts that separate repeated daily refusals from distinct trade ideas (audit fix M1).

The risk engine writes one rejection row per session on which it refuses a trade. When the
drawdown breaker has tripped (it stays tripped by client decision), the same entry signal is
refused again every session it persists, so the ROW count grows by the day and says little
about how many trades were actually blocked. Three counts are therefore reported:

* ``rows``     - audit rows (one per refused proposal per session);
* ``intents``  - unique rejected trade intents: a run of rejections of the same rule for the same
                 run, system, breaker mode, period, window, ticker and side on CONSECUTIVE exchange
                 sessions (XNYS calendar) counts once;
* ``breaker_trips`` - drawdown-breaker trips (``drawdown_breaker_tripped`` risk events).
"""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from src.data.calendar import trading_sessions

KEY = ("run_id", "system", "breaker", "period", "window", "ticker", "side", "rule")
TRIP = "drawdown_breaker_tripped"


def _sessions_index(dates: pd.Series) -> np.ndarray:
    d = pd.to_datetime(dates)
    cal = trading_sessions(d.min(), d.max())
    pos = cal.get_indexer(d)
    # a date that is not a session (should not happen) is placed by search so it never joins a streak wrongly
    miss = pos < 0
    if miss.any():
        pos = pos.astype(float)
        pos[miss] = cal.searchsorted(d[miss]) - 0.5
    return np.asarray(pos, dtype=float)


def intent_ids(rej: pd.DataFrame) -> pd.Series:
    """An integer per row; rows with the same value are one rejected trade intent."""
    if rej.empty:
        return pd.Series([], dtype=int)
    df = rej.copy()
    for k in KEY:
        if k not in df:
            df[k] = None
    df["_s"] = _sessions_index(df["decision_date"])
    keys = list(KEY)
    df[keys] = df[keys].astype(str)
    df = df.sort_values([*keys, "_s"], kind="stable")
    same = (df[keys] == df[keys].shift()).all(axis=1) & (df["_s"] - df["_s"].shift() == 1)
    return (~same).cumsum().reindex(rej.index)


def summarize(rej: pd.DataFrame, events: pd.DataFrame | None = None) -> pd.DataFrame:
    """Per rule: rows, unique intents; a TOTAL line; breaker trips on the drawdown_breaker line."""
    cols = ["rule", "rows", "intents", "breaker_trips"]
    if rej.empty:
        out = pd.DataFrame(columns=cols)
    else:
        df = rej.assign(_i=intent_ids(rej).to_numpy())
        out = df.groupby("rule").agg(rows=("rule", "size"), intents=("_i", "nunique")).reset_index()
        out["breaker_trips"] = pd.NA
        out = out.sort_values("rows", ascending=False)
    trips = 0 if events is None or events.empty else int((events["event"] == TRIP).sum())
    if "drawdown_breaker" in set(out["rule"]):
        out.loc[out["rule"] == "drawdown_breaker", "breaker_trips"] = trips
    total = {"rule": "TOTAL", "rows": int(out["rows"].sum()) if len(out) else 0,
             "intents": int(out["intents"].sum()) if len(out) else 0, "breaker_trips": trips}
    return pd.concat([out, pd.DataFrame([total])], ignore_index=True)[cols]


def totals(rej: pd.DataFrame, events: pd.DataFrame | None = None) -> dict[str, Any]:
    """``{"rows", "intents", "breaker_trips"}`` over everything given."""
    t = summarize(rej, events).iloc[-1]
    return {"rows": int(t["rows"]), "intents": int(t["intents"]), "breaker_trips": int(t["breaker_trips"])}


def from_phase5_results(results: list[dict[str, Any]]) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Rejection and risk-event frames from in-memory Phase 5 results (as the audit log would hold them)."""
    def frame(kind: str) -> pd.DataFrame:
        rows = [{"system": x["system"], "breaker": "on" if x["breaker"] else "off", "period": r["period"],
                 "window": f"{r['start']}..{r['end']}", **{k: v for k, v in x.items() if k not in ("system", "breaker")}}
                for r in results for x in r.get(kind, [])]
        return pd.DataFrame(rows)
    return frame("rejections"), frame("risk_events")


def latest_completed(audit: Any, prefix: str) -> tuple[str | None, pd.DataFrame, pd.DataFrame]:
    """Rejections and risk events of the latest COMPLETED run whose id starts with ``prefix``
    (an aborted or duplicated earlier run is never mixed in)."""
    ids = audit.completed_runs(prefix)
    if not ids:
        return None, pd.DataFrame(), pd.DataFrame()
    rid = ids[-1]
    q = lambda t: pd.read_sql_query(f"SELECT * FROM {t} WHERE run_id = ?", audit._conn, params=[rid])  # noqa: E731
    return rid, q("rejections"), q("risk_events")
