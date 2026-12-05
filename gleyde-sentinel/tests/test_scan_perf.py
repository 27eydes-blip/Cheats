"""Item 4: incremental cache, worker pool, match cap, bounded reads, type pruning."""
from __future__ import annotations

import json
import os
import time
from pathlib import Path

import pytest

yara = pytest.importorskip("yara")

from sentinel.config import Config  # noqa: E402
from sentinel.ruleset.groups import build_groups  # noqa: E402
from sentinel.ruleset.split import gate_group, group_of_data, split_rules  # noqa: E402
from sentinel.scanner import engine as E  # noqa: E402
from sentinel.scanner.cache import ScanCache  # noqa: E402
from sentinel.scanner.engine import Scanner  # noqa: E402
from sentinel.scanner.pool import ContentPool  # noqa: E402
from sentinel.scanner.yara_rules import YaraEngine  # noqa: E402
from tests.poolhelpers import misbehaving_worker  # noqa: E402
from tests.rulesrepo import make_active  # noqa: E402

# Built at run time so this file never contains the marker strings itself.
MARK_A = "-".join(["GLEYDE", "PERF", "MARK", "A"])
MARK_B = "-".join(["GLEYDE", "PERF", "MARK", "B"])


def local_rule(d: Path, name: str = "Perf_Marker", marker: str = MARK_A, score: int = 40) -> Path:
    d.mkdir(parents=True, exist_ok=True)
    f = d / "perf.yar"
    f.write_text(f'rule {name} {{ meta: score = {score} tier = "suspicious" description = "perf marker" '
                 f'strings: $a = "{marker}" condition: $a }}\n')
    return f


def make_scanner(cfg: Config, rules_dir: Path | None = None, cache: bool = True, workers: int = 0,
                 blocklist: set[str] | None = None) -> Scanner:
    eng = YaraEngine([rules_dir]) if rules_dir else None
    return Scanner(cfg.scanner, blocklist=blocklist or set(), mount_table={}, yara=eng,
                   cache=ScanCache(cfg.data_dir / "scan_cache.db") if cache else None, workers=workers)


def summary(results):
    return sorted((r.path, r.score, sorted(f.check for f in r.findings), r.error) for r in results)


# ---- cache ---------------------------------------------------------------------------
@pytest.fixture
def tree(tmp_path: Path) -> Path:
    d = tmp_path / "tree"
    d.mkdir()
    for i in range(5):
        (d / f"f{i}.txt").write_text(f"plain file {i}\n")
    (d / "hit.txt").write_text(f"x {MARK_A} y\n")
    return d


def test_second_scan_is_served_from_cache(cfg: Config, tree: Path, tmp_path: Path):
    rules = tmp_path / "rules"
    local_rule(rules)
    first = make_scanner(cfg, rules).scan(tree)
    assert not any(r.cached for r in first)
    sc = make_scanner(cfg, rules)
    second = sc.scan(tree)
    assert all(r.cached for r in second)
    assert sc.cache.hit_rate == 1.0
    assert summary(first) == summary(second)
    assert any(f.check == "yara:Perf_Marker" for r in second for f in r.findings)


def test_changed_content_is_rescanned(cfg: Config, tree: Path, tmp_path: Path):
    rules = tmp_path / "rules"
    local_rule(rules)
    make_scanner(cfg, rules).scan(tree)
    (tree / "f0.txt").write_text(f"now {MARK_A}\n")
    res = {Path(r.path).name: r for r in make_scanner(cfg, rules).scan(tree)}
    assert not res["f0.txt"].cached and res["f1.txt"].cached
    assert any(f.check == "yara:Perf_Marker" for f in res["f0.txt"].findings)


@pytest.mark.skipif(os.name == "nt", reason="Windows st_ctime is the creation time, not the change time: "
                    "a file rewritten with its old size and mtime looks unchanged (known limitation, logged)")
def test_faked_mtime_does_not_fool_the_cache(cfg: Config, tree: Path, tmp_path: Path):
    rules = tmp_path / "rules"
    local_rule(rules)
    f = tree / "f1.txt"
    st = os.stat(f)
    make_scanner(cfg, rules).scan(tree)
    time.sleep(0.02)
    f.write_text("plain file X\n")  # same size
    os.utime(f, ns=(st.st_atime_ns, st.st_mtime_ns))  # mtime put back; ctime cannot be
    assert os.stat(f).st_size == st.st_size and os.stat(f).st_mtime_ns == st.st_mtime_ns
    res = {Path(r.path).name: r for r in make_scanner(cfg, rules).scan(tree)}
    assert not res["f1.txt"].cached


def test_rule_change_invalidates_cache(cfg: Config, tree: Path, tmp_path: Path):
    rules = tmp_path / "rules"
    local_rule(rules)
    make_scanner(cfg, rules).scan(tree)
    local_rule(rules, marker=MARK_B)
    (tree / "b.txt").write_text(MARK_B)
    res = make_scanner(cfg, rules).scan(tree)
    assert not any(r.cached for r in res)
    hits = {Path(r.path).name for r in res if any(f.check == "yara:Perf_Marker" for f in r.findings)}
    assert hits == {"b.txt"}


def test_config_change_invalidates_cache(cfg: Config, tree: Path):
    make_scanner(cfg).scan(tree)
    cfg.scanner.entropy_threshold = 6.5
    assert not any(r.cached for r in make_scanner(cfg).scan(tree))
    assert all(r.cached for r in make_scanner(cfg).scan(tree))


def test_blocklist_applies_to_cached_results(cfg: Config, tree: Path):
    first = {Path(r.path).name: r for r in make_scanner(cfg).scan(tree)}
    sha = first["f2.txt"].sha256
    res = {Path(r.path).name: r for r in make_scanner(cfg, blocklist={sha}).scan(tree)}
    assert res["f2.txt"].cached
    assert any(f.check == "blocklist" for f in res["f2.txt"].findings)


def test_cache_is_optional(cfg: Config, tree: Path):
    sc = make_scanner(cfg, cache=False)
    assert not any(r.cached for r in sc.scan(tree) + sc.scan(tree))


# ---- match cap -----------------------------------------------------------------------
def test_max_matches_caps_and_is_not_cached(cfg: Config, tmp_path: Path):
    rules = tmp_path / "rules"
    rules.mkdir()
    (rules / "many.yar").write_text("\n".join(
        f'rule Many_{i} {{ meta: score = 5 tier = "suspicious" strings: $a = "{MARK_A}" condition: $a }}'
        for i in range(10)))
    eng = YaraEngine([rules], max_matches=3)
    found = eng.match_raw(f"..{MARK_A}..".encode())
    assert sum(f.check.startswith("yara:Many_") for f in found) == 3
    assert any(f.check == "yara_max_matches" for f in found)
    target = tmp_path / "t"
    target.mkdir()
    (target / "x.txt").write_text(MARK_A)
    sc = Scanner(cfg.scanner, blocklist=set(), mount_table={}, yara=eng,
                 cache=ScanCache(cfg.data_dir / "c.db"))
    sc.scan(target)
    sc2 = Scanner(cfg.scanner, blocklist=set(), mount_table={}, yara=eng,
                  cache=ScanCache(cfg.data_dir / "c.db"))
    assert not sc2.scan(target)[0].cached  # incomplete results are scanned again


# ---- bounded in-process read ------------------------------------------------------
def test_in_process_yara_read_is_bounded(cfg: Config, tmp_path: Path, monkeypatch):
    rules = tmp_path / "rules"
    local_rule(rules)
    monkeypatch.setattr(E, "INPROCESS_YARA_MAX", 8192)
    cfg.scanner.sample_bytes = 4096
    d = tmp_path / "b"
    d.mkdir()
    near = bytearray(20000)
    near[6000:6000 + len(MARK_A)] = MARK_A.encode()  # past the sample, inside the bound
    far = bytearray(20000)
    far[15000:15000 + len(MARK_A)] = MARK_A.encode()  # past the bound
    (d / "near.bin").write_bytes(bytes(near))
    (d / "far.bin").write_bytes(bytes(far))
    res = {Path(r.path).name: r for r in make_scanner(cfg, rules, cache=False).scan(d)}
    assert any(f.check == "yara:Perf_Marker" for f in res["near.bin"].findings)
    assert not any(f.check == "yara:Perf_Marker" for f in res["far.bin"].findings)


# ---- worker pool --------------------------------------------------------------------
def test_pool_abandons_hung_and_crashed_workers(cfg: Config, tmp_path: Path):
    for n in ("a.txt", "b.hang", "c.crash", "d.txt", "e.txt"):
        (tmp_path / n).write_text(n)
    pool = ContentPool(2, cfg.scanner, None, 101, job_timeout=3.0, target=misbehaving_worker)
    t0 = time.monotonic()
    try:
        out = {Path(p).name: (res, err) for _, p, res, err in
               pool.run((i, str(tmp_path / n)) for i, n in enumerate(["a.txt", "b.hang", "c.crash", "d.txt",
                                                                    "e.txt"]))}
    finally:
        pool.close()
    assert time.monotonic() - t0 < 60
    assert set(out) == {"a.txt", "b.hang", "c.crash", "d.txt", "e.txt"}
    assert out["b.hang"][0] is None and "abandoned" in out["b.hang"][1]
    assert out["c.crash"][0] is None and "crashed" in out["c.crash"][1]
    for n in ("a.txt", "d.txt", "e.txt"):
        assert out[n][1] is None and out[n][0].sha256
    assert pool.abandoned == 2


def test_pool_and_in_process_give_the_same_results(cfg: Config, tmp_path: Path):
    rules = tmp_path / "rules"
    local_rule(rules)
    d = tmp_path / "many"
    d.mkdir()
    for i in range(E.POOL_MIN_FILES + 8):
        (d / f"f{i:03}.txt").write_text(f"file {i} " + (MARK_A if i % 7 == 0 else "") + "\n")
    seq = make_scanner(cfg, rules, cache=False, workers=0).scan(d)
    sc = make_scanner(cfg, rules, cache=False, workers=2)
    par = sc.scan(d)
    assert sc.pool_error is None
    assert [r.path for r in par] == [r.path for r in seq]  # input order kept
    assert summary(par) == summary(seq)


# ---- type pruning -------------------------------------------------------------------
@pytest.mark.parametrize("cond,group", [
    ("uint16(0) == 0x5a4d and $a", "pe"),
    ("$a or uint16(0) == 0x5a4d", None),
    ("($a and uint16(0) == 0x5A4D)", "pe"),
    ("pe.is_pe and $a", "pe"),
    ("$a at pe.entry_point", "pe"),
    ("not uint16(0) == 0x5a4d and $a", None),
    ("(uint16(0) == 0x5a4d or $b) and $a", None),
    ("filesize < 1MB and uint32(0) == 0x464c457f and 2 of them", "elf"),
    ("uint32be(0) == 0x25504446 and $x", "pdf"),
    ("uint32(0) == 0xe011cfd0 and $x", "ole"),
    ("uint16(0) == 0x4b50 and $x", "zip"),
    ("uint16(0) == 0x1234 and $x", None),
    ("uint16(2) == 0x5a4d and $x", None),
    ("$a and /* uint16(0) == 0x5a4d or */ uint16(0) == 0x5a4d", "pe"),
])
def test_gate_group(cond: str, group: str | None):
    assert gate_group(cond) == group


@pytest.mark.parametrize("head,group", [
    (b"MZ\x90\x00", "pe"), (b"\x7fELF", "elf"), (b"\xcf\xfa\xed\xfe", "macho"), (b"\xd0\xcf\x11\xe0", "ole"),
    (b"%PDF", "pdf"), (b"PK\x03\x04", "zip"), (b"{\\rtf", "rtf"), (b"#!/b", None), (b"", None)])
def test_group_of_data(head: bytes, group: str | None):
    assert group_of_data(head) == group


def test_split_rules_handles_braces_in_strings_and_regexes():
    src = ('import "pe"\n// rule Fake { }\nrule A { strings: $a = "}{" $r = /a{2}\\}/ condition: $a or $r }\n'
           'private rule B { condition: true }\n/* rule C { } */ global rule D { condition: filesize > 0 }\n')
    header, rules = split_rules(src)
    assert header == 'import "pe"'
    assert [(r.name, r.private, r.global_) for r in rules] == [("A", False, False), ("B", True, False),
                                                                ("D", False, True)]
    assert rules[0].condition.strip() == "$a or $r"


def pruning_files() -> dict[str, str]:
    a, b = MARK_A, MARK_B
    return {
        "mixed.yar": f'''
rule Pe_Only {{ strings: $a = "{a}" condition: uint16(0) == 0x5A4D and $a }}
rule Any_Rule {{ strings: $a = "{a}" condition: $a }}
rule Or_Rule {{ strings: $b = "{b}" condition: uint16(0) == 0x5A4D or $b }}
private rule Priv {{ strings: $a = "{a}" condition: $a }}
rule Elf_Uses_Priv {{ condition: uint32(0) == 0x464c457f and Priv }}
rule Dis_Rule {{ strings: $a = "{a}" condition: $a }}
''',
        "crossref.yar": f'''
rule Ref_Base {{ strings: $b = "{b}" condition: $b }}
rule Ref_User {{ condition: uint16(0) == 0x5A4D and Ref_Base }}
''',
    }


def test_type_groups_are_lossless(cfg: Config):
    act = make_active(cfg, pruning_files(), disabled=("testsrc/mixed.yar:Dis_Rule",))
    full = YaraEngine([], community_dir=act)
    info = build_groups(act, {"testsrc/mixed.yar:Dis_Rule"})
    grouped = YaraEngine([], community_dir=act)
    assert grouped.community.groups and not full.community.groups
    assert info["rules_per_group"]["pe"] == 1 and info["rules_per_group"]["elf"] == 1
    assert info["disabled_rules_left_out"] == 1
    assert info["files_kept_whole_in_any"] == ["testsrc/crossref.yar"]
    assert full.fingerprint() != grouped.fingerprint()
    for prefix in (b"", b"MZ", b"\x7fELF", b"%PDF"):
        for body in (MARK_A, MARK_B, MARK_A + MARK_B, "nothing"):
            data = prefix + b" " + body.encode()
            names = lambda e: sorted(f.check for f in e.match_raw(data))  # noqa: E731
            assert names(full) == names(grouped), (prefix, body)
    assert "yara:Pe_Only" in [f.check for f in grouped.match_raw(b"MZ " + MARK_A.encode())]
    assert "yara:Pe_Only" not in [f.check for f in grouped.match_raw(MARK_A.encode())]
    assert "yara:Ref_User" in [f.check for f in grouped.match_raw(b"MZ " + MARK_B.encode())]


def test_promote_builds_groups(cfg: Config):
    from sentinel.ruleset import gate as G

    act = make_active(cfg, pruning_files())
    st = G.staging_dir(cfg)
    act.rename(st)
    man = json.loads((st / "manifest.json").read_text())
    man["fpcheck"] = {"version": man["version"], "passed": True, "reason": "ok"}
    (st / "manifest.json").write_text(json.dumps(man))
    G.promote(cfg)
    assert (G.active_dir(cfg) / "groups.json").is_file()
    cfg.rules.prune_by_type = False
    G.promote(cfg)
    assert not (G.active_dir(cfg) / "groups.json").exists()


def test_pool_that_cannot_start_falls_back_to_in_process(cfg: Config, tmp_path: Path, monkeypatch):
    from sentinel.scanner import pool as P
    from tests.poolhelpers import dies_at_start

    with pytest.raises(P.PoolError):
        P.ContentPool(1, cfg.scanner, None, 101, job_timeout=5, target=dies_at_start)

    class Broken(P.ContentPool):
        def __init__(self, *a, **kw):
            super().__init__(*a, **{**kw, "target": dies_at_start})

    monkeypatch.setattr(P, "ContentPool", Broken)
    d = tmp_path / "many"
    d.mkdir()
    for i in range(E.POOL_MIN_FILES + 1):
        (d / f"f{i}.txt").write_text(str(i))
    sc = make_scanner(cfg, cache=False, workers=2)
    res = sc.scan(d)
    assert len(res) == E.POOL_MIN_FILES + 1 and not any(r.error for r in res)
    assert sc.pool_error and "in-process" in sc.pool_error
