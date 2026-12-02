"""Phase 6: AI analysis layer. Runs WITHOUT an API key (fake client).

Covers: disabled / unavailable fallbacks, request shape (schema, model, effort, refusal
fallback), schema and semantic validation with every failure discarded and logged,
graceful handling of API errors and refusals, the deterministic backtest facts, the
import boundary (no path from src.ai to the paper broker or any execution code), and two
deliberate breakages that the tests must catch.
"""

from __future__ import annotations

import ast
import json
import shutil
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest

from src.ai import analyst as A
from src.ai import schemas as S
from src.ai.context import backtest_facts, market_context
from src.config import PROJECT_ROOT, load_config
from src.logging_utils.audit_log import AuditLog
from src.operations import load_operations

CFG = load_config()
STRATS = ["ma_crossover", "rsi", "macd"]
CONTEXT = {"strategies": STRATS, "ticker": "GOOG"}
GOOD = {"summary": "Two of three strategies are long; the policy did not enter.",
        "agreeing_strategies": ["ma_crossover", "rsi"], "conflicting_strategies": ["macd"],
        "key_risks": ["All systems failed validation."], "confidence_notes": "Low: no edge shown."}


class FakeClient:
    """Stands in for anthropic.Anthropic: records requests, returns canned responses."""

    def __init__(self, text: str | None = None, stop: str = "end_turn", model: str = "claude-sonnet-5-5",
                 error: Exception | None = None) -> None:
        self.requests: list[dict] = []
        self._text, self._stop, self._model, self._error = text, stop, model, error
        self.messages = SimpleNamespace(create=self._create)
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kw):
        self.requests.append(kw)
        if self._error:
            raise self._error
        content = [SimpleNamespace(type="thinking", thinking=""), SimpleNamespace(type="text", text=self._text or "")]
        return SimpleNamespace(id="msg_fake", _request_id="req_fake", model=self._model, content=content,
                               stop_reason=self._stop, stop_details=SimpleNamespace(category="cyber"),
                               usage=SimpleNamespace(model_dump=lambda: {"input_tokens": 10, "output_tokens": 5}))


def ops(enabled=True, **ai):
    cfg = load_operations(CFG)
    cfg["ai"].update({"enabled": enabled, **ai})
    return cfg


def analyst(client=None, enabled=True, env=None, **ai):
    audit = AuditLog(":memory:", run_id="test")
    return A.Analyst(ops(enabled, **ai), audit=audit, client=client, env=env if env is not None else {}), audit


# ------------------------------------------------------------------ fallbacks
def test_default_operations_keep_ai_off():
    assert load_operations(CFG)["ai"]["enabled"] is False
    assert load_operations(CFG)["ai"]["model"] == "claude-sonnet-5-5"


def test_disabled_never_calls_and_logs():
    fake = FakeClient(json.dumps(GOOD))
    an, audit = analyst(fake, enabled=False)
    r = an.market_analysis(CONTEXT)
    assert r.status == "disabled" and not r.ok and fake.requests == []
    assert "unavailable" in r.display()
    assert audit.table("ai_calls").status.tolist() == ["disabled"]


def test_enabled_without_key_is_unavailable_not_an_error():
    an, audit = analyst(None, enabled=True, env={})
    r = an.market_analysis(CONTEXT)
    assert r.status == "unavailable" and "ANTHROPIC_API_KEY" in r.detail
    assert audit.table("ai_calls").status.tolist() == ["unavailable"]


# ------------------------------------------------------------------ happy path
def test_valid_response_is_kept_and_fully_logged():
    fake = FakeClient(json.dumps(GOOD), model="claude-opus-4-8")         # e.g. served by a fallback model
    an, audit = analyst(fake)
    r = an.market_analysis(CONTEXT)
    assert r.ok and isinstance(r.data, S.MarketAnalysis) and r.model_served == "claude-opus-4-8"
    req = fake.requests[0]
    assert req["model"] == "claude-sonnet-5-5" and req["output_config"]["effort"] == "medium"
    assert req["output_config"]["format"]["schema"] == S.api_schema(S.MarketAnalysis)
    assert req["fallbacks"] == "default" and req["betas"] == [A.FALLBACK_BETA]
    assert "cannot place" in req["system"] and "GOOG" in req["messages"][0]["content"]
    row = audit.table("ai_calls").iloc[0]
    assert row.status == "ok" and row.model_requested == "claude-sonnet-5-5" and row.model_served == "claude-opus-4-8"
    assert row.request_id == "req_fake" and json.loads(row.response_text) == GOOD
    assert "GOOG" in row.prompt and json.loads(row.usage)["input_tokens"] == 10


def test_fallback_can_be_switched_off():
    fake = FakeClient(json.dumps(GOOD))
    an, _ = analyst(fake, refusal_fallback=False)
    assert an.market_analysis(CONTEXT).ok and "fallbacks" not in fake.requests[0]


def test_api_schema_is_strict():
    for m in (S.MarketAnalysis, S.BacktestReview):
        s = S.api_schema(m)
        assert s["additionalProperties"] is False and set(s["required"]) == set(m.model_fields)


# ------------------------------------------------------------------ every failure is discarded and logged
BAD = {
    "not_json": ("this is not json", "schema_invalid"),
    "missing_field": (json.dumps({k: v for k, v in GOOD.items() if k != "key_risks"}), "schema_invalid"),
    "extra_field": (json.dumps({**GOOD, "order": "BUY 100 GOOG"}), "schema_invalid"),
    "wrong_type": (json.dumps({**GOOD, "key_risks": "one string"}), "schema_invalid"),
    "invented_strategy": (json.dumps({**GOOD, "agreeing_strategies": ["ma_crossover", "astrology"]}), "semantic_invalid"),
    "agree_and_conflict": (json.dumps({**GOOD, "conflicting_strategies": ["rsi"]}), "semantic_invalid"),
    "too_long": (json.dumps({**GOOD, "summary": "x" * (S.MAX_TEXT + 1)}), "semantic_invalid"),
    "empty_summary": (json.dumps({**GOOD, "summary": "  "}), "semantic_invalid"),
}


@pytest.mark.parametrize("case", sorted(BAD))
def test_invalid_responses_are_discarded_and_logged(case):
    text, status = BAD[case]
    an, audit = analyst(FakeClient(text))
    r = an.market_analysis(CONTEXT)
    assert r.status == status and r.data is None and not r.ok
    row = audit.table("ai_calls").iloc[0]
    assert row.status == status and row.response_text == text and row.parsed is None


@pytest.mark.parametrize("stop,status", [("refusal", "refusal"), ("max_tokens", "schema_invalid")])
def test_refusal_and_truncation(stop, status):
    an, audit = analyst(FakeClient(json.dumps(GOOD), stop=stop))
    r = an.market_analysis(CONTEXT)
    assert r.status == status and not r.ok and audit.table("ai_calls").stop_reason.iloc[0] == stop


def test_api_errors_fall_back_gracefully():
    import anthropic
    import httpx2
    req = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    for err in (anthropic.APIConnectionError(request=req), RuntimeError("boom")):
        an, audit = analyst(FakeClient(error=err))
        r = an.market_analysis(CONTEXT)
        assert r.status == "error" and type(err).__name__ in r.detail
        assert audit.table("ai_calls").status.tolist() == ["error"]


# ------------------------------------------------------------------ backtest review
FACTS = {"systems": ["combined", "rsi"], "beat_buy_and_hold": []}
REVIEW = {"summary": "No system beat buy-and-hold.", "beat_buy_and_hold": [],
          "did_not_beat_buy_and_hold": ["combined", "rsi"], "key_caveats": ["Survivorship bias."],
          "plain_english_review": "No strategy has shown an edge so far."}


def test_backtest_review_ok_and_invented_winner_rejected():
    an, _ = analyst(FakeClient(json.dumps(REVIEW)))
    assert an.backtest_review(FACTS).ok
    lie = {**REVIEW, "beat_buy_and_hold": ["rsi"], "did_not_beat_buy_and_hold": ["combined"]}
    an, audit = analyst(FakeClient(json.dumps(lie)))
    r = an.backtest_review(FACTS)
    assert r.status == "semantic_invalid" and "does not match" in r.detail


def test_backtest_facts_from_saved_shapes():
    p4 = {"systems": ["a", "b"], **{sp: {"metrics": {"buy_and_hold_GOOG": {"total_return": 1.0},
                                                       "a|off": {"total_return": 1.5, "n_trades": 9},
                                                       "a|on": {"total_return": 0.2},
                                                       "b|off": {"total_return": 0.5, "n_trades": 3},
                                                       "b|on": {"total_return": 0.5}}}
                                      for sp in ("development", "validation")}}
    agg = [{"system": s, "period": p, "breaker": m, "beat_bh_return": 3 if s == "a" else 1,
            "median_excess_return": 0.1, "median_random_pct": 60.0}
           for s in ("a", "b") for p in ("development", "validation") for m in ("on", "off")]
    f = backtest_facts(p4, {"meta": {"tickers": ["X", "Y", "Z", "W", "V"]}, "aggregate": agg})
    assert f["beat_buy_and_hold"] == ["a"] and f["systems"] == ["a", "b"]
    agg_a_fails = [dict(r, beat_bh_return=2) if r["system"] == "a" else r for r in agg]
    assert backtest_facts(p4, {"meta": {"tickers": list("XYZWV")}, "aggregate": agg_a_fails})["beat_buy_and_hold"] == []


def test_real_saved_results_say_nothing_beat_buy_and_hold():
    p4 = PROJECT_ROOT / "reports" / "phase4" / "dashboard_data.json"
    p5 = PROJECT_ROOT / "reports" / "phase5" / "phase5_results.json"
    if not (p4.exists() and p5.exists()):
        pytest.skip("saved Phase 4/5 results are not in this checkout (reports are not committed)")
    f = backtest_facts(json.loads(p4.read_text()), json.loads(p5.read_text()))
    assert f["beat_buy_and_hold"] == [] and "combined" in f["systems"]


def test_market_context_is_deterministic_json():
    d = pd.bdate_range("2026-12-01", periods=3)
    sig = pd.DataFrame([{"date": x, "strategy": s, "signal": 1, "strength": 0.5, "reason": "r"}
                        for x in d for s in STRATS])
    ind = pd.DataFrame({"close": [1.0, 2.0, 3.0]}, index=d)
    kw = dict(ticker="GOOG", session_date=d[1], signals=sig, policy_row={"long_votes": 3, "entry_condition": False},
              indicators=ind, risk_status={"kill_switch": False}, account={"cash": 1.0},
              validation_status={"combined": "failed"}, mode="research_only", recent_sessions=5)
    c1, c2 = market_context(**kw), market_context(**kw)
    assert c1 == c2 and json.loads(json.dumps(c1)) == c1
    assert c1["strategies"] == STRATS and len(c1["indicators"]) == 2          # nothing after session_date


# ------------------------------------------------------------------ import boundary
FORBIDDEN = ("src.paper", "src.dashboard", "src.backtest.backtester", "src.risk", "src.engine.sizer")


def _module_file(root: Path, mod: str) -> Path | None:
    p = root.joinpath(*mod.split("."))
    if (p / "__init__.py").exists():
        return p / "__init__.py"
    return p.with_suffix(".py") if p.with_suffix(".py").exists() else None


def reachable_src_modules(root: Path, start: list[str]) -> dict[str, str]:
    """Every ``src.*`` module reachable by imports from ``start`` (static AST walk,
    including imports inside functions), mapped to the module that first imported it."""
    seen, todo = {m: "<start>" for m in start}, list(start)
    while todo:
        mod = todo.pop()
        f = _module_file(root, mod)
        if f is None:
            continue
        pkg = mod if f.name == "__init__.py" else mod.rsplit(".", 1)[0]
        for node in ast.walk(ast.parse(f.read_text())):
            names = []
            if isinstance(node, ast.Import):
                names = [a.name for a in node.names]
            elif isinstance(node, ast.ImportFrom):
                base = node.module or ""
                if node.level:
                    parts = pkg.split(".")
                    base = ".".join(parts[: len(parts) - node.level + 1] + ([base] if base else []))
                names = [base] + [f"{base}.{a.name}" for a in node.names]
            for n in names:
                parts = n.split(".")
                for i in range(1, len(parts) + 1):              # parent packages run their __init__ too
                    cand = ".".join(parts[:i])
                    if cand.startswith("src") and _module_file(root, cand) and cand not in seen:
                        seen[cand] = mod
                        todo.append(cand)
    return seen


def violations(root: Path) -> list[str]:
    start = [f"src.ai.{p.stem}" for p in (root / "src" / "ai").glob("*.py")] + ["src.ai"]
    seen = reachable_src_modules(root, start)
    return sorted(f"{m} (imported by {seen[m]})" for m in seen if m.startswith(FORBIDDEN))


def test_ai_has_no_import_path_to_paper_broker_or_execution():
    assert violations(PROJECT_ROOT) == []


def test_ai_import_at_runtime_loads_no_execution_module():
    code = ("import sys, src.ai.analyst, src.ai.context, src.ai.schemas; "
            f"print([m for m in sys.modules if m.startswith({FORBIDDEN!r})])")
    out = subprocess.run([sys.executable, "-c", code], cwd=PROJECT_ROOT, capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "[]"


def test_deliberate_breakage_import_path_is_caught(tmp_path):
    """Breakage 1: add an INDIRECT import path src.ai -> src.engine -> src.paper in a copy of
    the tree; the checker must report it."""
    root = tmp_path / "proj"
    shutil.copytree(PROJECT_ROOT / "src", root / "src", ignore=shutil.ignore_patterns("__pycache__"))
    (root / "src" / "paper" / "paper_broker.py").write_text("X = 1\n")
    (root / "src" / "engine" / "helper.py").write_text("def f():\n    from src.paper import paper_broker\n")
    (root / "src" / "ai" / "context.py").write_text(
        (root / "src" / "ai" / "context.py").read_text() + "\nfrom src.engine import helper  # noqa\n")
    found = violations(root)
    assert any(v.startswith("src.paper") for v in found), found


def test_deliberate_breakage_semantic_check_disabled_is_caught(monkeypatch):
    """Breakage 2: with the semantic check switched off, an invented strategy would be kept;
    the semantic test must fail."""
    monkeypatch.setattr(A, "check_market_analysis", lambda a, c: [])
    with pytest.raises(AssertionError):
        test_invalid_responses_are_discarded_and_logged("invented_strategy")
