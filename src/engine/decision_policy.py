"""Decision policy: fixed, pre-registered rules that combine strategy votes.

Every number comes from ``config.decision_policy`` (locked 2026-12-02, before
any validation or out-of-sample result existed). Nothing here is tuned.

Voters: the primary strategies (registered entries that are not a
``variant_of`` another) minus ``decision_policy.exclude_strategies``. With the
current config that is 9 voters (VWAP and the 20/50 MA variant do not vote).

Per session t (all from signals at the close of t):
* ``long_votes``  = voters with signal +1
* ``exit_votes``  = voters with signal -1 (client decision: -1 is the exit vote)
* ``avg_long_strength`` = mean strength of the voters voting +1 (client decision #1)
* ``all_live``   = every voter has left warm-up and produced a signal (client decision #2)

Rules:
* ENTRY condition: all_live AND long_votes >= min_long_votes AND
  avg_long_strength >= min_avg_strength AND exit_votes <= max_exit_votes.
* NO-TRADE (conflict): long_votes and strength would allow entry but
  exit_votes > max_exit_votes.
* EXIT condition: exit_votes >= min_exit_votes.
* Otherwise HOLD the current state (client decision #3: a long position is
  kept while fewer than min_exit_votes vote exit, even with no long votes).

The policy only proposes. The independent risk engine approves or rejects,
and the sizer sets quantities. Orders decided at the close of t fill at the
open of t+1.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from src.engine.signal_engine import run_signal_engine, to_wide
from src.strategies.base import WARMUP_REASON, latch
from src.strategies.registry import build_all, primary_names

ENTER, EXIT, HOLD = "ENTER", "EXIT", "HOLD"


class PolicyConfigError(ValueError):
    """Invalid decision-policy configuration."""


@dataclass(frozen=True)
class PolicyRules:
    """The locked numbers, read from config."""

    voters: tuple[str, ...]
    min_long_votes: int
    min_avg_strength: float
    max_exit_votes: int
    min_exit_votes: int

    @classmethod
    def from_config(cls, cfg: dict[str, Any]) -> "PolicyRules":
        """Build the rules from ``config.decision_policy``."""
        dp = cfg["decision_policy"]
        excluded = set(dp["exclude_strategies"])
        voters = tuple(n for n in primary_names(cfg) if n not in excluded)
        rules = cls(voters=voters,
                    min_long_votes=int(dp["entry"]["min_long_votes"]),
                    min_avg_strength=float(dp["entry"]["min_avg_strength"]),
                    max_exit_votes=int(dp["entry"]["max_exit_votes"]),
                    min_exit_votes=int(dp["exit"]["min_exit_votes"]))
        n = len(voters)
        if not 1 <= rules.min_long_votes <= n or not 1 <= rules.min_exit_votes <= n:
            raise PolicyConfigError(f"vote thresholds must be between 1 and {n} voters")
        if rules.max_exit_votes >= rules.min_exit_votes:
            raise PolicyConfigError("max_exit_votes must be < min_exit_votes "
                                    "(entry and exit conditions must be mutually exclusive)")
        if not 0 <= rules.min_avg_strength <= 1:
            raise PolicyConfigError("min_avg_strength must be in [0, 1]")
        return rules


class DecisionPolicy:
    """Applies the locked rules to the signal table."""

    def __init__(self, cfg: dict[str, Any]) -> None:
        self.rules = PolicyRules.from_config(cfg)

    def evaluate(self, signals: pd.DataFrame) -> pd.DataFrame:
        """Per-session votes and conditions (stateless, vectorized).

        Args:
            signals: Long signal table from the signal engine (may include non-voters).

        Returns:
            Indexed by date: n_live, all_live, long_votes, exit_votes,
            avg_long_strength, entry_condition, exit_condition, conflict, reason.
        """
        r = self.rules
        sub = signals[signals["strategy"].isin(r.voters)]
        sig = to_wide(sub, "signal").reindex(columns=list(r.voters))
        strength = to_wide(sub, "strength").reindex(columns=list(r.voters))
        live = (to_wide(sub, "reason").reindex(columns=list(r.voters)) != WARMUP_REASON) & sig.notna()

        long_mask = (sig == 1) & live
        exit_mask = (sig == -1) & live
        long_votes = long_mask.sum(axis=1).astype(int)
        exit_votes = exit_mask.sum(axis=1).astype(int)
        avg = strength.where(long_mask).mean(axis=1)          # NaN when nobody votes long
        n_live = live.sum(axis=1).astype(int)
        all_live = n_live == len(r.voters)

        votes_ok = (long_votes >= r.min_long_votes) & (avg >= r.min_avg_strength)
        entry = all_live & votes_ok & (exit_votes <= r.max_exit_votes)
        conflict = all_live & votes_ok & (exit_votes > r.max_exit_votes)
        exit_ = exit_votes >= r.min_exit_votes

        reason = np.select(
            [~all_live, entry, conflict, exit_],
            ["warm-up: not all voters live", "entry condition met", "no-trade: strategies conflict",
             "exit condition met"],
            default="no entry/exit condition")
        detail = [f"{rs} (long {lv}/{len(r.voters)}, exit {ev}, avg long strength "
                  f"{'n/a' if np.isnan(a) else f'{a:.2f}'}, live {nl})"
                  for rs, lv, ev, a, nl in zip(reason, long_votes, exit_votes, avg, n_live)]
        return pd.DataFrame({"n_live": n_live, "all_live": all_live, "long_votes": long_votes,
                             "exit_votes": exit_votes, "avg_long_strength": avg,
                             "entry_condition": entry, "exit_condition": exit_,
                             "conflict": conflict, "reason": detail}, index=sig.index)

    @staticmethod
    def decide(row: pd.Series, is_long: bool) -> tuple[str, str]:
        """Action for one session given the current position (before risk checks)."""
        if not is_long and bool(row["entry_condition"]):
            return ENTER, str(row["reason"])
        if is_long and bool(row["exit_condition"]):
            return EXIT, str(row["reason"])
        if is_long:
            return HOLD, f"hold long: {row['reason']}"
        return HOLD, f"stay flat: {row['reason']}"

    @staticmethod
    def target_path(conditions: pd.DataFrame) -> pd.Series:
        """Position path implied by the policy ALONE (no risk engine, no sizing).

        Used for diagnostics and causality tests; the backtester applies the
        risk engine on top of this.
        """
        return latch(conditions["entry_condition"], conditions["exit_condition"])


class PolicyAdapter:
    """``generate(df)`` wrapper (signal engine -> policy) for the no-look-ahead checker."""

    def __init__(self, cfg: dict[str, Any]) -> None:
        self.cfg = cfg
        self.policy = DecisionPolicy(cfg)
        self.strategies = build_all(cfg)
        self.name = "decision_policy"

    def generate(self, df: pd.DataFrame) -> pd.DataFrame:
        """Policy output as dated rows: signal = policy target, strength = avg long strength."""
        cond = self.policy.evaluate(run_signal_engine(df, self.strategies))
        tgt = self.policy.target_path(cond)
        return pd.DataFrame({"date": cond.index, "signal": tgt.to_numpy(),
                             "target_position": tgt.to_numpy(),
                             "strength": cond["avg_long_strength"].fillna(0.0).to_numpy(),
                             "reason": cond["reason"].to_numpy()})
