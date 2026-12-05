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
        "noisiest_checks": [{"check": "high_entropy", "files": 1}], "noisiest_rules": [],
        "would_quarantine_files": [{"score": 80, "path": "/usr/bin/x", "reasons": ["[+80] r"]}]}}
    md = T.markdown(rep)
    assert "Would be quarantined (FAILURE)" in md and "/usr/bin/x" in md
