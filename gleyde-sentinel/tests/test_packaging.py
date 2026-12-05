"""Packaging: frozen-build service commands, shipped data files, installer scripts (static checks)."""
from __future__ import annotations

import hashlib
import shutil
import subprocess
import sys
import tarfile
import tomllib
from pathlib import Path

import pytest

from sentinel import service as SV

ROOT = Path(__file__).resolve().parents[1]
PKG = ROOT / "packaging"


def test_frozen_build_runs_its_own_executable_in_services():
    exe = r"C:\Program Files\Gleyde Sentinel\sentinel.exe"
    assert SV.watcher_command(exe, "C:/cfg.toml", frozen=True) == [exe, "--config", "C:/cfg.toml", "canary", "watch"]
    assert SV.watcher_command(exe, None, kind="scheduler", frozen=True) == [exe, "schedule", "daemon"]
    assert SV.watcher_command("/usr/bin/python3", None, frozen=False)[:4] == ["/usr/bin/python3", "-P", "-m", "sentinel"]
    # the pythonw swap must leave the bundled exe alone
    assert SV._windowless_python(exe) == exe


def test_frozen_flag_follows_sys_frozen(monkeypatch):
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    assert SV.is_frozen() and SV.watcher_command("/opt/gleyde-sentinel/sentinel", None)[1:] == ["canary", "watch"]


def test_package_data_covers_every_data_file_in_the_source_tree():
    globs = tomllib.loads((ROOT / "pyproject.toml").read_text())["tool"]["setuptools"]["package-data"]["sentinel"]
    src = ROOT / "sentinel"
    data = [p for p in src.rglob("*") if p.is_file() and p.suffix not in (".py", ".pyc") and "__pycache__" not in p.parts]
    missing = [str(p.relative_to(src)) for p in data if not any(p.relative_to(src).match(g) for g in globs)]
    assert not missing, f"not shipped in the wheel or the bundle: {missing}"


def test_spec_collects_the_package_data_too():
    spec = (PKG / "sentinel.spec").read_text()
    for ext in ("html", "yar", "json"):
        assert f"*.{ext}" in spec


def test_installers_verify_the_checksum_before_extracting():
    sh = (PKG / "install.sh").read_text()
    assert sh.index("CHECKSUM MISMATCH") < sh.index("tar --no-same-owner -xzf")
    ps = (PKG / "install.ps1").read_text()
    assert ps.index("Get-FileHash") < ps.index("Expand-Archive")
    for text in (sh, ps):
        assert "uninstall" in text.lower()


@pytest.mark.skipif(sys.platform == "win32" or not shutil.which("sh"), reason="POSIX shell installer")
def test_install_sh_refuses_a_tampered_archive_and_uninstalls_cleanly(tmp_path):
    # A fake bundle: the installer only needs gleyde-sentinel/sentinel to be executable.
    bundle = tmp_path / "src" / "gleyde-sentinel"
    bundle.mkdir(parents=True)
    exe = bundle / "sentinel"
    exe.write_text("#!/bin/sh\necho sentinel 9.9.9\n")
    exe.chmod(0o755)
    archive = tmp_path / "gleyde-sentinel-9.9.9-test.tar.gz"
    with tarfile.open(archive, "w:gz") as tf:
        tf.add(bundle, arcname="gleyde-sentinel")
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    (tmp_path / "gleyde-sentinel-9.9.9-test.sha256").write_text(f"{digest}  {archive.name}\n")
    opts = ["--prefix", str(tmp_path / "opt"), "--bindir", str(tmp_path / "bin"), "--state", str(tmp_path / "state"),
            "--no-setup", "--no-services"]

    def run(*args):
        return subprocess.run(["sh", str(PKG / "install.sh"), *args], capture_output=True, text=True,
                              stdin=subprocess.DEVNULL, timeout=60)

    bad = tmp_path / "tampered.tar.gz"
    bad.write_bytes(archive.read_bytes() + b"x")
    r = run(str(bad), "--sha256", str(tmp_path / "gleyde-sentinel-9.9.9-test.sha256"), *opts)
    assert r.returncode != 0 and "CHECKSUM MISMATCH" in r.stderr and not (tmp_path / "opt").exists()

    (tmp_path / "nosum.tar.gz").write_bytes(archive.read_bytes())
    r = run(str(tmp_path / "nosum.tar.gz"), *opts)
    assert r.returncode != 0 and "Refusing" in r.stderr

    r = run(str(archive), *opts)
    assert r.returncode == 0, r.stderr
    out = subprocess.run([str(tmp_path / "bin" / "sentinel")], capture_output=True, text=True).stdout
    assert "9.9.9" in out

    (tmp_path / "state" / "keep.txt").write_text("vault")
    r = run("--uninstall", *opts[:6])
    assert r.returncode == 0, r.stderr
    assert not (tmp_path / "opt").exists() and not (tmp_path / "bin" / "sentinel").exists()
    assert (tmp_path / "state" / "keep.txt").exists()  # quarantine vault and history are kept


@pytest.mark.skipif(sys.platform == "win32" or not shutil.which("sh"), reason="POSIX shell installer")
def test_install_sh_will_not_delete_a_foreign_folder(tmp_path):
    (tmp_path / "opt").mkdir()
    (tmp_path / "opt" / "precious").write_text("x")
    r = subprocess.run(["sh", str(PKG / "install.sh"), "--uninstall", "--prefix", str(tmp_path / "opt"),
                        "--bindir", str(tmp_path / "bin")], capture_output=True, text=True, timeout=60)
    assert r.returncode != 0 and (tmp_path / "opt" / "precious").exists()
