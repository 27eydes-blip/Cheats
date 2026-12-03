"""Shared no-look-ahead checker used by the strategy tests.

For anything with a ``generate(df)`` method returning rows with a ``date``
column (a strategy, the signal engine, the decision policy, the risk engine),
at each cut point t it verifies that every output row dated up to and
including t is IDENTICAL when:
  1. all rows after t are removed (truncation);
  2. rows after t are shuffled (values permuted, dates kept);
  3. rows after t are replaced with random garbage prices and volumes.
Any difference means the strategy used information from after day t.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

COMPARE = ["signal", "target_position", "reason"]  # default columns; others via `columns`


def _diff(a: pd.DataFrame, b: pd.DataFrame) -> str | None:
    if len(a) != len(b):
        return f"length {len(a)} vs {len(b)}"
    for col in COMPARE:
        bad = a[col].to_numpy() != b[col].to_numpy()
        if bad.any():
            i = int(np.argmax(bad))
            return f"{col} differs at {a['date'].iloc[i].date()}: {a[col].iloc[i]!r} vs {b[col].iloc[i]!r}"
    if not np.allclose(a["strength"], b["strength"], rtol=1e-12, atol=1e-12):
        return "strength differs"
    return None


def lookahead_violations(strategy, df: pd.DataFrame, n_cuts: int, seed: int) -> list[str]:
    """Return human-readable violations (empty list = no look-ahead detected)."""
    rng = np.random.default_rng(seed)
    full = strategy.generate(df)
    n = len(df)
    cuts = sorted(set(rng.choice(np.arange(2, n - 1), size=min(n_cuts, n - 3), replace=False).tolist()))
    out: list[str] = []
    def upto(frame: pd.DataFrame, t: int) -> pd.DataFrame:
        return frame[frame["date"] <= df.index[t]].reset_index(drop=True)

    for t in cuts:
        ref = upto(full, t)

        trunc = strategy.generate(df.iloc[: t + 1])
        if (d := _diff(ref, upto(trunc, t))):
            out.append(f"truncate@{t}: {d}")

        shuffled = df.copy()
        perm = rng.permutation(np.arange(t + 1, n))
        shuffled.iloc[t + 1:] = df.iloc[perm].to_numpy()
        if (d := _diff(ref, upto(strategy.generate(shuffled), t))):
            out.append(f"shuffle@{t}: {d}")

        garbage = df.copy()
        m = n - t - 1
        base = rng.uniform(0.2, 5.0, m) * df["close"].iloc[t]
        garbage.iloc[t + 1:, garbage.columns.get_loc("close")] = base
        garbage.iloc[t + 1:, garbage.columns.get_loc("open")] = base * rng.uniform(0.9, 1.1, m)
        garbage.iloc[t + 1:, garbage.columns.get_loc("high")] = base * 1.2
        garbage.iloc[t + 1:, garbage.columns.get_loc("low")] = base * 0.8
        garbage.iloc[t + 1:, garbage.columns.get_loc("volume")] = rng.uniform(1, 1e9, m)
        if (d := _diff(ref, upto(strategy.generate(garbage), t))):
            out.append(f"replace@{t}: {d}")
    return out


# ----------------------------------------------------------------------- portfolio engine (Phase 10)
def _pf_upto(res, t, strict: bool) -> dict[str, object]:
    """Everything a portfolio run produced up to session ``t`` (before ``t`` if ``strict``)."""
    import pandas as pd  # noqa: F811
    keep = (lambda d: d < t) if strict else (lambda d: d <= t)
    rows = lambda df, col: df[df[col].map(keep)].reset_index(drop=True) if len(df) else df  # noqa: E731
    idx = [d for d in res.equity.index if keep(d)]
    return {"equity": res.equity.loc[idx], "cash": res.cash.loc[idx], "shares": res.shares.loc[idx],
            "orders": rows(res.orders, "decided"), "fills": rows(res.fills, "date"), "notes": rows(res.notes, "date"),
            "rejections": rows(res.rejections, "date").drop(columns=["values"], errors="ignore"),
            "rebalances": [d for d in res.rebalances if keep(d)]}


def _pf_diff(a: dict, b: dict) -> str | None:
    import pandas as pd  # noqa: F811
    for k in a:
        x, y = a[k], b[k]
        if isinstance(x, list):
            if x != y:
                return f"{k} differ"
            continue
        try:
            if isinstance(x, pd.DataFrame) and x.empty and y.empty:   # no rows: only the columns can differ
                if list(x.columns) != list(y.columns):
                    return f"{k}: columns differ"
                continue
            if isinstance(x, pd.Series):
                pd.testing.assert_series_equal(x, y, check_exact=True, check_names=False)
            else:
                pd.testing.assert_frame_equal(x.reset_index(drop=True) if k != "shares" else x,
                                              y.reset_index(drop=True) if k != "shares" else y, check_exact=True)
        except AssertionError as e:
            return f"{k}: {str(e).splitlines()[0]}"
    return None


def portfolio_lookahead_violations(run, bars: dict, scores: pd.DataFrame, n_cuts: int, seed: int) -> list[str]:
    """The shared no-look-ahead check applied to the portfolio engine.

    ``run(bars, scores, end)`` must return a :class:`PortfolioResult`. At each cut session t it checks
    that everything dated up to t (cash, holdings, orders decided, fills, notes, rejections, rebalance
    decisions; equity before t) is IDENTICAL when, for EVERY ticker and the scores:
      1. all rows after t are removed (truncation; equity at t then differs only by the end-of-window
         valuation, so equity is compared strictly before t and orders strictly before t);
      2. rows after t are shuffled;
      3. rows after t are replaced with random garbage prices, volumes and scores.
    """
    rng = np.random.default_rng(seed)
    end = max(b.index[-1] for b in bars.values())
    full = run(bars, scores, end)
    sess = full.equity.index
    cuts = sorted(set(rng.choice(np.arange(3, len(sess) - 2), size=min(n_cuts, len(sess) - 5), replace=False).tolist()))
    out: list[str] = []
    for i in cuts:
        t = sess[i]
        ref_s, ref = _pf_upto(full, t, True), _pf_upto(full, t, False)
        trunc = run({k: b.loc[:t] for k, b in bars.items()}, scores.loc[:t], t)
        if (d := _pf_diff(ref_s, _pf_upto(trunc, t, True))):
            out.append(f"truncate@{t.date()}: {d}")
        for mode in ("shuffle", "garbage"):
            nb = {}
            for k, b in bars.items():
                b2 = b.copy()
                after = b2.index > t
                m = int(after.sum())
                if m:
                    if mode == "shuffle":
                        b2.loc[after] = b2.loc[after].to_numpy()[rng.permutation(m)]
                    else:
                        lvl = float(b2["close"].loc[:t].iloc[-1]) if (~after).any() else 100.0
                        px = rng.uniform(0.2, 5.0, m) * lvl
                        for c in ("open", "high", "low", "close"):
                            if c in b2:
                                b2.loc[after, c] = px
                        if "volume" in b2:
                            b2.loc[after, "volume"] = rng.uniform(0, 1e7, m)
                nb[k] = b2
            sc = scores.copy()
            aft = sc.index > t
            if aft.any():
                sc.loc[aft] = (sc.loc[aft].to_numpy()[rng.permutation(int(aft.sum()))] if mode == "shuffle"
                               else rng.normal(size=(int(aft.sum()), sc.shape[1])))
            if (d := _pf_diff(ref, _pf_upto(run(nb, sc, end), t, False))):
                out.append(f"{mode}@{t.date()}: {d}")
    return out
