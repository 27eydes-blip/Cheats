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
