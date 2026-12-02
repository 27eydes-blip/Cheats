"""Response schemas for the AI analysis layer (pydantic).

Every AI response is validated twice before it is kept:

1. **Schema** - the JSON must match the model exactly (no extra keys, right types).
2. **Semantics** - the content must be consistent with the deterministic input it was
   given: it may only name strategies that exist in the input, may not list a strategy
   as both agreeing and conflicting, and a backtest review must report exactly the
   systems the deterministic results say beat buy-and-hold (no invented winners, no
   omitted ones).

A response that fails either check is discarded and logged; the caller gets the
"AI unavailable" fallback. Nothing in this module (or in ``src.ai``) can place, approve
or change an order - the AI layer has no import path to the paper broker (enforced by
a test).
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict

MAX_TEXT = 2000          # characters per free-text field
MAX_ITEMS = 15           # items per list


class MarketAnalysis(BaseModel):
    """Plain-language reading of the current signals (research only, never an order)."""

    model_config = ConfigDict(extra="forbid")

    summary: str
    agreeing_strategies: list[str]
    conflicting_strategies: list[str]
    key_risks: list[str]
    confidence_notes: str


class BacktestReview(BaseModel):
    """Plain-English review of deterministic backtest results."""

    model_config = ConfigDict(extra="forbid")

    summary: str
    beat_buy_and_hold: list[str]
    did_not_beat_buy_and_hold: list[str]
    key_caveats: list[str]
    plain_english_review: str


def api_schema(model: type[BaseModel]) -> dict[str, Any]:
    """JSON schema sent to the API (structured outputs): every field required, no extras."""
    schema = model.model_json_schema()
    schema["additionalProperties"] = False
    schema["required"] = list(schema["properties"])
    return schema


def _limits(obj: BaseModel) -> list[str]:
    problems = []
    for name, value in obj.model_dump().items():
        if isinstance(value, str) and len(value) > MAX_TEXT:
            problems.append(f"{name} longer than {MAX_TEXT} characters")
        if isinstance(value, list):
            if len(value) > MAX_ITEMS:
                problems.append(f"{name} has more than {MAX_ITEMS} items")
            if any(not isinstance(v, str) or not v.strip() or len(v) > MAX_TEXT for v in value):
                problems.append(f"{name} has an empty or over-long item")
        if isinstance(value, str) and not value.strip():
            problems.append(f"{name} is empty")
    return problems


def check_market_analysis(a: MarketAnalysis, context: dict[str, Any]) -> list[str]:
    """Semantic problems with a market analysis, given the context it was asked about."""
    known = set(context.get("strategies", []))
    problems = _limits(a)
    unknown = sorted((set(a.agreeing_strategies) | set(a.conflicting_strategies)) - known)
    if unknown:
        problems.append(f"names strategies not in the input: {unknown}")
    both = sorted(set(a.agreeing_strategies) & set(a.conflicting_strategies))
    if both:
        problems.append(f"lists strategies as both agreeing and conflicting: {both}")
    return problems


def check_backtest_review(r: BacktestReview, facts: dict[str, Any]) -> list[str]:
    """Semantic problems with a backtest review, given the deterministic facts."""
    problems = _limits(r)
    systems = set(facts.get("systems", []))
    truth = set(facts.get("beat_buy_and_hold", []))
    unknown = sorted((set(r.beat_buy_and_hold) | set(r.did_not_beat_buy_and_hold)) - systems)
    if unknown:
        problems.append(f"names systems not in the input: {unknown}")
    if set(r.beat_buy_and_hold) != truth:
        problems.append(f"beat_buy_and_hold {sorted(r.beat_buy_and_hold)} does not match the deterministic "
                        f"results {sorted(truth)}")
    if set(r.beat_buy_and_hold) & set(r.did_not_beat_buy_and_hold):
        problems.append("a system is listed as both beating and not beating buy-and-hold")
    return problems
