"""Phase 3D item 2: rules disabled per platform by the clean-OS false-positive runs are honoured."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from sentinel.ruleset import clean_system as CS

ROOT = Path(__file__).resolve().parent.parent


def test_shipped_file_is_valid_json_with_known_platforms():
    data = json.loads(CS.SHIPPED.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    assert set(data) <= {"linux", "windows", "macos"}
    for plat, entries in data.items():
        for rid, d in entries.items():
            assert ":" in rid and d["rule"] and d["evidence"], (plat, rid)


def test_platform_key():
    assert CS.platform_key("win32") == "windows"
    assert CS.platform_key("darwin") == "macos"
    assert CS.platform_key("linux") == "linux"


def test_missing_or_broken_file_is_empty(tmp_path):
    assert CS.shipped_disabled("linux", tmp_path / "nope.json") == {}
    bad = tmp_path / "bad.json"
    bad.write_text("{not json", encoding="utf-8")
    assert CS.shipped_disabled("linux", bad) == {}


def test_merge_replaces_reported_platform_and_keeps_others():
    cur = {"macos": {"x:y": {"rule": "y", "evidence": ["/a"]}}, "linux": {"old:r": {"rule": "r", "evidence": ["/b"]}}}
    rep = {"platform": "linux", "gates": {
        "community_disabled": {"sb:yara/a.yar:Noisy": {"rule": "Noisy", "hits": 3, "evidence": ["/usr/x"] * 9,
                                                       "reason": "matched 3 clean file(s)"}},
        "starter_disabled": {"sentinel-starter:S": {"rule": "S", "hits": 1, "evidence": ["/opt/y"]}}}}
    out = CS.merge([rep], cur)
    assert set(out["linux"]) == {"sb:yara/a.yar:Noisy", "sentinel-starter:S"}
    assert len(out["linux"]["sb:yara/a.yar:Noisy"]["evidence"]) == 5
    assert out["macos"] == cur["macos"]


@pytest.mark.skipif(not __import__("importlib").util.find_spec("yara"), reason="yara-python not installed")
def test_starter_rule_on_shipped_list_is_ignored(tmp_path, monkeypatch):
    from sentinel import core
    from sentinel.config import Config

    plat = CS.platform_key()
    shipped = tmp_path / "shipped.json"
    shipped.write_text(json.dumps({plat: {"sentinel-starter:PowerShell_Download_Cradle": {
        "rule": "PowerShell_Download_Cradle", "evidence": ["/usr/share/x"]}}}), encoding="utf-8")
    monkeypatch.setattr(CS, "SHIPPED", shipped)
    CS._load.cache_clear()
    try:
        cfg = Config(data_dir=tmp_path / "d")
        eng = core.build_yara(cfg)
        assert "PowerShell_Download_Cradle" in eng.starter_disabled
        assert eng.from_spec(eng.spec()).starter_disabled == eng.starter_disabled
    finally:
        CS._load.cache_clear()


def test_platform_disabled_round_trips_through_spec(tmp_path):
    from sentinel.scanner.yara_rules import YaraEngine

    eng = YaraEngine([tmp_path], platform_disabled={"sb:a.yar:R"})
    assert YaraEngine.from_spec(eng.spec()).platform_disabled == {"sb:a.yar:R"}


def test_clean_fp_tool_markdown_and_failure_rule():
    sys.path.insert(0, str(ROOT / "tools"))
    import clean_system_fp as T

    rep = {"platform": "linux", "os": "x", "roots": ["/usr"], "gates": {}, "scan": {
        "yara": "YARA", "files_scanned": 10, "seconds": 1, "files_per_second": 10, "files_with_any_score": 1,
        "threshold": 70, "would_quarantine": 1, "read_errors": 0, "skipped": 0,
        "would_quarantine_before_gate": 1, "would_quarantine_before_gate_files": [], "disabled_rules": {},
        "noisiest_checks": [{"check": "high_entropy", "files": 1}], "noisiest_rules": [],
        "would_quarantine_files": [{"score": 80, "path": "/usr/bin/x", "reasons": ["[+80] r"]}]}}
    md = T.markdown(rep)
    assert "Would be quarantined (FAILURE)" in md and "/usr/bin/x" in md


def test_full_scan_gate_disables_every_rule_that_hit_and_rescores(tmp_path, monkeypatch):
    """The whole scan, not a sample, is the gate: a rule matching a clean file is disabled with evidence,
    and a file pushed over the threshold only by such a rule no longer counts as a would-quarantine."""
    sys.path.insert(0, str(ROOT / "tools"))
    import clean_system_fp as T
    from sentinel.config import Config
    from sentinel.scanner import checks as K
    from sentinel.scanner.engine import FileResult

    yara_f = K.Finding("yara:Noisy", 80, "YARA [HIGH] Noisy", K.CONTENT,
                       info={"rule": "Noisy", "id": "src/x.yar:Noisy", "source": "src", "tier": "high"})
    recent = K.Finding("recent_executable", 20, "ELF executable modified recently", K.RECENCY)

    class FakeScanner:
        yara_status = None

        def scan(self, root, skip_dirs=None, on_result=None):
            for i, fs in enumerate(([yara_f, recent], [recent], [])):
                on_result(FileResult(f"{root}/f{i}", "0" * 64, 1, findings=list(fs), threshold=70))

    monkeypatch.setattr("sentinel.core.build_scanner", lambda cfg, use_cache=None: FakeScanner())
    cfg = Config(data_dir=tmp_path / "d")
    s = T.full_scan(cfg, [str(tmp_path)], 0, lambda m: None)
    assert s["would_quarantine_before_gate"] == 1 and s["would_quarantine"] == 0
    d = s["disabled_rules"]["src/x.yar:Noisy"]
    assert d["hits"] == 1 and d["evidence"] == [f"{tmp_path}/f0"] and "full scan" in d["reason"]
    merged = CS.merge([{"platform": "linux", "gates": {}, "scan": s}])
    assert "src/x.yar:Noisy" in merged["linux"]


def test_skipped_folder_is_skipped_under_another_name(tmp_path):
    """macOS firmlinks: /System/Volumes/Data/Users/... is /Users/...; a bind mount or a hard-linked view is
    the same case. Here a symlinked parent gives the data folder a second path the walk can reach."""
    import os

    from sentinel.config import ScannerConfig
    from sentinel.scanner.engine import Scanner

    data = tmp_path / "state"
    (data / "rulesets").mkdir(parents=True)
    (data / "rulesets" / "rules.yar").write_text("rule x { condition: true }")
    (tmp_path / "share").mkdir()
    (tmp_path / "share" / "doc.txt").write_text("hello")
    alias = tmp_path / "volume"
    try:
        os.symlink(tmp_path, alias)  # walked into as a directory below, by its real name it is not "data"
    except (OSError, NotImplementedError):
        pytest.skip("no symlinks here")
    sc = Scanner(ScannerConfig(), mount_table={})
    # Walk the alias root's real tree but name the skip folder by its alias path, and the reverse.
    names = {p.name for p in sc.iter_files(tmp_path, skip_dirs=[alias / "state"])}
    assert "rules.yar" not in names and "doc.txt" in names


def test_clean_fp_tool_skips_its_data_the_checkout_and_the_mac_data_volume(tmp_path, monkeypatch):
    sys.path.insert(0, str(ROOT / "tools"))
    import clean_system_fp as T
    from sentinel.config import Config

    cfg = Config(data_dir=tmp_path / "d")
    monkeypatch.setattr(T, "OS", "macos")
    dirs = T.skip_dirs(cfg)
    assert cfg.data_dir in dirs and T.ROOT in dirs and Path("/System/Volumes/Data") in dirs
    assert (T.ROOT / "gleyde-sentinel" / "tools" / "clean_system_fp.py").is_file()


def test_shipped_lists_come_from_the_real_runs_with_evidence():
    """The shipped per-platform lists (built from the CI clean-system runs) are present, each rule with
    the clean files it matched; none of them is a scanner-internal check."""
    import json

    from sentinel.ruleset.clean_system import SHIPPED, shipped_disabled

    data = json.loads(SHIPPED.read_text(encoding="utf-8"))
    assert set(data) == {"linux", "macos", "windows"}
    for plat in ("linux", "darwin", "win32"):
        rules = shipped_disabled(plat)
        assert rules, plat
        for rid, d in rules.items():
            assert ":" in rid and d["evidence"] and 1 <= len(d["evidence"]) <= 5 and d["hits"] >= 1
    assert "MAL_RANSOM_LockBit_Apr23_1" in {d["rule"] for d in shipped_disabled("win32").values()}


def test_cost_of_the_shipped_list_on_the_eval_corpus(tmp_path, monkeypatch, capsys):
    """The eval measures rules as written. Here the shipped list for THIS OS is applied to the same corpus:
    it may only lower scores (the cost, printed), never add a clean-sample quarantine, and EICAR stays decisive."""
    from sentinel import evaluation as EV
    from sentinel.config import Config

    real = EV._eval_config

    def with_list(cfg):
        c = real(cfg)
        c.rules.clean_system_list = True
        return c

    base = EV.run(Config(data_dir=tmp_path / "a"), tmp_path / "wa")
    monkeypatch.setattr(EV, "_eval_config", with_list)
    shipped = EV.run(Config(data_dir=tmp_path / "b"), tmp_path / "wb")
    for split in (EV.TRAIN, EV.TEST):
        a = {s["name"]: s for s in base[split]["samples"]}
        for s in shipped[split]["samples"]:
            assert s["score"] <= a[s["name"]]["score"], s["name"]
            if s["label"] == EV.CLEAN:
                # no NEW false positive (the eval's known held-out false positives stay what they are)
                assert not s["quarantine"] or a[s["name"]]["quarantine"], s["name"]
            if s["category"] == "eicar":
                assert s["quarantine"]
        lost = [n for n, s in a.items() if s["quarantine"] and not {x["name"]: x for x in shipped[split]["samples"]}[n]["quarantine"]]
        print(f"{split}: quarantined {base[split]['malicious']['detected']} -> "
              f"{shipped[split]['malicious']['detected']} of {base[split]['malicious']['samples']}; lost: {lost}")
