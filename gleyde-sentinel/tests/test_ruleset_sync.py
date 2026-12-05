from __future__ import annotations

import json
from pathlib import Path

import pytest

yara = pytest.importorskip("yara")

from sentinel import cli  # noqa: E402
from sentinel.config import Config, RulesConfig  # noqa: E402
from sentinel.ruleset import sync as S  # noqa: E402
from tests.rulesrepo import GPL, git, make_repo, write_lock  # noqa: E402


@pytest.fixture
def upstream(tmp_path: Path):
    return make_repo(tmp_path)


@pytest.fixture
def scfg(cfg: Config, tmp_path: Path, upstream) -> Config:
    repo, commit = upstream
    cfg.rules.lockfile = str(write_lock(tmp_path / "lock.json", repo, commit))
    cfg.rules.sources = ["local"]
    return cfg


def test_sync_stages_good_rules_and_quarantines_broken(scfg: Config):
    res = S.sync(scfg)
    staged = sorted(p.relative_to(res.staging / "rules").as_posix()
                    for p in (res.staging / "rules").rglob("*") if p.is_file())
    assert staged == ["local/yara/good.yar", "local/yara/sub/other.yara"]
    rep = res.reports[0]
    assert (rep.files_total, rep.files_compiled, rep.files_broken, rep.files_license_excluded) == (4, 2, 1, 1)
    assert rep.rules == 3
    broken = scfg.rulesets_dir / "broken" / "local" / "yara"
    assert (broken / "broken.yar").is_file()
    err = (broken / "broken.yar.error.txt").read_text()
    assert "syntax error" in err and str(scfg.rulesets_dir) not in err  # no temp paths in errors
    # compiled ruleset works, with the external variables declared
    rules = yara.load(str(res.staging / "compiled.yarc"))
    assert [m.rule for m in rules.match(data=b"..GLEYDE-SYNC-TEST-MARKER-ONE..")] == ["Test_Good_Marker"]
    idx = json.loads((res.staging / "rules_index.json").read_text())
    assert {r["id"] for r in idx} == {"local/yara/good.yar:Test_Good_Marker", "local/yara/good.yar:Test_Uses_External",
                                     "local/yara/sub/other.yara:Test_Other"}
    man = json.loads((res.staging / "manifest.json").read_text())
    assert man["version"] == res.version and man["fpcheck"] is None
    assert "nc.yar (CC-BY-NC)" in (res.staging / "SOURCES.md").read_text()


def test_only_rule_files_and_licence_are_checked_out(scfg: Config, tmp_path: Path, upstream):
    repo, commit = upstream
    src = S.load_lock(Path(scfg.rules.lockfile))["local"]
    out = S.fetch(src, tmp_path / "co", commit, 60)
    files = sorted(p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file() and ".git" not in p.parts)
    assert "samples/phish.eml" not in files and "README.md" not in files
    assert "LICENSE" in files and "yara/good.yar" in files


def test_sync_uses_the_pinned_commit(scfg: Config, upstream):
    repo, _ = upstream
    (repo / "yara" / "later.yar").write_text('rule Later { condition: false }\n')
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "two")
    res = S.sync(scfg)
    assert not (res.staging / "rules" / "local" / "yara" / "later.yar").exists()
    assert res.reports[0].commit != git(repo, "rev-parse", "HEAD")


def test_update_moves_pin_and_writes_local_lock(scfg: Config, upstream):
    repo, _ = upstream
    (repo / "yara" / "later.yar").write_text('rule Later { condition: false }\n')
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "two")
    head = git(repo, "rev-parse", "HEAD")
    res = S.sync(scfg, update=True)
    assert (res.staging / "rules" / "local" / "yara" / "later.yar").exists()
    new = S.load_lock(scfg.rulesets_dir / "sources.lock.json")["local"]
    assert new.commit == head and new.license == "MIT" and new.reviewed_at


def test_changed_licence_at_pinned_commit_is_refused(scfg: Config, tmp_path: Path, upstream):
    repo, commit = upstream
    write_lock(Path(scfg.rules.lockfile), repo, commit, license_text="something else")
    with pytest.raises(S.SyncError, match="licence file changed"):
        S.sync(scfg)
    assert not (scfg.rulesets_dir / "staging").exists()


def test_restricted_licence_needs_opt_in_and_warns(cfg: Config, tmp_path: Path):
    repo, commit = make_repo(tmp_path / "gpl", GPL)
    cfg.rules.lockfile = str(write_lock(tmp_path / "lock.json", repo, commit, name="gplsrc",
                                        license="GPL", license_text=GPL))
    cfg.rules.sources = ["gplsrc"]  # explicit opt-in
    res = S.sync(cfg)
    assert res.reports[0].files_compiled == 2
    assert any("restricted for commercial use" in w for w in res.warnings)


def test_restricted_rule_files_can_be_allowed(scfg: Config):
    scfg.rules.allow_restricted_rule_files = True
    rep = S.sync(scfg).reports[0]
    assert rep.files_compiled == 3 and rep.files_license_excluded == 0


def test_unknown_source(scfg: Config):
    with pytest.raises(S.SyncError, match="unknown source"):
        S.sync(scfg, only=["nope"])


def test_unpinned_lock_rejected(scfg: Config, upstream):
    repo, _ = upstream
    write_lock(Path(scfg.rules.lockfile), repo, "main")
    with pytest.raises(S.SyncError, match="full commit hash"):
        S.sync(scfg)


def test_failed_fetch_keeps_previous_staging(scfg: Config, tmp_path: Path, upstream):
    first = S.sync(scfg)
    repo, commit = upstream
    write_lock(Path(scfg.rules.lockfile), tmp_path / "missing-repo", commit)
    with pytest.raises(S.SyncError):
        S.sync(scfg)
    assert (first.staging / "manifest.json").is_file()


@pytest.mark.parametrize("text,lic", [
    ("# Detection Rule License (DRL) 1.1\n...", "DRL-1.1"),
    ("GNU GENERAL PUBLIC LICENSE Version 2 ... noncommercial distribution", "GPL"),
    ("Elastic License 2.0", "Elastic-2.0"), ("Elastic License v2", "Elastic-2.0"),
    ("https://creativecommons.org/licenses/by-nc/4.0/", "CC-BY-NC"),
    ("CC BY 4.0 - https://creativecommons.org/licenses/by/4.0/", "CC-BY-4.0"),
    ("BSD 2-Clause", "BSD"), ("Permission is hereby granted, free of charge, to any person", "MIT"),
    ("See license at https://github.com/volexity/threat-intel/LICENSE.txt", "unknown"),
])
def test_detect_license(text, lic):
    assert S.detect_license(text) == lic


def test_bundled_lock_is_pinned_and_defaults_are_commercially_usable():
    lock = S.load_lock(S.BUNDLED_LOCK)
    assert set(lock) == {"signature-base", "reversinglabs", "yara-rules", "elastic"}
    for name in RulesConfig().sources:
        assert lock[name].policy == S.OK, name
    assert lock["yara-rules"].policy == S.RESTRICTED and lock["elastic"].policy == S.RESTRICTED


def test_cli_sync(scfg: Config, monkeypatch, capsys):
    monkeypatch.setattr(cli, "load_config", lambda _: scfg)
    assert cli.main(["rules", "sync"]) == 0
    out = capsys.readouterr().out
    assert "NOT active" in out and "local" in out and "TOTAL" in out
