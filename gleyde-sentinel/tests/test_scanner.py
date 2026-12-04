from __future__ import annotations

import builtins
import os
import time
from pathlib import Path

import pytest

from sentinel.config import Config
from sentinel.scanner import Scanner
from sentinel.scanner import checks
from sentinel.testdata import EXPECTED_QUARANTINE


def by_name(results, root: Path) -> dict:
    return {str(Path(r.path).relative_to(root.resolve())): r for r in results}


def test_eicar_constant_is_canonical():
    assert len(checks.EICAR) == 68
    import hashlib
    assert hashlib.sha256(checks.EICAR).hexdigest() == checks.EICAR_SHA256


def test_sample_tree_scores_match_expectations(cfg: Config, samples):
    root = samples["clean/readme.txt"].parent.parent
    results = by_name(Scanner(cfg.scanner).scan(root), root)
    assert set(results) == set(EXPECTED_QUARANTINE)
    for name, should_flag in EXPECTED_QUARANTINE.items():
        r = results[name]
        assert (r.score >= cfg.quarantine.threshold) is should_flag, (name, r.score, r.reasons)
        assert 0 <= r.score <= 100
        assert len(r.sha256) == 64


def test_reasons_are_listed(cfg: Config, samples):
    root = samples["eicar.com"].parent
    r = by_name(Scanner(cfg.scanner).scan(root), root)
    assert any("EICAR" in x for x in r["eicar.com"].reasons)
    assert any("blocklist" in x for x in r["eicar.com"].reasons)  # bundled EICAR hash
    assert any("double extension" in x for x in r["invoice.pdf.exe"].reasons)
    assert any(".scr" in x for x in r["holiday_photos.scr"].reasons)
    assert any("dropper markers" in x for x in r["update_helper.js"].reasons)
    assert any("high entropy" in x for x in r["packed.dat"].reasons)
    assert any("ELF" in x for x in r["fake_tool"].reasons)
    assert r["old_tool.sh"].score == 0
    assert any("blocklist" in x for x in r["blocked_sample.dat"].reasons)
    assert r["clean/readme.txt"].score == 0
    # zip is high entropy but a known container -> small score
    assert 0 < r["clean/archive.zip"].score <= 10


def test_eicar_detected_anywhere_in_sample(cfg: Config, tmp_path: Path):
    f = tmp_path / "x.txt"
    f.write_bytes(b"prefix " + checks.EICAR + b" suffix")
    r = Scanner(cfg.scanner).scan_file(f)
    assert r and r.score == 100


def test_double_extension_padding_trick(tmp_path: Path):
    f = tmp_path / "report.pdf     .exe"
    f.write_bytes(b"x")
    names = [x.check for x in checks.check_extensions(f, b"x")]
    assert "double_extension" in names


def test_entropy():
    assert checks.shannon_entropy(b"") == 0
    assert checks.shannon_entropy(b"\x00" * 100) == 0
    assert checks.shannon_entropy(bytes(range(256)) * 4) == pytest.approx(8.0)


def test_recent_executable_age(tmp_path: Path):
    f = tmp_path / "tool"
    now = time.time()
    assert checks.check_recent_executable(f, b"MZ", 0o644, now - 86400, 7, now) is not None
    assert checks.check_recent_executable(f, b"MZ", 0o644, now - 30 * 86400, 7, now) is None
    assert checks.check_recent_executable(f, b"hello", 0o644, now, 7, now) is None


def test_blocklist_parsing():
    h = "a" * 64
    text = f"# comment\n{h.upper()}  # note\nnot-a-hash\n\n"
    assert checks.parse_blocklist(text) == {h}


def test_skip_paths_are_never_opened(cfg: Config, samples, monkeypatch):
    root = samples["eicar.com"].parent
    skipped = samples["invoice.pdf.exe"]
    opened: list[str] = []
    real_open = builtins.open

    def spy(file, mode="r", *a, **kw):
        opened.append(str(file))
        return real_open(file, mode, *a, **kw)

    monkeypatch.setattr(builtins, "open", spy)
    results = Scanner(cfg.scanner).scan(root, skip_paths=[str(skipped)])
    assert all(r.path != str(skipped.resolve()) for r in results)
    assert str(skipped.resolve()) not in opened


def test_files_opened_read_only(cfg: Config, samples, monkeypatch):
    modes: list[str] = []
    real_open = builtins.open

    def spy(file, mode="r", *a, **kw):
        modes.append(mode)
        return real_open(file, mode, *a, **kw)

    monkeypatch.setattr(builtins, "open", spy)
    Scanner(cfg.scanner, blocklist=set()).scan(samples["eicar.com"].parent)
    assert modes and set(modes) == {"rb"}


@pytest.mark.skipif(not hasattr(os, "mkfifo"), reason="POSIX only")
def test_symlinks_and_fifos_are_skipped(cfg: Config, tmp_path: Path):
    d = tmp_path / "t"
    d.mkdir()
    target = tmp_path / "outside.txt"
    target.write_bytes(checks.EICAR)
    (d / "link").symlink_to(target)
    os.mkfifo(d / "pipe")  # opening this would block forever
    (d / "ok.txt").write_text("hi")
    results = Scanner(cfg.scanner).scan(d)
    assert [Path(r.path).name for r in results] == ["ok.txt"]


def test_unreadable_file_reports_error(cfg: Config, tmp_path: Path):
    if os.geteuid() == 0:
        pytest.skip("root can read anything")
    f = tmp_path / "locked"
    f.write_text("x")
    os.chmod(f, 0)
    r = Scanner(cfg.scanner).scan_file(f)
    assert r and r.error
