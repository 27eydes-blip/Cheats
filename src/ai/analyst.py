"""Claude analysis layer (research summaries only).

Claude NEVER places orders and has NO connection to the paper broker or any execution
path: this package imports nothing from ``src.paper``, the backtester, the risk engine or
the sizer (a test walks the import graph to prove it). Claude receives deterministic JSON
and returns JSON that is validated against a schema AND checked against that input;
anything that fails is discarded, logged, and replaced by a graceful "AI unavailable"
result. The whole system works with the AI layer switched off (the default).

Every call - including disabled / unavailable / failed ones - is written to the audit
log with the full prompt, the raw response, the model requested and the model that
actually served it, the request id and token usage.

The API key is read from the environment variable named in ``ai.api_key_env``
(never from a file in the repository).
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from typing import Any, Callable, Mapping

from pydantic import BaseModel, ValidationError

from src.ai.schemas import (BacktestReview, MarketAnalysis, api_schema, check_backtest_review,
                            check_market_analysis)
from src.logging_utils.audit_log import AuditLog

FALLBACK_BETA = "server-side-fallback-2026-07-01"

SYSTEM_PROMPT = """You are the research analyst inside ONYX MERIDIAN, a backtesting and paper-trading \
research tool. Deterministic code computes every signal, decision and risk check; you only explain them.

Rules:
- Use only the data in the user message. Do not use outside knowledge about prices, news or companies.
- You cannot place, approve, size or cancel orders, and nothing you write is used to make a trading \
decision. Do not tell anyone to buy or sell.
- Name only strategies or systems that appear in the input, spelled exactly as in the input.
- Be plain and honest. A strategy that failed validation has failed; say so. Never imply profitability.
- Reply with JSON that matches the requested schema and nothing else."""

MARKET_TASK = """Summarise today's signals for the research log.
- summary: 2-5 plain sentences on what the signals and the decision policy say today and what the \
system did (in research_only mode it places no orders).
- agreeing_strategies: strategies whose signal today points the same way as the majority view.
- conflicting_strategies: strategies whose signal today points against the majority view.
- key_risks: concrete risks visible in the input (risk-engine state, data issues, failed validation, \
conflicting votes, volatility).
- confidence_notes: how much weight the signals deserve, citing validation status.

INPUT:
"""

REVIEW_TASK = """Write a plain-English review of these backtest results for a non-technical client.
- summary: 2-4 sentences.
- beat_buy_and_hold: exactly the systems listed in the input field beat_buy_and_hold (it may be empty).
- did_not_beat_buy_and_hold: the other systems.
- key_caveats: the limitations that matter most (from the input notes and numbers).
- plain_english_review: one or two short paragraphs. State plainly whether any strategy has shown an edge.

INPUT:
"""

DISABLED, UNAVAILABLE, OK = "disabled", "unavailable", "ok"
FALLBACK_TEXT = "AI analysis unavailable; the deterministic signals, decisions and risk checks are unaffected."


@dataclass(frozen=True)
class AIResult:
    """Outcome of one AI request. ``data`` is set only when ``status == "ok"``."""

    purpose: str
    status: str
    detail: str
    data: BaseModel | None = None
    model_served: str | None = None
    call_id: int | None = None

    @property
    def ok(self) -> bool:
        """True only for a schema-valid, semantically checked response."""
        return self.status == OK and self.data is not None

    def display(self) -> str:
        """Text for logs / dashboards: the summary, or the fallback message."""
        return getattr(self.data, "summary", FALLBACK_TEXT) if self.ok else f"{FALLBACK_TEXT} ({self.status}: {self.detail})"


def _usage(resp: Any) -> Any:
    u = getattr(resp, "usage", None)
    if u is None:
        return None
    return u.model_dump() if hasattr(u, "model_dump") else dict(getattr(u, "__dict__", {}))


class Analyst:
    """Calls Claude for research summaries. Construct with ``client=`` in tests (fake client).

    Args:
        cfg: Configuration merged with ``config/operations.yaml`` (see ``src.operations``).
        audit: Audit log; every call is recorded there.
        client: An Anthropic-compatible client. ``None`` -> built from the environment key
            when the AI layer is enabled.
        env: Environment mapping (tests pass a dict).
    """

    def __init__(self, cfg: dict[str, Any], audit: AuditLog | None = None, client: Any = None,
                 env: Mapping[str, str] | None = None) -> None:
        ai = cfg["ai"]
        self.enabled = bool(ai.get("enabled", False))
        self.model = str(ai["model"])
        self.effort = str(ai.get("effort", "medium"))
        self.max_tokens = int(ai.get("max_tokens", 4000))
        self.timeout = float(ai.get("timeout_seconds", 120))
        self.refusal_fallback = bool(ai.get("refusal_fallback", True))
        self.key_env = str(ai.get("api_key_env", "ANTHROPIC_API_KEY"))
        self.audit = audit
        self._env = os.environ if env is None else env
        self._client = client

    # ------------------------------------------------------------------ public
    def availability(self) -> tuple[bool, str]:
        """(usable, reason)."""
        if not self.enabled:
            return False, "AI layer disabled in config (ai.enabled: false)"
        if self._client is None and not self._env.get(self.key_env):
            return False, f"no API key in environment variable {self.key_env}"
        return True, "ready"

    def market_analysis(self, context: dict[str, Any]) -> AIResult:
        """Research summary of today's signals (validated against ``MarketAnalysis``)."""
        return self._call("market_analysis", MARKET_TASK, context, MarketAnalysis,
                          lambda a: check_market_analysis(a, context))

    def backtest_review(self, facts: dict[str, Any]) -> AIResult:
        """Plain-English review of backtest results (validated against ``BacktestReview``)."""
        return self._call("backtest_review", REVIEW_TASK, facts, BacktestReview,
                          lambda r: check_backtest_review(r, facts))

    # ----------------------------------------------------------------- private
    def _client_or_none(self) -> Any:
        if self._client is None:
            import anthropic                                # imported only when actually used
            self._client = anthropic.Anthropic(api_key=self._env[self.key_env], timeout=self.timeout,
                                               max_retries=2)
        return self._client

    def _log(self, purpose: str, status: str, detail: str, prompt: Any, text: str | None = None,
             parsed: Any = None, served: str | None = None, request_id: str | None = None,
             usage: Any = None, stop_reason: str | None = None) -> int | None:
        if self.audit is None:
            return None
        return self.audit.log_ai_call(purpose=purpose, status=status, detail=detail, prompt=prompt,
                                      response_text=text, parsed=parsed, model_requested=self.model,
                                      model_served=served, request_id=request_id, usage=usage,
                                      stop_reason=stop_reason)

    def _call(self, purpose: str, task: str, payload: dict[str, Any], model_cls: type[BaseModel],
              semantic: Callable[[Any], list[str]]) -> AIResult:
        user = task + json.dumps(payload, indent=1, sort_keys=True, default=str)
        request = {"model": self.model, "max_tokens": self.max_tokens, "system": SYSTEM_PROMPT,
                   "messages": [{"role": "user", "content": user}],
                   "output_config": {"effort": self.effort,
                                     "format": {"type": "json_schema", "schema": api_schema(model_cls)}}}
        usable, why = self.availability()
        if not usable:
            status = DISABLED if not self.enabled else UNAVAILABLE
            return AIResult(purpose, status, why, call_id=self._log(purpose, status, why, request))
        try:
            client = self._client_or_none()
            if self.refusal_fallback:
                resp = client.beta.messages.create(betas=[FALLBACK_BETA], fallbacks="default", **request)
            else:
                resp = client.messages.create(**request)
        except Exception as e:                              # network, auth, rate limit, bad request ...
            detail = f"{type(e).__name__}: {e}"[:500]
            return AIResult(purpose, "error", detail, call_id=self._log(purpose, "error", detail, request))

        served = getattr(resp, "model", None)
        rid = getattr(resp, "_request_id", None) or getattr(resp, "id", None)
        stop = getattr(resp, "stop_reason", None)
        text = "".join(getattr(b, "text", "") for b in (getattr(resp, "content", None) or [])
                       if getattr(b, "type", None) == "text")
        meta = {"text": text, "served": served, "request_id": rid, "usage": _usage(resp), "stop_reason": stop}

        def fail(status: str, detail: str) -> AIResult:
            return AIResult(purpose, status, detail, model_served=served,
                            call_id=self._log(purpose, status, detail, request, **meta))

        if stop == "refusal":
            sd = getattr(resp, "stop_details", None)
            return fail("refusal", f"model declined ({getattr(sd, 'category', None)})")
        if stop == "max_tokens":
            return fail("schema_invalid", "response cut off at max_tokens")
        try:
            data = model_cls.model_validate(json.loads(text))
        except (json.JSONDecodeError, ValidationError, TypeError) as e:
            return fail("schema_invalid", f"{type(e).__name__}: {str(e)[:400]}")
        problems = semantic(data)
        if problems:
            return fail("semantic_invalid", "; ".join(problems)[:500])
        cid = self._log(purpose, OK, "validated", request, parsed=data.model_dump(), **meta)
        return AIResult(purpose, OK, "validated", data=data, model_served=served, call_id=cid)
