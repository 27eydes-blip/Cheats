from __future__ import annotations

import hashlib
import os
import stat
from pathlib import Path

import pytest

from sentinel.config import Config
from sentinel.core import run_scan
from sentinel.quarantine import QuarantineError, QuarantineVault
from sentinel.scanner.checks import EICAR
from sentinel.testdata import EXPECTED_QUARANTINE


def make_file(tmp_path: Path, name="evil.pdf.exe", data=b"harmless bytes", mode=0o755) -> Path:
    f = tmp_path / "target" / name
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(data)
    os.chmod(f, mode)
    os.utime(f, (1_700_000_000, 1_700_000_100))
    return f


def test_quarantine_moves_encrypts_and_leaves_placeholder(cfg: Config, db, tmp_path: Path):
    data = b"secret original content " * 10
    f = make_file(tmp_path, data=data)
    sha = hashlib.sha256(data).hexdigest()
    vault = QuarantineVault(cfg, db)

    item = vault.quarantine(f, 80, ["[+60] double extension"])

    # Vault file: named <sha>.bin, encrypted, no execute bits.
    vp = cfg.quarantine_dir / f"{sha}.bin"
    assert item.vault_name == vp.name and vp.exists()
    blob = vp.read_bytes()
    assert data not in blob and b"secret" not in blob
    assert stat.S_IMODE(vp.stat().st_mode) == 0o600

    # Placeholder: same name, size and mtime; zero content; not executable.
    st = f.stat()
    assert f.exists() and st.st_size == len(data)
    assert f.read_bytes() == b"\x00" * len(data)
    assert st.st_mtime == pytest.approx(1_700_000_100)
    assert not st.st_mode & 0o111

    # DB record
    row = db.query_one("SELECT * FROM quarantine WHERE id=?", (item.id,))
    assert row["original_path"] == str(f.resolve()) and row["sha256"] == sha
    assert row["score"] == 80 and row["status"] == "quarantined" and row["quarantined_at"]


def test_restore_round_trip(cfg: Config, db, tmp_path: Path):
    data = b"restore me please"
    f = make_file(tmp_path, data=data, mode=0o750)
    vault = QuarantineVault(cfg, db)
    item = vault.quarantine(f, 90, [])
    dest = vault.restore(item.id)
    assert dest == f.resolve()
    assert f.read_bytes() == data
    assert stat.S_IMODE(f.stat().st_mode) == 0o750
    assert f.stat().st_mtime == pytest.approx(1_700_000_100)
    assert not (cfg.quarantine_dir / item.vault_name).exists()
    assert vault.get(item.id).status == "restored"
    with pytest.raises(QuarantineError):
        vault.restore(item.id)


def test_restore_refuses_if_placeholder_was_replaced(cfg: Config, db, tmp_path: Path):
    f = make_file(tmp_path)
    vault = QuarantineVault(cfg, db)
    item = vault.quarantine(f, 90, [])
    f.write_bytes(b"someone put something new here")
    with pytest.raises(QuarantineError, match="not the Sentinel placeholder"):
        vault.restore(item.id)
    alt = tmp_path / "elsewhere" / "copy.bin"
    assert vault.restore(item.id, to=alt) == alt.resolve()
    assert alt.read_bytes() == b"harmless bytes"


def test_restore_force_overwrites(cfg: Config, db, tmp_path: Path):
    f = make_file(tmp_path)
    vault = QuarantineVault(cfg, db)
    item = vault.quarantine(f, 90, [])
    f.write_bytes(b"changed")
    vault.restore(item.id, force=True)
    assert f.read_bytes() == b"harmless bytes"


def test_tampered_vault_detected(cfg: Config, db, tmp_path: Path):
    f = make_file(tmp_path)
    vault = QuarantineVault(cfg, db)
    item = vault.quarantine(f, 90, [])
    vp = cfg.quarantine_dir / item.vault_name
    os.chmod(vp, 0o600)
    blob = bytearray(vp.read_bytes())
    blob[-5] ^= 0xFF
    vp.write_bytes(bytes(blob))
    with pytest.raises(QuarantineError, match="tampered"):
        vault.restore(item.id)


def test_wrong_key_cannot_decrypt(cfg: Config, db, tmp_path: Path, monkeypatch):
    f = make_file(tmp_path)
    item = QuarantineVault(cfg, db).quarantine(f, 90, [])
    from cryptography.fernet import Fernet
    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", Fernet.generate_key().decode())
    with pytest.raises(QuarantineError, match="wrong quarantine key"):
        QuarantineVault(cfg, db).restore(item.id)


def test_key_file_is_private(cfg: Config, db):
    QuarantineVault(cfg, db)
    assert stat.S_IMODE(cfg.key_path.stat().st_mode) == 0o600


def test_same_content_two_paths_shares_vault_file(cfg: Config, db, tmp_path: Path):
    a = make_file(tmp_path, "a.pdf.exe", b"same")
    b = make_file(tmp_path, "b.pdf.exe", b"same")
    vault = QuarantineVault(cfg, db)
    ia, ib = vault.quarantine(a, 80, []), vault.quarantine(b, 80, [])
    assert ia.vault_name == ib.vault_name
    vault.restore(ia.id)
    assert (cfg.quarantine_dir / ib.vault_name).exists()  # still needed by b
    vault.restore(ib.id)
    assert not (cfg.quarantine_dir / ib.vault_name).exists()


def test_symlink_not_quarantined(cfg: Config, db, tmp_path: Path):
    real = make_file(tmp_path)
    link = tmp_path / "link.exe"
    link.symlink_to(real)
    with pytest.raises(QuarantineError, match="not a regular file"):
        QuarantineVault(cfg, db).quarantine(link, 90, [])
    assert real.read_bytes() == b"harmless bytes"  # target untouched


def test_run_scan_quarantines_above_threshold(cfg: Config, db, samples):
    root = samples["eicar.com"].parent
    summary = run_scan(cfg, db, root)
    names = {Path(r.path).relative_to(root.resolve()).as_posix() for r, _ in summary.quarantined}
    assert names == {k for k, v in EXPECTED_QUARANTINE.items() if v}
    assert not summary.quarantine_errors
    # Placeholders present, contents gone
    assert samples["eicar.com"].read_bytes() == b"\x00" * len(EICAR)

    # Re-scan: untouched placeholders are skipped, nothing new quarantined.
    again = run_scan(cfg, db, root)
    assert not again.quarantined
    scanned = {Path(r.path).name for r in again.results}
    assert "eicar.com" not in scanned

    # A placeholder replaced by new content is scanned (and caught) again.
    samples["eicar.com"].write_bytes(EICAR)
    third = run_scan(cfg, db, root)
    assert [Path(r.path).name for r, _ in third.quarantined] == ["eicar.com"]


def test_dry_run_does_not_touch_files(cfg: Config, db, samples):
    root = samples["eicar.com"].parent
    summary = run_scan(cfg, db, root, quarantine=False)
    assert not summary.quarantined
    assert samples["eicar.com"].read_bytes() == EICAR
    scan = db.query_one("SELECT * FROM scans WHERE id=?", (summary.scan_id,))
    assert scan["files_flagged"] > 0 and scan["files_quarantined"] == 0


def test_scan_skips_data_dir(cfg: Config, db, tmp_path: Path):
    # data dir inside the scanned tree must not be scanned (vault, DB, key)
    cfg.data_dir = tmp_path / "tree" / ".sentinel"
    cfg.ensure_dirs()
    (tmp_path / "tree" / "ok.txt").write_text("hi")
    summary = run_scan(cfg, db, tmp_path / "tree")
    assert [Path(r.path).name for r in summary.results] == ["ok.txt"]
