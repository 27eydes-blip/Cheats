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
    """Fails if held-out detection falls or either split's clean false-positive rate rises."""
    base = EV.load_baseline()
    assert base is not None, "sentinel/data/eval_baseline.json is missing"
    assert result["meta"]["yara_active"]
    for split in (EV.TRAIN, EV.TEST):
        assert result[split]["malicious"]["samples"] == base[split]["malicious_samples"]
        assert result[split]["clean"]["samples"] == base[split]["clean_samples"]
    assert EV.compare(result, base) == []


def test_floor_values(result):
    # never worse than this, whatever the baseline file says
    tr = result[EV.TRAIN]
    assert tr["clean"]["false_positives"] == 0
    for split in (EV.TRAIN, EV.TEST):
        assert all(s["quarantine"] for s in result[split]["samples"] if s["category"] == "eicar")
    assert tr["by_tier"]["high"]["expected_and_fired"] == tr["by_tier"]["high"]["expected"]
    assert tr["by_tier"]["suspicious"]["expected_and_fired"] == tr["by_tier"]["suspicious"]["expected"]
    assert tr["by_tier"]["high"]["fired_on_clean"] == 0 and tr["by_tier"]["suspicious"]["fired_on_clean"] == 0


def test_corpus_size_and_split():
    from sentinel.evaluation_heldout import heldout

    tr, te = EV.corpus(), heldout()
    for split in (tr, te):
        assert {s.label for s in split} == {EV.MALICIOUS, EV.CLEAN}
    n_mal = sum(s.label == EV.MALICIOUS for s in tr + te)
    n_clean = sum(s.label == EV.CLEAN for s in tr + te)
    assert n_mal >= 60 and n_clean >= 60
    # no sample is in both sets. Same bytes are allowed only for name tricks, where the file name is the
    # sample and the body is the same minimal PE stub.
    assert not {s.name for s in tr} & {s.name for s in te}
    shared = {s.data for s in tr} & {s.data for s in te}
    assert all(s.category == "disguise" for s in tr + te if s.data in shared)


def test_compare_catches_regressions(result):
    base = EV.baseline_from(result)
    worse = copy.deepcopy(result)
    te = worse[EV.TEST]
    hit = next(s for s in te["samples"] if s["label"] == EV.MALICIOUS and s["quarantine"])
    hit["quarantine"] = False
    te["malicious"]["detected"] -= 1
    te["malicious"]["detection_rate"] -= 1
    tr = worse[EV.TRAIN]
    clean = next(s for s in tr["samples"] if s["label"] == EV.CLEAN and not s["quarantine"])
    clean["quarantine"] = clean["flagged"] = True
    tr["clean"]["false_positives"] += 1
    tr["clean"]["fp_rate"] += 1
    bad = EV.compare(worse, base)
    assert any(b.startswith("TEST: detection fell") for b in bad)
    assert any(b.startswith("TRAIN: false positives rose") for b in bad)
    assert any(hit["name"] in b for b in bad) and any(clean["name"] in b for b in bad)
    assert EV.compare(result, {"note": "old format"})  # an old baseline file is reported, not ignored


def test_corpus_is_deterministic_and_labelled():
    from sentinel.evaluation_heldout import heldout

    for make in (EV.corpus, heldout):
        a, b = make(), make()
        assert [(s.name, s.data) for s in a] == [(s.name, s.data) for s in b]
        assert len({s.name for s in a}) == len(a)


def test_module_source_matches_no_rule(tmp_path: Path):
    """The generator's own source is scanned by the FP gate: it must not look like a threat."""
    from sentinel.core import build_scanner

    cfg = Config(data_dir=tmp_path / "s")
    cfg.ensure_dirs()
    cfg.scanner.odd_locations = []
    sc = build_scanner(cfg, use_cache=False, workers=1)
    from sentinel import evaluation_heldout

    for mod in (EV, evaluation_heldout):
        [r] = sc.scan(Path(mod.__file__))
        assert not [f for f in r.findings if "yara:" in f.check or f.check in ("eicar", "dropper_markers")], \
            (mod.__name__, r.findings)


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
    assert "TEST (held out)" in text
    assert out.read_text(encoding="utf-8").startswith("# Gleyde Sentinel: synthetic detection evaluation")
    assert cli.main(["eval", "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert data["train"]["malicious"]["samples"] > 0 and data["test"]["malicious"]["samples"] > 0


def test_zip_samples_do_not_depend_on_the_clock(monkeypatch):
    """zipfile stamps entries with the current time (2 s resolution), so two builds of the corpus that
    straddled a 2-second boundary differed: test_corpus_is_deterministic_and_labelled failed now and then
    on a loaded machine. Every archive the corpus makes must be byte-identical whenever it is made."""
    import time

    from sentinel.evaluation_heldout import heldout

    def build(at: float):
        monkeypatch.setattr(time, "time", lambda: at)
        return [(s.name, s.data) for s in EV.corpus()] + [(s.name, s.data) for s in heldout()]

    assert build(1_000_000_000.0) == build(1_900_000_000.0)
