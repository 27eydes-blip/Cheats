from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

from sentinel.config import Config
from sentinel.core import build_yara, run_scan
from sentinel.ruleset import tiers as T
from sentinel.scanner import Scanner
from sentinel.scanner.checks import DECISIVE, Finding, gate_score


def entry(rule, source="signature-base", file="yara/x.yar", tags=(), **meta):
    return {"id": f"{source}/{file}:{rule}", "source": source, "file": file, "rule": rule,
            "tags": list(tags), "meta": meta}


# ---- classification -------------------------------------------------------------------
@pytest.mark.parametrize("e,tier", [
    (entry("MAL_Emotet_Jan20_1", score=80), T.HIGH),
    (entry("Windows_Ransomware_Lockbit_89e64044", source="elastic", file="yara/rules/Windows_Ransomware_Lockbit.yar",
           threat_name="Windows.Ransomware.Lockbit"), T.HIGH),
    (entry("WEBSHELL_PHP_Generic_Eval"), T.HIGH),
    (entry("HKTL_Mimikatz_Strings"), T.HIGH),                         # known offensive tool
    (entry("Windows_Hacktool_CobaltStrike_1a2b3c4d", source="elastic"), T.HIGH),
    (entry("HKTL_NET_GUID_SomeRandomTool"), T.INFO),                  # generic hack tool
    (entry("PUA_AnyDesk_Portable"), T.INFO),                          # dual-use / admin tool
    (entry("Nmap_Scanner_Binary"), T.INFO),
    (entry("SUSP_PE_Packed_Anomaly"), T.SUSPICIOUS),
    (entry("Linux_Trojan_Generic_7a95ef79", source="elastic"), T.SUSPICIOUS),
    (entry("UPX_Packed_Executable", file="packers/packers.yar"), T.SUSPICIOUS),
    (entry("Microsoft_Visual_Cpp_v70_DLL", source="yara-rules", file="packers/peid.yar", tags=("PEiD",)),
     T.INFO),
    (entry("cert_blocklist_abc", source="reversinglabs", category="INFO"), T.INFO),
    (entry("Win32_Ransomware_Ryuk", source="reversinglabs", category="MALWARE", malware="RYUK"), T.HIGH),
    (entry("Odd_Name_Without_Hints"), T.SUSPICIOUS),                  # default
    (entry("MAL_Something_Weak", score=50), T.SUSPICIOUS),            # author score < 60 pulls HIGH down
    (entry("SUSP_Very_Weak", score=30), T.INFO),                      # author score < 40
    (entry("Anything", tier="high"), T.HIGH),                         # explicit meta
])
def test_classify(e, tier):
    assert T.classify(e).tier == tier, T.classify(e)


def test_overrides_win_and_match_id_source_or_name():
    e = entry("MAL_Emotet_Jan20_1")
    assert T.classify(e, {"MAL_Emotet_*": "informational"}).tier == T.INFO
    assert T.classify(e, {"signature-base:MAL_*": "suspicious"}).tier == T.SUSPICIOUS
    assert T.classify(e, {"signature-base/yara/x.yar:*": "disabled"}).tier == T.DISABLED
    assert "config override" in T.classify(e, {"MAL_*": "high"}).why
    assert T.classify(e, {"Other_*": "informational"}).tier == T.HIGH


def test_invalid_override_rejected(cfg: Config):
    cfg.rules.tier_overrides = {"X*": "critical"}
    with pytest.raises(ValueError, match="unknown tier"):
        T.TierPolicy.from_config(cfg.rules)


@pytest.mark.parametrize("rule,meta,family", [
    ("MAL_Emotet_Jan20_1", {}, "emotet"), ("Windows_Trojan_Emotet_18df08a1", {}, "emotet"),
    ("Win32_Trojan_Emotet", {"malware": "Emotet"}, "emotet"),
    ("x", {"threat_name": "Windows.Trojan.CobaltStrike"}, "cobaltstrike"),
    ("APT_Lazarus_Loader_2021_3", {}, "lazarus"), ("SUSP_Just_EICAR", {}, "eicar"),
])
def test_family(rule, meta, family):
    assert T.family_of(rule, meta) == family


# ---- scoring ---------------------------------------------------------------------------
def f(rule, tier, family, policy=T.TierPolicy(), points=None):
    return T.make_finding(rule, "src", tier, family, "why", "desc", policy, points)


def test_reason_names_rule_tier_and_source():
    x = f("MAL_X", T.HIGH, "x")
    assert x.reason == "YARA [HIGH] MAL_X (src): desc" and x.category == DECISIVE and x.points == 80
    assert x.info["tier"] == "high" and x.info["source"] == "src"


def test_same_family_counts_once():
    out = T.calibrate([f("MAL_Emo_1", T.HIGH, "emotet"), f("MAL_Emo_2", T.HIGH, "emotet"),
                       f("SUSP_Emo", T.SUSPICIOUS, "emotet")], T.TierPolicy())
    assert sorted(x.points for x in out) == [0, 0, 80]
    assert sum(1 for x in out if "same family" in x.reason) == 2
    assert all(x.category != DECISIVE for x in out if x.points == 0)


def test_suspicious_tier_is_capped():
    out = T.calibrate([f(f"SUSP_{i}", T.SUSPICIOUS, f"fam{i}") for i in range(5)], T.TierPolicy())
    assert sum(x.points for x in out) == 45  # 30 + 15, then cap
    assert any("tier cap" in x.reason for x in out)


def test_informational_never_scores_or_counts_as_a_signal():
    info = f("PUA_Tool", T.INFO, "tool")
    assert info.points == 0 and info.category == T.INFO_CATEGORY
    name = Finding("double_extension", 69, "x", "name")
    # Even with a strong single signal, an INFO match is not a "second signal".
    assert gate_score([name, info], 70) == (69, None)
    assert gate_score([name, Finding("y", 5, "y", "content")], 70) == (74, None)
    many = T.calibrate([f(f"PUA_{i}", T.INFO, f"t{i}") for i in range(20)], T.TierPolicy())
    assert gate_score(many, 70)[0] == 0


def test_suspicious_needs_a_second_distinct_signal():
    s1, s2 = f("SUSP_A", T.SUSPICIOUS, "a"), f("SUSP_B", T.SUSPICIOUS, "b")
    out = T.calibrate([s1, s2], T.TierPolicy())
    score, cap = gate_score(out + [Finding("entropy", 25, "e", "content")], 70)
    assert score == 69 and cap  # all content: capped
    assert gate_score(out + [Finding("recent", 25, "r", "recency")], 70)[0] == 70


def test_high_decisive_can_be_turned_off():
    pol = T.TierPolicy(high_decisive=False)
    x = f("MAL_X", T.HIGH, "x", pol)
    assert x.category != DECISIVE
    assert gate_score([x], 70)[0] == 69


# ---- end to end with a promoted ruleset ------------------------------------------------------
yara = pytest.importorskip("yara")
from tests.rulesrepo import make_active  # noqa: E402

TOKEN = "-".join(["GLEYDE", "TIER", "TOKEN"])
RULES = {
    "fam.yar": f'''
rule MAL_Testfam_Loader_1 {{ meta: description = "Testfam loader" author = "tests" score = 80
  strings: $a = "{TOKEN}-HIGH" condition: $a }}
rule MAL_Testfam_Dropper_2 {{ meta: description = "Testfam dropper" score = 80
  strings: $a = "{TOKEN}-HIGH" condition: $a }}
''',
    "susp.yar": f'''
rule SUSP_Odd_Api_Mix {{ meta: description = "odd API combination" score = 65
  strings: $a = "{TOKEN}-SUSP" condition: $a }}
''',
    "info.yar": f'''
rule PUA_Remote_Admin_Tool {{ meta: description = "remote admin tool" score = 60
  strings: $a = "{TOKEN}-INFO" condition: $a }}
''',
}


@pytest.fixture
def active_cfg(cfg: Config) -> Config:
    make_active(cfg, RULES)
    return cfg


def scan(cfg: Config, path: Path):
    return Scanner(cfg.scanner, threshold=cfg.quarantine.threshold, yara=build_yara(cfg)).scan_file(path)


def old_file(p: Path, data: bytes) -> Path:
    p.write_bytes(data)
    t = time.time() - 90 * 86400
    os.utime(p, (t, t))
    return p


def test_high_family_match_quarantines_once_scored(active_cfg: Config, tmp_path: Path):
    r = scan(active_cfg, old_file(tmp_path / "a.bin", f"..{TOKEN}-HIGH..".encode()))
    assert r.score == 80
    m = {x["rule"]: x for x in r.yara_matches}
    assert set(m) == {"MAL_Testfam_Loader_1", "MAL_Testfam_Dropper_2"}
    assert sorted(x["points"] for x in m.values()) == [0, 80]
    assert all(x["tier"] == "high" and x["source"] == "testsrc" for x in m.values())


def test_suspicious_alone_does_not_quarantine(active_cfg: Config, tmp_path: Path):
    r = scan(active_cfg, old_file(tmp_path / "b.bin", f"{TOKEN}-SUSP".encode()))
    assert 0 < r.score < 70


def test_info_alone_scores_zero_but_is_reported(active_cfg: Config, tmp_path: Path):
    r = scan(active_cfg, old_file(tmp_path / "c.bin", f"{TOKEN}-INFO".encode()))
    assert r.score == 0
    assert r.yara_matches[0]["tier"] == "informational"
    assert any("[INFO] PUA_Remote_Admin_Tool (testsrc)" in x for x in r.reasons)


def test_override_from_config(active_cfg: Config, tmp_path: Path):
    active_cfg.rules.tier_overrides = {"MAL_Testfam_*": "informational", "SUSP_Odd_Api_Mix": "disabled"}
    p = old_file(tmp_path / "d.bin", f"{TOKEN}-HIGH {TOKEN}-SUSP".encode())
    r = scan(active_cfg, p)
    assert r.score == 0 and {x["tier"] for x in r.yara_matches} == {"informational"}
    eng = build_yara(active_cfg)
    assert eng.community.tier_counts() == {"informational": 3, "disabled": 1}


def test_scan_stores_matches_and_report_lists_them(active_cfg: Config, db, tmp_path: Path):
    from sentinel.dashboard.reports import build_scan_report, render_html

    d = tmp_path / "t"
    d.mkdir()
    old_file(d / "x.bin", f"{TOKEN}-HIGH".encode())
    s = run_scan(active_cfg, db, d, quarantine=False)
    row = next(db.iter_results(s.scan_id))
    assert {m["rule"] for m in row["matches"]} == {"MAL_Testfam_Loader_1", "MAL_Testfam_Dropper_2"}
    html = render_html(build_scan_report(db, s.scan_id))
    assert "YARA rule matches" in html and "MAL_Testfam_Loader_1" in html and "HIGH" in html
