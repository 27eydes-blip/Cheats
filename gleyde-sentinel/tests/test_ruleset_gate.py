from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

yara = pytest.importorskip("yara")

from sentinel import cli  # noqa: E402
from sentinel.config import Config  # noqa: E402
from sentinel.core import build_yara  # noqa: E402
from sentinel.ruleset import corpus as C  # noqa: E402
from sentinel.ruleset import gate as G  # noqa: E402
from sentinel.ruleset import sync as S  # noqa: E402
from sentinel.scanner import Scanner  # noqa: E402
from sentinel.scanner.checks import DECISIVE  # noqa: E402
from tests.rulesrepo import make_repo, write_lock  # noqa: E402

# Built at run time so this source file itself never contains the trigger bytes.
MARK_ONE = "-".join(["GLEYDE", "SYNC", "TEST", "MARKER", "ONE"]).encode()
MARK_TWO = "-".join(["GLEYDE", "SYNC", "TEST", "MARKER", "TWO"]).encode()


@pytest.fixture
def staged(cfg: Config, tmp_path: Path) -> Config:
    repo, commit = make_repo(tmp_path)
    cfg.rules.lockfile = str(write_lock(tmp_path / "lock.json", repo, commit))
    cfg.rules.sources = ["local"]
    cfg.rules.fp_min_corpus_files = 3
    S.sync(cfg)
    return cfg


@pytest.fixture
def clean_roots(tmp_path: Path) -> list[C.CorpusRoot]:
    sysd, pkgd = tmp_path / "corpus-sys", tmp_path / "corpus-pkg"
    for d in (sysd, pkgd):
        d.mkdir()
    (sysd / "ls").write_bytes(b"\x7fELF" + b"\x01" * 200)
    (sysd / "tool").write_bytes(b"some clean binary that happens to contain " + MARK_TWO)
    (pkgd / "mod.py").write_text("print('hello')\n")
    (pkgd / "other.py").write_text("x = 1\n")
    return [C.CorpusRoot(sysd, C.SYSTEM), C.CorpusRoot(pkgd, C.PACKAGES)]


def test_noisy_rule_disabled_with_evidence(staged: Config, clean_roots):
    rep = G.fpcheck(staged, workers=1, roots=clean_roots)
    assert rep.passed and rep.corpus_files == 4 and rep.rules_tested == 3
    disabled = json.loads((G.staging_dir(staged) / "disabled.json").read_text())
    assert list(disabled) == ["local/yara/sub/other.yara:Test_Other"]
    d = disabled["local/yara/sub/other.yara:Test_Other"]
    assert d["hits"] == 1 and d["hits_by_kind"] == {"system": 1} and d["evidence"][0].replace("\\", "/").endswith("corpus-sys/tool")
    assert rep.per_source["local"]["rules_disabled"] == 1
    assert rep.noisiest[0]["id"] == "local/yara/sub/other.yara:Test_Other"
    md = (G.staging_dir(staged) / "fpcheck.md").read_text()
    assert "PASSED" in md and "Top 20 noisiest" in md and "Per source" in md
    man = json.loads((G.staging_dir(staged) / "manifest.json").read_text())
    assert man["fpcheck"]["passed"] and man["fpcheck"]["version"] == man["version"]


def test_threshold_is_configurable(staged: Config, clean_roots):
    staged.rules.fp_max_hits_system = 1
    assert G.fpcheck(staged, workers=1, roots=clean_roots).rules_disabled == 0


def test_hits_outside_system_dirs_use_their_own_limit(staged: Config, clean_roots, tmp_path: Path):
    (tmp_path / "corpus-pkg" / "vendored.bin").write_bytes(MARK_ONE)
    staged.rules.fp_max_hits_system = 5
    rep = G.fpcheck(staged, workers=1, roots=clean_roots)
    assert {n["id"] for n in rep.noisiest} >= {"local/yara/good.yar:Test_Good_Marker"}
    assert rep.rules_disabled == 1  # Test_Good_Marker (packages limit 0); Test_Other allowed (system limit 5)


def test_small_corpus_fails_the_gate(staged: Config, clean_roots):
    staged.rules.fp_min_corpus_files = 100
    rep = G.fpcheck(staged, workers=1, roots=clean_roots)
    assert not rep.passed and "corpus too small" in rep.reason
    with pytest.raises(G.GateError, match="did not pass"):
        G.promote(staged)


def test_promote_requires_fpcheck(staged: Config):
    with pytest.raises(G.GateError, match="has not been through"):
        G.promote(staged)
    assert not G.active_dir(staged).exists()


def test_promote_refuses_a_different_staged_version(staged: Config, clean_roots):
    G.fpcheck(staged, workers=1, roots=clean_roots)
    man_path = G.staging_dir(staged) / "manifest.json"
    man = json.loads(man_path.read_text())
    man["version"] = "0000000000000000"  # e.g. re-synced after the check
    man_path.write_text(json.dumps(man))
    with pytest.raises(G.GateError, match="different staged version"):
        G.promote(staged)


def test_staged_rules_are_never_used_for_scanning(staged: Config, tmp_path: Path):
    eng = build_yara(staged)
    assert eng.community is None
    f = tmp_path / "x.bin"
    f.write_bytes(MARK_ONE)
    assert not any(x.check.startswith("yara:Test_") for x in eng.match(f.read_bytes()))


def test_promoted_rules_scan_and_disabled_rules_do_not(staged: Config, clean_roots):
    G.fpcheck(staged, workers=1, roots=clean_roots)
    G.promote(staged)
    eng = build_yara(staged)
    assert eng.community is not None and eng.community.enabled_count == 2
    assert "1 disabled by the false-positive gate" in eng.status()
    hits = eng.match(MARK_ONE + b" " + MARK_TWO, {"filename": "x.bin"})
    names = {h.info["rule"] for h in hits if h.info and h.info.get("source") == "local"}
    assert names == {"Test_Good_Marker"}  # Test_Other was disabled by the gate
    hit = next(h for h in hits if h.info and h.info["rule"] == "Test_Good_Marker")
    assert hit.category != DECISIVE and "(local)" in hit.reason
    # promote again keeps the previous set
    G.fpcheck(staged, workers=1, roots=clean_roots)
    G.promote(staged)
    assert (staged.rulesets_dir / "active.prev" / "manifest.json").is_file()


def test_cli_fpcheck_and_promote(staged: Config, clean_roots, monkeypatch, capsys):
    monkeypatch.setattr(cli, "load_config", lambda _: staged)
    staged.rules.corpus_include_project = False
    assert cli.main(["rules", "promote"]) == cli.EXIT_ERROR
    args = ["rules", "fpcheck", "--workers", "1"]
    for r in clean_roots:
        args += ["--path", str(r.path)]
    assert cli.main(args) == 0
    out = capsys.readouterr().out
    assert "1 disabled" in out and "PASSED" in out
    assert cli.main(["rules", "promote"]) == 0
    assert "is now active" in capsys.readouterr().out


def test_corpus_is_deterministic_and_bounded(tmp_path: Path):
    root = tmp_path / "r"
    (root / "a" / "b").mkdir(parents=True)
    for i in range(30):
        (root / ("a" if i % 2 else "a/b") / f"f{i}").write_bytes(b"x")
    (root / "empty").write_bytes(b"")
    (root / "big").write_bytes(b"x" * 2000)
    os.symlink(root / "a" / "f1", root / "link")
    cr = C.CorpusRoot(root, C.SYSTEM)
    first = list(C.iter_root(cr, 10, 1000))
    assert first == list(C.iter_root(cr, 10, 1000)) and len(first) == 10
    names = {p.name for p in C.iter_root(cr, 100, 1000)}
    assert "empty" not in names and "big" not in names and "link" not in names and len(names) == 30


def test_default_corpus_roots_exist_and_include_project():
    roots = C.default_roots()
    assert any(r.kind == C.PROJECT and r.path == C.PROJECT_ROOT for r in roots)
    assert all(r.path.is_dir() for r in roots)
    project = [p for p in C.iter_root(C.CorpusRoot(C.PROJECT_ROOT, C.PROJECT), 100000, 1 << 24)]
    assert not any("sentinel/rules/" in p.as_posix() for p in project)  # rule text is excluded


# ---- regression: the active ruleset must not fire decisively on Sentinel's own source ----
def _active_ruleset_cfg(cfg: Config) -> Config:
    """GLEYDE_RULESET_DATA_DIR points at a data dir with a promoted community ruleset
    (e.g. after a real `sentinel rules sync && fpcheck && promote`); otherwise the
    bundled starter rules are checked."""
    env = os.environ.get("GLEYDE_RULESET_DATA_DIR")
    if env:
        cfg.data_dir = Path(env)
    return cfg


def test_active_ruleset_has_no_decisive_hit_on_own_source(cfg: Config):
    cfg = _active_ruleset_cfg(cfg)
    eng = build_yara(cfg)
    assert eng is not None and eng.active
    sc = Scanner(cfg.scanner, threshold=cfg.quarantine.threshold, yara=eng)
    bad = []
    for path in C.iter_root(C.CorpusRoot(C.PROJECT_ROOT, C.PROJECT), 1_000_000, cfg.scanner.max_file_size):
        res = sc.scan_file(path)
        if res is None:
            continue
        for f in res.findings:
            if f.check.startswith("yara:") and f.category == DECISIVE:
                bad.append(f"{path}: {f.reason}")
    assert not bad, "decisive YARA hits on Sentinel's own source:\n" + "\n".join(bad)
