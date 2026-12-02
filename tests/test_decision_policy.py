"""Decision policy: locked rules from config, vote counting, conflicts, warm-up, no look-ahead."""

from __future__ import annotations

import copy

import numpy as np
import pandas as pd
import pytest

from src.config import load_config
from src.engine.decision_policy import ENTER, EXIT, HOLD, DecisionPolicy, PolicyAdapter, PolicyConfigError, PolicyRules
from src.strategies.base import WARMUP_REASON
from src.strategies.registry import REGISTRY
from tests.lookahead import lookahead_violations

CFG = load_config()
VOTERS = [n for n in REGISTRY if n not in ("vwap", "ma_crossover_fast")]


def table(rows: list[dict[str, tuple[int, float]]], warm: set[str] | None = None) -> pd.DataFrame:
    """rows: per day {strategy: (signal, strength)}; unspecified strategies are (0, 0)."""
    dates = pd.bdate_range("2020-01-01", periods=len(rows))
    out = []
    for d, row in zip(dates, rows):
        for n in REGISTRY:
            s, st = row.get(n, (0, 0.0))
            out.append({"date": d, "strategy": n, "signal": s, "strength": st,
                        "reason": WARMUP_REASON if warm and n in warm else "x",
                        "target_position": max(s, 0)})
    return pd.DataFrame(out)


def votes(n_long: int, n_exit: int, strength: float = 0.8) -> dict:
    row = {}
    for v in VOTERS[:n_long]:
        row[v] = (1, strength)
    for v in VOTERS[n_long:n_long + n_exit]:
        row[v] = (-1, 0.9)
    return row


def test_voters_are_nine_primaries_without_vwap_or_variant():
    r = PolicyRules.from_config(CFG)
    assert list(r.voters) == VOTERS and len(r.voters) == 9


def test_thresholds_read_from_locked_config():
    r = PolicyRules.from_config(CFG)
    dp = CFG["decision_policy"]
    assert (r.min_long_votes, r.min_avg_strength, r.max_exit_votes, r.min_exit_votes) == (
        dp["entry"]["min_long_votes"], dp["entry"]["min_avg_strength"],
        dp["entry"]["max_exit_votes"], dp["exit"]["min_exit_votes"])


@pytest.mark.parametrize("n_long,n_exit,strength,entry,conflict,exit_", [
    (4, 0, 0.8, True, False, False),    # exactly 4 long votes
    (3, 0, 0.9, False, False, False),   # one vote short
    (4, 0, 0.5, True, False, False),    # strength exactly at 0.5
    (4, 0, 0.49, False, False, False),  # strength just below
    (4, 2, 0.8, True, False, False),    # 2 exit votes still allowed
    (4, 3, 0.8, False, True, False),    # 3 exit votes -> conflict, no trade
    (5, 4, 0.8, False, True, True),     # 4 exit votes -> exit condition
    (0, 4, 0.0, False, False, True),
    (9, 0, 1.0, True, False, False),
])
def test_entry_exit_conflict_rules(n_long, n_exit, strength, entry, conflict, exit_):
    c = DecisionPolicy(CFG).evaluate(table([votes(n_long, n_exit, strength)])).iloc[0]
    assert (bool(c["entry_condition"]), bool(c["conflict"]), bool(c["exit_condition"])) == (entry, conflict, exit_)
    assert c["long_votes"] == n_long and c["exit_votes"] == n_exit


def test_avg_strength_is_over_long_voters_only():
    # 4 long voters at 0.6 and 5 neutral voters: average over long voters = 0.6 (passes);
    # averaged over all 9 it would be 0.27 (fails).
    c = DecisionPolicy(CFG).evaluate(table([votes(4, 0, 0.6)])).iloc[0]
    assert c["avg_long_strength"] == pytest.approx(0.6) and c["entry_condition"]


def test_non_voters_are_ignored():
    row = votes(3, 0, 0.9)
    row["vwap"] = (1, 1.0)
    row["ma_crossover_fast"] = (1, 1.0)
    c = DecisionPolicy(CFG).evaluate(table([row])).iloc[0]
    assert c["long_votes"] == 3 and not c["entry_condition"]


def test_no_entry_until_all_voters_live():
    c = DecisionPolicy(CFG).evaluate(table([votes(8, 0, 0.9)], warm={"momentum"})).iloc[0]
    assert not c["all_live"] and not c["entry_condition"] and c["n_live"] == 8


def test_missing_voter_row_blocks_entry():
    t = table([votes(6, 0, 0.9)])
    t = t[t["strategy"] != "rsi"]
    c = DecisionPolicy(CFG).evaluate(t).iloc[0]
    assert not c["all_live"] and not c["entry_condition"]


def test_decide_and_hold_zone():
    pol = DecisionPolicy(CFG)
    cond = pol.evaluate(table([votes(5, 0), votes(0, 0), votes(0, 3), votes(1, 4)]))
    assert pol.decide(cond.iloc[0], is_long=False)[0] == ENTER
    assert pol.decide(cond.iloc[0], is_long=True)[0] == HOLD
    assert pol.decide(cond.iloc[1], is_long=True)[0] == HOLD      # zero long votes: still hold (#3)
    assert pol.decide(cond.iloc[2], is_long=True)[0] == HOLD      # 3 exit votes < 4
    assert pol.decide(cond.iloc[3], is_long=True)[0] == EXIT
    assert pol.decide(cond.iloc[3], is_long=False)[0] == HOLD
    assert list(pol.target_path(cond)) == [1, 1, 1, 0]


def test_changing_config_changes_policy():
    c2 = copy.deepcopy(CFG)
    c2["decision_policy"]["entry"]["min_long_votes"] = 5
    t = table([votes(4, 0)])
    assert DecisionPolicy(CFG).evaluate(t)["entry_condition"].iloc[0]
    assert not DecisionPolicy(c2).evaluate(t)["entry_condition"].iloc[0]


def test_invalid_policy_config_rejected():
    c2 = copy.deepcopy(CFG)
    c2["decision_policy"]["entry"]["max_exit_votes"] = 4
    with pytest.raises(PolicyConfigError):
        PolicyRules.from_config(c2)
    c3 = copy.deepcopy(CFG)
    c3["decision_policy"]["entry"]["min_long_votes"] = 10
    with pytest.raises(PolicyConfigError):
        PolicyRules.from_config(c3)


def test_policy_no_lookahead(market):
    v = lookahead_violations(PolicyAdapter(CFG), market, n_cuts=12, seed=5)
    assert not v, "\n".join(v[:10])


def test_policy_reaches_entry_on_synthetic_market(market):
    """Guards against a vacuous look-ahead test: the policy must actually trade here."""
    out = PolicyAdapter(CFG).generate(market)
    assert out["signal"].diff().abs().sum() >= 2
