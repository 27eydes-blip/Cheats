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
from sentinel.quarantine.placeholder import MAGIC, MARKER_LEN, make_marker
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
    if os.name == "posix":  # Windows has ACLs, not mode bits (os.chmod only sets read-only)
        assert stat.S_IMODE(vp.stat().st_mode) == 0o600

    # Placeholder: same name, size and mtime; marker + zeros only; not executable.
    st = f.stat()
    assert f.exists() and st.st_size == len(data)
    content = f.read_bytes()
    assert content[:MARKER_LEN] == make_marker(vault.placeholder_key, sha)
    assert content[MARKER_LEN:] == b"\x00" * (len(data) - MARKER_LEN)
    assert st.st_mtime == pytest.approx(1_700_000_100)
    if os.name == "posix":  # Windows has no exec bits (st_mode reports 0o777 for most files)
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
    if os.name == "posix":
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
    ph = samples["eicar.com"].read_bytes()
    assert EICAR not in ph and ph.startswith(MAGIC) and len(ph) == len(EICAR)

    # Re-scan: placeholders are recognised and never quarantined again.
    again = run_scan(cfg, db, root)
    assert not again.quarantined
    eicar = next(r for r in again.results if Path(r.path).name == "eicar.com")
    assert eicar.score == 0 and "Sentinel placeholder" in eicar.note and "tag verified" in eicar.note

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


# ---- Phase 1.5: hash-tagged placeholders ------------------------------------
def _quarantine_samples(cfg, db, samples):
    root = samples["eicar.com"].parent
    first = run_scan(cfg, db, root)
    assert first.quarantined
    return root, first


def test_placeholder_never_requarantined_even_with_exec_bits_and_new_mtime(cfg: Config, db, samples):
    """Simulates Windows, where .exe/.scr/.js always report execute bits."""
    root, first = _quarantine_samples(cfg, db, samples)
    for r, _ in first.quarantined:
        os.chmod(r.path, 0o755)
        os.utime(r.path)  # "recently modified" too
    for _ in range(3):
        again = run_scan(cfg, db, root)
        assert not again.quarantined, [r.path for r, _ in again.quarantined]
    assert len(db.query("SELECT * FROM quarantine")) == len(first.quarantined)


def test_placeholder_recognised_without_database_record(cfg: Config, db, samples):
    root, first = _quarantine_samples(cfg, db, samples)
    db.execute("DELETE FROM quarantine")
    again = run_scan(cfg, db, root)
    assert not again.quarantined
    notes = [r.note for r in again.results if r.note]
    assert notes and all("no active quarantine record" in n for n in notes)


def test_placeholder_recognised_after_key_change_but_unverified(cfg: Config, db, samples, monkeypatch):
    root, first = _quarantine_samples(cfg, db, samples)
    from cryptography.fernet import Fernet
    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", Fernet.generate_key().decode())
    again = run_scan(cfg, db, root)
    assert not again.quarantined
    assert any("NOT verified" in (r.note or "") for r in again.results)


def test_payload_appended_to_placeholder_is_caught(cfg: Config, db, samples):
    root, _ = _quarantine_samples(cfg, db, samples)
    f = samples["eicar.com"]
    f.write_bytes(f.read_bytes() + EICAR)  # marker + zeros + real content
    again = run_scan(cfg, db, root)
    assert [Path(r.path).name for r, _ in again.quarantined] == ["eicar.com"]


def test_payload_inside_padding_is_caught(cfg: Config, db, samples):
    root, _ = _quarantine_samples(cfg, db, samples)
    f = samples["invoice.pdf.exe"]
    data = bytearray(f.read_bytes())
    data[MARKER_LEN + 1] = 0x41  # one non-zero byte in the padding
    f.write_bytes(bytes(data))
    again = run_scan(cfg, db, root)
    assert "invoice.pdf.exe" in [Path(r.path).name for r, _ in again.quarantined]


def test_vault_refuses_placeholder_directly(cfg: Config, db, tmp_path: Path):
    f = make_file(tmp_path)
    vault = QuarantineVault(cfg, db)
    vault.quarantine(f, 90, [])
    with pytest.raises(QuarantineError, match="placeholder"):
        vault.quarantine(f, 90, [])


def test_tiny_file_placeholder_grows_to_marker(cfg: Config, db, tmp_path: Path):
    f = make_file(tmp_path, data=b"tiny")
    item = QuarantineVault(cfg, db).quarantine(f, 90, [])
    assert f.stat().st_size == MARKER_LEN
    QuarantineVault(cfg, db).restore(item.id)
    assert f.read_bytes() == b"tiny"


def test_forged_marker_with_payload_is_not_a_placeholder(cfg: Config):
    from sentinel.quarantine import placeholder
    marker = make_marker(b"k" * 32, "ab" * 32)
    data = marker + b"\x00" * 100 + b"payload"
    assert placeholder.identify_bytes(data, b"k" * 32) is None
    assert placeholder.identify_bytes(marker + b"\x00" * 100, b"k" * 32).verified
    assert not placeholder.identify_bytes(marker + b"\x00" * 100, b"x" * 32).verified
