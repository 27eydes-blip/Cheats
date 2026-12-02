"""Parameter-perturbation robustness check (client decision #9). DEVELOPMENT data only.

Each numeric strategy parameter is changed ONE AT A TIME to x0.8, x0.9, x1.1, x1.2
(integers rounded, moved by at least 1; combinations the strategy rejects as
invalid are skipped and counted). Each perturbed strategy is run on its own and
inside the combined system. The policy's four numbers are perturbed by +/-1 vote
and +/-0.1 strength. Results are REPORTED ONLY; nothing is ever adopted.
"""

from __future__ import annotations

import copy
from typing import Any, Iterator

NON_NUMERIC = {"variant_of", "label", "exclude_from_headline", "require_close_above_open"}
FACTORS = (0.8, 0.9, 1.1, 1.2)


def perturbed_values(value: float | int, factors: tuple[float, ...] = FACTORS) -> list[tuple[float, float | int]]:
    """(factor, new value) pairs. Integers are rounded and moved by at least 1;
    a zero float cannot be scaled and is skipped."""
    out = []
    for f in factors:
        if isinstance(value, bool):
            continue
        if isinstance(value, int):
            new = int(round(value * f))
            if new == value:
                new = value + (1 if f > 1 else -1)
            if new < 0:
                continue
        else:
            if value == 0:
                continue
            new = float(value) * f
        out.append((f, new))
    return out


def strategy_perturbations(cfg: dict[str, Any], name: str) -> Iterator[tuple[str, float, Any, dict[str, Any]]]:
    """Yield (param, factor, new_value, perturbed_cfg) for one strategy."""
    for param, value in cfg["strategies"][name].items():
        if param in NON_NUMERIC or not isinstance(value, (int, float)) or isinstance(value, bool):
            continue
        for f, new in perturbed_values(value):
            c = copy.deepcopy(cfg)
            c["strategies"][name][param] = new
            yield param, f, new, c


def policy_perturbations(cfg: dict[str, Any]) -> Iterator[tuple[str, str, Any, dict[str, Any]]]:
    """Yield (param, change, new_value, perturbed_cfg) for the decision policy."""
    dp = cfg["decision_policy"]
    items = [("entry", "min_long_votes", 1), ("entry", "max_exit_votes", 1),
             ("exit", "min_exit_votes", 1), ("entry", "min_avg_strength", 0.1)]
    for section, key, step in items:
        for sign in (-1, 1):
            c = copy.deepcopy(cfg)
            new = dp[section][key] + sign * step
            if isinstance(step, float):
                new = round(new, 10)
            c["decision_policy"][section][key] = new
            yield key, f"{'+' if sign > 0 else '-'}{step}", new, c
