from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

from sentinel.config import Config
from sentinel.scanner import Scanner
from sentinel.scanner import checks
from sentinel.testdata import EXPECTED_QUARANTINE


def by_name(results, root: Path) -> dict:
    return {Path(r.path).relative_to(root.resolve()).as_posix(): r for r in results}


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


def _spy_os_open(monkeypatch) -> list[tuple[str, int]]:
    calls: list[tuple[str, int]] = []
    real = os.open

    def spy(path, flags, *a, **kw):
        calls.append((str(path), flags))
        return real(path, flags, *a, **kw)

    monkeypatch.setattr(os, "open", spy)
    return calls


def test_skip_paths_are_never_opened(cfg: Config, samples, monkeypatch):
    root = samples["eicar.com"].parent
    skipped = samples["invoice.pdf.exe"]
    calls = _spy_os_open(monkeypatch)
    results = Scanner(cfg.scanner).scan(root, skip_paths=[str(skipped)])
    assert all(r.path != str(skipped.resolve()) for r in results)
    assert str(skipped.resolve()) not in [p for p, _ in calls]


def test_files_opened_read_only_nofollow_nonblocking(cfg: Config, samples, monkeypatch):
    calls = _spy_os_open(monkeypatch)
    Scanner(cfg.scanner, blocklist=set()).scan(samples["eicar.com"].parent)
    assert calls
    for _, flags in calls:
        assert flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC) == 0
        # O_NOFOLLOW / O_NONBLOCK do not exist on Windows (no symlink-swap or FIFO risk there:
        # the scanner lstat()s first and skips anything that is not a regular file).
        for name in ("O_NOFOLLOW", "O_NONBLOCK"):
            if hasattr(os, name):
                assert flags & getattr(os, name), name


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


@pytest.mark.skipif(os.name == "nt", reason="chmod 0 does not make a file unreadable on Windows (ACLs do)")
def test_unreadable_file_reports_error(cfg: Config, tmp_path: Path):
    if os.geteuid() == 0:
        pytest.skip("root can read anything")
    f = tmp_path / "locked"
    f.write_text("x")
    os.chmod(f, 0)
    r = Scanner(cfg.scanner).scan_file(f)
    assert r and r.error


# ---- Phase 1.5: virtual filesystems, timeouts, size cap ---------------------
@pytest.mark.skipif(not os.path.isdir("/proc/self"), reason="needs /proc")
def test_proc_sys_dev_are_skipped_by_default(cfg: Config):
    sc = Scanner(cfg.scanner)
    for p in ("/proc", "/sys", "/dev"):
        with pytest.raises(ValueError, match="skipped"):
            sc.check_target(Path(p))
    with pytest.raises(ValueError):
        sc.check_target(Path("/proc/self/status"))


def test_virtual_fs_mounts_are_pruned(cfg: Config, tmp_path: Path):
    root = tmp_path / "root"
    (root / "data").mkdir(parents=True)
    (root / "data" / "ok.txt").write_text("hi")
    (root / "fakeproc" / "1").mkdir(parents=True)
    (root / "fakeproc" / "1" / "kmsg").write_text("never read me")
    mounts = {str(root / "fakeproc"): "proc", str(root / "data"): "ext4"}
    results = Scanner(cfg.scanner, mount_table=mounts).scan(root)
    assert [Path(r.path).name for r in results] == ["ok.txt"]


def test_skip_paths_configurable(cfg: Config, tmp_path: Path):
    root = tmp_path / "root"
    (root / "private").mkdir(parents=True)
    (root / "private" / "x.txt").write_text("x")
    (root / "y.txt").write_text("y")
    cfg.scanner.skip_paths = [str(root / "private")]
    assert [Path(r.path).name for r in Scanner(cfg.scanner, mount_table={}).scan(root)] == ["y.txt"]
    # Removing /proc from the list allows scanning it explicitly.
    cfg.scanner.skip_paths = []
    cfg.scanner.skip_fs_types = []
    Scanner(cfg.scanner, mount_table={}).check_target(Path("/proc"))


def test_mount_table_parsing(tmp_path: Path):
    from sentinel.scanner.engine import read_mount_table
    f = tmp_path / "mounts"
    f.write_text("proc /proc proc rw 0 0\nsysfs /sys sysfs rw 0 0\n/dev/sda1 /mnt/my\\040disk ext4 rw 0 0\n")
    assert read_mount_table(str(f)) == {"/proc": "proc", "/sys": "sysfs", "/mnt/my disk": "ext4"}


def test_oversized_files_are_not_read(cfg: Config, tmp_path: Path, monkeypatch):
    f = tmp_path / "big.bin"
    f.write_bytes(b"x" * 5000)
    cfg.scanner.max_file_size = 1000
    calls = _spy_os_open(monkeypatch)
    r = Scanner(cfg.scanner).scan_file(f)
    assert r and r.skipped and "max_file_size" in r.skipped and r.sha256 == ""
    assert not calls


def test_blocking_read_is_abandoned(cfg: Config, tmp_path: Path, monkeypatch):
    import threading
    from sentinel.scanner import engine
    f = tmp_path / "stuck.txt"
    f.write_text("x")
    g = tmp_path / "fine.txt"
    g.write_text("y")
    release = threading.Event()
    unblocked: list[bool] = []
    real = engine.read_file

    def blocking(path, *a, **kw):
        if str(path).endswith("stuck.txt"):
            unblocked.append(release.wait(120))  # simulates a read stuck in the kernel (e.g. /proc/kmsg)
        return real(path, *a, **kw)

    monkeypatch.setattr(engine, "read_file", blocking)
    cfg.scanner.read_timeout = 0.3
    results = Scanner(cfg.scanner).scan(tmp_path)
    # Direct check, no stopwatch: the scan came back while the stuck read was still stuck.
    assert unblocked == []
    release.set()
    by = {Path(r.path).name: r for r in results}
    assert "timed out" in (by["stuck.txt"].error or "")
    assert by["fine.txt"].error is None and len(by["fine.txt"].sha256) == 64  # scanning continued


def test_slow_read_hits_deadline(cfg: Config, tmp_path: Path, monkeypatch):
    from sentinel.scanner import engine
    f = tmp_path / "slow.bin"
    f.write_bytes(b"z" * (engine.CHUNK * 3))
    real_read = os.read

    def slow(fd, n):
        time.sleep(0.25)
        return real_read(fd, n)

    monkeypatch.setattr(os, "read", slow)
    cfg.scanner.read_timeout = 0.4
    r = Scanner(cfg.scanner).scan_file(f)
    assert r and "timed out" in (r.error or "")


def test_scan_of_proc_refused_without_recording(cfg: Config, db):
    from sentinel.core import run_scan
    if not os.path.isdir("/proc/self"):
        pytest.skip("needs /proc")
    with pytest.raises(ValueError):
        run_scan(cfg, db, "/proc")
    assert db.query("SELECT * FROM scans") == []


def test_old_database_is_migrated(tmp_path: Path):
    import sqlite3
    from sentinel.db import Database
    p = tmp_path / "old.db"
    con = sqlite3.connect(p)
    con.executescript("CREATE TABLE scans (id INTEGER PRIMARY KEY, target TEXT NOT NULL, started_at TEXT NOT NULL,"
                      " finished_at TEXT, files_scanned INTEGER NOT NULL DEFAULT 0, files_flagged INTEGER NOT NULL"
                      " DEFAULT 0, files_quarantined INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0);"
                      "CREATE TABLE scan_results (id INTEGER PRIMARY KEY, scan_id INTEGER, path TEXT, sha256 TEXT,"
                      " size INTEGER, score INTEGER, reasons TEXT);")
    con.close()
    db = Database(p)
    sid = db.start_scan("x")
    db.add_scan_result(sid, "/a", "", 0, 0, [], note="skipped")
    db.finish_scan(sid, 1, 0, 0, 0, 1)
    assert db.query_one("SELECT files_skipped FROM scans")["files_skipped"] == 1


# ---- Phase 1.5: false positives, second signal, allowlist -------------------
def _scan_one(cfg: Config, path: Path, **kw):
    sc = Scanner(cfg.scanner, threshold=cfg.quarantine.threshold, **kw)
    return sc.scan_file(path)


def test_normal_js_and_sh_not_scored_on_extension(cfg: Config, tmp_path: Path):
    old = time.time() - 60 * 86400
    for name, body in [("app.js", b"console.log('hi')\n"), ("build.sh", b"#!/bin/sh\nmake\n"),
                       ("notes.txt.sh", b"echo hi\n"), ("jquery.min.js", b"!function(){}();")]:
        f = tmp_path / name
        f.write_bytes(body)
        os.utime(f, (old, old))
        r = _scan_one(cfg, f)
        assert r.score == 0, (name, r.reasons)


def test_fresh_normal_script_stays_low(cfg: Config, tmp_path: Path):
    f = tmp_path / "deploy.sh"
    f.write_bytes(b"#!/bin/sh\nmake\n")
    os.chmod(f, 0o755)
    r = _scan_one(cfg, f)
    assert r.score == 20  # recent change only, far below the threshold


def test_txt_sh_is_not_a_double_extension(tmp_path: Path):
    assert checks.check_extensions(tmp_path / "notes.txt.sh", b"") == []
    assert [f.check for f in checks.check_extensions(tmp_path / "notes.txt.js", b"")] == ["double_extension"]


def test_single_signal_capped_below_threshold(cfg: Config, tmp_path: Path):
    # Strong name signal alone (old file): capped at threshold - 1.
    f = tmp_path / "invoice.pdf.scr"
    f.write_bytes(b"harmless")
    old = time.time() - 60 * 86400
    os.utime(f, (old, old))
    r = _scan_one(cfg, f)
    assert r.score == cfg.quarantine.threshold - 1
    assert any(x.startswith("[cap]") for x in r.reasons)
    # Same file, recently modified: second signal -> may cross the threshold.
    os.utime(f)
    assert _scan_one(cfg, f).score >= cfg.quarantine.threshold


def test_content_only_signals_capped(cfg: Config, tmp_path: Path):
    old = time.time() - 60 * 86400
    f = tmp_path / "helper.js"
    f.write_bytes(b"// WScript.Shell ActiveXObject powershell cmd.exe adodb.stream\n")
    os.utime(f, (old, old))
    r = _scan_one(cfg, f)
    assert r.score < cfg.quarantine.threshold  # markers alone, no second signal


def test_decisive_findings_not_capped(cfg: Config, tmp_path: Path):
    f = tmp_path / "x.txt"
    f.write_bytes(checks.EICAR)
    old = time.time() - 60 * 86400
    os.utime(f, (old, old))
    assert _scan_one(cfg, f).score == 100


def test_odd_location_is_a_second_signal(cfg: Config, tmp_path: Path):
    cfg.scanner.odd_locations = ["/Downloads/"]
    d = tmp_path / "home" / "Downloads"
    d.mkdir(parents=True)
    f = d / "photo.jpg.scr"
    f.write_bytes(b"harmless")
    old = time.time() - 60 * 86400
    os.utime(f, (old, old))
    r = _scan_one(cfg, f)
    assert any("unusual location" in x for x in r.reasons)
    assert r.score >= cfg.quarantine.threshold
    # Non-executables in odd locations are fine.
    g = d / "song.mp3"
    g.write_bytes(b"ID3")
    assert _scan_one(cfg, g).score == 0


def test_odd_location_windows_paths():
    f = checks.check_odd_location(Path(r"C:\Users\bob\AppData\Roaming\x.exe"), b"MZ", 0o644,
                                  ["/appdata/roaming/"])
    assert f is not None


def test_allowlist_parsing(tmp_path: Path):
    h = "b" * 64
    al = checks.Allowlist.parse(f"# trusted\nsha256:{h}\n{'c' * 64}\npath:/opt/vendor/\npath:/srv/*.bin\n")
    assert al.hashes == {h, "c" * 64}
    assert al.match_path("/opt/vendor/x/y.exe") and al.match_path("/srv/a.bin")
    assert al.match_path("/opt/vendorX/y.exe") is None and al.match_path("/srv/a.txt") is None


def test_allowlisted_hash_clears_heuristics(cfg: Config, tmp_path: Path):
    f = tmp_path / "invoice.pdf.exe"
    f.write_bytes(b"vendor installer")
    import hashlib
    al = checks.Allowlist(hashes={hashlib.sha256(b"vendor installer").hexdigest()})
    r = _scan_one(cfg, f, allowlist=al)
    assert r.score == 0 and r.note == "allowlisted hash"


def test_allowlist_never_overrides_blocklist(cfg: Config, tmp_path: Path):
    f = tmp_path / "e.com"
    f.write_bytes(checks.EICAR)
    r = _scan_one(cfg, f, allowlist=checks.Allowlist(hashes={checks.EICAR_SHA256}))
    assert r.score == 100 and "blocklist wins" in r.note


def test_allowlisted_paths_not_opened(cfg: Config, tmp_path: Path, monkeypatch):
    trusted = tmp_path / "vendor"
    trusted.mkdir()
    (trusted / "tool.exe").write_bytes(b"MZ")
    (tmp_path / "other.txt").write_text("x")
    single = tmp_path / "one.exe"
    single.write_bytes(b"MZ")
    al = checks.Allowlist.parse(f"path:{trusted}/\npath:{single}\n")
    calls = _spy_os_open(monkeypatch)
    results = Scanner(cfg.scanner, allowlist=al, mount_table={}).scan(tmp_path)
    opened = {Path(p).name for p, _ in calls}
    assert "tool.exe" not in opened and "one.exe" not in opened and "other.txt" in opened
    by = {Path(r.path).name: r for r in results}
    assert "tool.exe" not in by  # pruned directory
    assert by["one.exe"].skipped.startswith("allowlisted")


def test_run_scan_uses_allowlist_file(cfg: Config, db, tmp_path: Path):
    from sentinel.core import run_scan
    root = tmp_path / "t"
    root.mkdir()
    f = root / "invoice.pdf.exe"
    f.write_bytes(b"known good")
    import hashlib
    cfg.allowlist_path.write_text("sha256:" + hashlib.sha256(b"known good").hexdigest() + "\n")
    s = run_scan(cfg, db, root)
    assert not s.quarantined and f.read_bytes() == b"known good"
