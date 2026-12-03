"""Selection and position sizing at a rebalance (pure functions; data through the decision close only).

Steps: rank the eligible assets by score (highest first, ties broken by ticker name), keep the top N
or the top quantile, weight them (equal or inverse-volatility), cap each weight (excess is
redistributed to uncapped names; what cannot be placed stays in cash), then cap each group
(excess stays in cash, never moved to another group)."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

EPS = 1e-12


def select(scores: pd.Series, scfg: dict[str, Any]) -> list[str]:
    """Tickers to hold: the top N, or the top ``ceil(q x eligible)``; NaN scores are not eligible."""
    s = scores.dropna()
    if s.empty:
        return []
    order = sorted(s.index, key=lambda t: (-float(s[t]), str(t)))
    k = int(scfg["top_n"]) if scfg["method"] == "top_n" else int(math.ceil(float(scfg["top_quantile"]) * len(order)))
    return order[: max(0, min(k, len(order)))]


def volatility(closes: pd.Series, lookback: int) -> float:
    """Std of the last ``lookback`` daily close-to-close returns ending at the last row (NaN if too short)."""
    r = closes.dropna().pct_change().dropna().iloc[-lookback:]
    return float(r.std(ddof=1)) if len(r) >= lookback else float("nan")


def raw_weights(names: list[str], method: str, vols: dict[str, float] | None = None) -> dict[str, float]:
    """Equal weights, or weights proportional to 1/volatility (names without a volatility get 0)."""
    if not names:
        return {}
    if method == "equal_weight":
        return {t: 1.0 / len(names) for t in names}
    inv = {t: (1.0 / vols[t]) if vols and np.isfinite(vols.get(t, np.nan)) and vols[t] > 0 else 0.0 for t in names}
    tot = sum(inv.values())
    return {t: (v / tot if tot > 0 else 0.0) for t, v in inv.items()}


def cap_weights(w: dict[str, float], cap: float) -> dict[str, float]:
    """Cap every weight at ``cap``; redistribute the excess pro rata among uncapped names, repeatedly.
    The total never rises; what cannot be placed (all names at the cap) is left as cash."""
    w = {t: float(v) for t, v in w.items()}
    fixed: set[str] = set()
    for _ in range(len(w) + 1):
        over = {t for t, v in w.items() if v > cap + EPS}
        if not over:
            break
        excess = sum(w[t] - cap for t in over)
        for t in over:
            w[t] = cap
        fixed |= over
        free = {t: v for t, v in w.items() if t not in fixed and v > 0}
        base = sum(free.values())
        if base <= 0:
            break
        for t, v in free.items():
            w[t] = v + excess * v / base
    return w


def cap_groups(w: dict[str, float], groups: dict[str, str], cap: float) -> dict[str, float]:
    """Scale down every group whose total weight exceeds ``cap`` (the excess stays in cash)."""
    out = dict(w)
    tot: dict[str, float] = {}
    for t, v in w.items():
        tot[groups.get(t, t)] = tot.get(groups.get(t, t), 0.0) + v
    for g, v in tot.items():
        if v > cap + EPS:
            f = cap / v
            for t in w:
                if groups.get(t, t) == g:
                    out[t] = w[t] * f
    return out


def target_weights(selected: list[str], history: dict[str, pd.DataFrame], groups: dict[str, str],
                   pcfg: dict[str, Any]) -> tuple[dict[str, float], list[str]]:
    """Final weights for ``selected`` (fractions of the investable equity) and notes."""
    z, notes = pcfg["sizing"], []
    vols = None
    names = list(selected)
    if z["method"] == "volatility_scaled":
        vols = {t: volatility(history[t]["close"], int(z["vol_lookback"])) for t in names}
        short = [t for t in names if not np.isfinite(vols[t]) or vols[t] <= 0]
        if short:
            notes.append(f"no volatility over {z['vol_lookback']} sessions for {short}: weight 0 (cash)")
    w = raw_weights(names, z["method"], vols)
    w = cap_weights(w, float(z["max_position_pct"]))
    w = cap_groups(w, groups, float(pcfg["risk"]["max_group_pct"]))
    return w, notes
