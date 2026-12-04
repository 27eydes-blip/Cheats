"""A read-only summary of the community rulesets (dashboard Rules page, DETECTION_REPORT).

Reads only JSON files Sentinel wrote (manifest, index, disabled list, groups);
never loads or compiles rules, so it is cheap to call on every page view.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from sentinel.config import Config
from sentinel.ruleset.gate import active_dir, read_json, staging_dir
from sentinel.ruleset.sync import LICENSE_NOTES, LICENSE_POLICY, OK, load_lock, lock_path
from sentinel.ruleset.tiers import DISABLED, TierPolicy, classify

TIER_ORDER = ("high", "suspicious", "informational", "disabled")


def _tiers(index: list[dict[str, Any]], disabled: set[str], policy: TierPolicy) -> dict[str, dict[str, int]]:
    out: dict[str, Counter[str]] = {}
    for entry in index:
        c = classify(entry, policy.overrides)
        tier = "disabled" if entry["id"] in disabled or c.tier == DISABLED else c.tier
        out.setdefault(entry["source"], Counter())[tier] += 1
    return {src: {t: cnt.get(t, 0) for t in TIER_ORDER} for src, cnt in sorted(out.items())}


def _set(directory: Any, policy: TierPolicy) -> dict[str, Any] | None:
    manifest = read_json(directory / "manifest.json")
    if not manifest:
        return None
    index = read_json(directory / "rules_index.json", []) or []
    disabled = read_json(directory / "disabled.json", {}) or {}
    groups = read_json(directory / "groups.json")
    tiers = _tiers(index, set(disabled), policy)
    totals = Counter()
    for counts in tiers.values():
        totals.update(counts)
    return {
        "version": manifest.get("version", "?"),
        "built_at": manifest.get("built_at", ""),
        "promoted_at": manifest.get("promoted_at", ""),
        "fpcheck": manifest.get("fpcheck") or {},
        "sources": manifest.get("sources", {}),
        "warnings": manifest.get("warnings", []),
        "rules": len(index),
        "tiers": tiers,
        "tier_totals": {t: totals.get(t, 0) for t in TIER_ORDER},
        "disabled": [{"id": rid, **d} for rid, d in sorted(disabled.items())],
        "groups": (groups or {}).get("rules_per_group", {}),
        "fp_report": read_json(directory / "fpcheck.json") or {},
    }


def overview(cfg: Config) -> dict[str, Any]:
    policy = TierPolicy.from_config(cfg.rules)
    try:
        lock = load_lock(lock_path(cfg))
    except Exception:  # a broken lockfile must not take the page down
        lock = {}
    licences = []
    for name, src in sorted(lock.items()):
        licences.append({
            "name": name, "repo": src.repo, "commit": src.commit, "license": src.license,
            "commercial_ok": LICENSE_POLICY.get(src.license) == OK,
            "note": LICENSE_NOTES.get(src.license, ""), "enabled": name in cfg.rules.sources,
        })
    return {
        "active": _set(active_dir(cfg), policy),
        "staging": _set(staging_dir(cfg), policy),
        "licences": licences,
        "configured_sources": list(cfg.rules.sources),
        "use_active": cfg.rules.use_active_ruleset,
        "prune_by_type": cfg.rules.prune_by_type,
        "policy": {"high_points": policy.high_points, "high_decisive": policy.high_decisive,
                   "suspicious_points": policy.suspicious_points, "overrides": dict(policy.overrides)},
    }
