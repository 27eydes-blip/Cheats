"""Phase 3A item 3: `sentinel eval` on the synthetic corpus, and the regression gate.
Harmless material only: EICAR and inert text. Nothing is executed."""
from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

pytest.importorskip("yara")

from sentinel import cli  # noqa: E402
from sentinel import evaluation as EV  # noqa: E402
from sentinel.config import Config  # noqa: E402


@pytest.fixture(scope="module")
def result(tmp_path_factory) -> dict:
    tmp = tmp_path_factory.mktemp("eval")
    cfg = Config(data_dir=tmp / "state")
    cfg.ensure_dirs()
    return EV.run(cfg, tmp / "work")


def test_no_regression_against_baseline(result):
    base = EV.load_baseline()
    assert base is not None, "sentinel/data/eval_baseline.json is missing"
    assert result["meta"]["yara_active"]
    assert result["malicious"]["samples"] == base["malicious_samples"]
    assert result["clean"]["samples"] == base["clean_samples"]
    assert EV.compare(result, base) == []


def test_floor_values(result):
    # never worse than this, whatever the baseline file says
    assert result["clean"]["false_positives"] == 0
    assert all(s["quarantine"] for s in result["samples"] if s["category"] == "eicar")
    assert result["by_tier"]["high"]["expected_and_fired"] == result["by_tier"]["high"]["expected"]
    assert result["by_tier"]["suspicious"]["expected_and_fired"] == result["by_tier"]["suspicious"]["expected"]
    assert result["by_tier"]["high"]["fired_on_clean"] == 0 and result["by_tier"]["suspicious"]["fired_on_clean"] == 0


def test_compare_catches_regressions(result):
    base = EV.baseline_from(result)
    worse = copy.deepcopy(result)
    for s in worse["samples"]:
        if s["name"] == "eicar/eicar.com":
            s["quarantine"] = False
        if s["name"] == "clean/app.js":
            s["quarantine"] = s["flagged"] = True
    worse["malicious"]["detected"] -= 1
    worse["clean"]["false_positives"] += 1
    worse["clean"]["flagged"] += 1
    bad = EV.compare(worse, base)
    assert any("detection fell" in b for b in bad) and any("false positives rose" in b for b in bad)
    assert any("eicar/eicar.com" in b for b in bad) and any("clean/app.js" in b for b in bad)


def test_corpus_is_deterministic_and_labelled():
    a, b = EV.corpus(), EV.corpus()
    assert [(s.name, s.data) for s in a] == [(s.name, s.data) for s in b]
    assert {s.label for s in a} == {EV.MALICIOUS, EV.CLEAN}
    assert len({s.name for s in a}) == len(a)


def test_module_source_matches_no_rule(tmp_path: Path):
    """The generator's own source is scanned by the FP gate: it must not look like a threat."""
    from sentinel.core import build_scanner

    cfg = Config(data_dir=tmp_path / "s")
    cfg.ensure_dirs()
    cfg.scanner.odd_locations = []
    sc = build_scanner(cfg, use_cache=False, workers=1)
    [r] = sc.scan(Path(EV.__file__))
    assert not [f for f in r.findings if "yara:" in f.check or f.check in ("eicar", "dropper_markers")], r.findings


def test_report_states_limits(result):
    md = EV.render_markdown(result)
    assert "NOT a real-world malware catch rate" in md
    assert "Every sample" in md and "Method" in md
    assert "%" in md


def test_cli_eval(cfg: Config, monkeypatch, capsys, tmp_path: Path):
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    out = tmp_path / "EVAL.md"
    assert cli.main(["eval", "--check-baseline", "--report", str(out)]) == 0
    text = capsys.readouterr().out
    assert "NOT a real-world malware catch rate" in text and "synthetic threats:" in text
    assert out.read_text(encoding="utf-8").startswith("# Gleyde Sentinel: synthetic detection evaluation")
    assert cli.main(["eval", "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert data["malicious"]["samples"] > 0
