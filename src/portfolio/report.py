"""Portfolio run diagnostics (mechanics only): exposure, turnover, holding periods and
per-position contribution. Nothing here judges performance.

Definitions
  exposure         invested market value at the close / equity at the close (gross, long-only).
  turnover         per rebalance: (buy + sell notional filled for it) / 2 / equity at the decision
                   close (one-way); annualised: total one-way traded notional / mean equity / years.
  holding period   one episode per ticker from the fill that opens it (0 -> >0 shares) to the fill that
                   closes it (back to 0), in sessions; still open at the end = flagged ``open``.
  contribution     per ticker: sell proceeds net of costs - buy cost incl. costs + dividends + cash in
                   lieu + (if still held) final value net of selling costs. Contributions + interest
                   = final equity - initial capital, exactly (a test checks the identity).
"""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from src.portfolio.engine import PortfolioResult


def exposure(res: PortfolioResult) -> pd.Series:
    """Gross invested fraction of equity at each close."""
    inv = res.values.sum(axis=1)
    eq = res.cash + inv            # mark-to-market equity (the final day's equity is net of selling costs)
    return (inv / eq).rename("exposure")


def turnover(res: PortfolioResult) -> dict[str, Any]:
    """Per-rebalance and annualised one-way turnover."""
    f = res.fills.assign(notional=lambda x: x["qty"] * x["fill"]) if len(res.fills) else res.fills
    idx = res.equity.index
    per = []
    for d in res.rebalances:
        nxt = idx[idx.get_loc(d) + 1] if idx.get_loc(d) + 1 < len(idx) else None
        traded = float(f.loc[(f["date"] == nxt) & f["reason"].str.startswith("rebalance"), "notional"].sum()) \
            if nxt is not None and len(f) else 0.0
        per.append({"decided": d, "one_way_turnover": traded / 2.0 / float(res.equity.loc[d])})
    total = float(f["notional"].sum()) if len(f) else 0.0
    years = max((idx[-1] - idx[0]).days / 365.25, 1e-9)
    return {"per_rebalance": pd.DataFrame(per, columns=["decided", "one_way_turnover"]),
            "annualised_one_way": total / 2.0 / float(res.equity.mean()) / years,
            "traded_notional": total}


def holding_periods(res: PortfolioResult) -> pd.DataFrame:
    """One row per position episode."""
    sh, idx, rows = res.shares, res.shares.index, []
    for t in sh.columns:
        held = (sh[t] > 0).to_numpy()
        i = 0
        while i < len(held):
            if held[i]:
                j = i
                while j + 1 < len(held) and held[j + 1]:
                    j += 1
                closed = j + 1 < len(held)
                rows.append({"ticker": t, "opened": idx[i], "closed": idx[j + 1] if closed else None,
                             "sessions": (j + 1 - i) if closed else (j - i + 1), "status": "closed" if closed else "open"})
                i = j + 1
            else:
                i += 1
    return pd.DataFrame(rows, columns=["ticker", "opened", "closed", "sessions", "status"])


def contribution(res: PortfolioResult) -> pd.DataFrame:
    """Per-ticker money contribution (see module docstring)."""
    out = {t: 0.0 for t in res.shares.columns}
    for r in res.fills.itertuples():
        gross = r.qty * r.fill
        out[r.ticker] += (gross - r.commission) if r.side == "SELL" else -(gross + r.commission)
    for r in res.cash_flows.itertuples():
        if r.kind in ("dividend", "cash_in_lieu"):
            out[r.ticker] += r.amount
    last = res.values.iloc[-1]
    for t, v in last.items():
        if v:
            out[t] += v - res.final_liquidation_cost.get(t, 0.0)
    df = pd.DataFrame({"ticker": list(out), "contribution": list(out.values())})
    return df.sort_values("ticker").reset_index(drop=True)


def interest(res: PortfolioResult) -> float:
    cf = res.cash_flows
    return float(cf.loc[cf["kind"] == "interest", "amount"].sum()) if len(cf) else 0.0


def summary(res: PortfolioResult) -> dict[str, Any]:
    """All diagnostics in one JSON-safe dict (no performance verdicts)."""
    ex = exposure(res)
    to = turnover(res)
    hp = holding_periods(res)
    return {"exposure_mean": float(ex.mean()), "exposure_max": float(ex.max()),
            "turnover_annualised_one_way": to["annualised_one_way"], "rebalances": len(res.rebalances),
            "holding_episodes": len(hp), "holding_sessions_median": float(hp["sessions"].median()) if len(hp) else np.nan,
            "positions_max": int((res.shares > 0).sum(axis=1).max()),
            "notes": res.notes["kind"].value_counts().to_dict() if len(res.notes) else {},
            "rejections": res.rejections["rule"].value_counts().to_dict() if len(res.rejections) else {}}
