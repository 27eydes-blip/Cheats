from __future__ import annotations

import os
from pathlib import Path

import keyring
import pytest
from cryptography.fernet import Fernet
from keyring.backends import fail

from sentinel import cli, keystore
from sentinel.config import Config
from sentinel.core import run_scan
from sentinel.quarantine import QuarantineError, QuarantineVault
from sentinel.scanner.checks import EICAR


def files_under(p: Path) -> list[Path]:
    return [f for f in p.rglob("*") if f.is_file()]


@pytest.fixture
def no_keyring():
    previous = keyring.get_keyring()
    keyring.set_keyring(fail.Keyring())
    yield
    keyring.set_keyring(previous)


def make_target(tmp_path: Path) -> Path:
    f = tmp_path / "t" / "invoice.pdf.exe"
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(b"harmless")
    return f


def test_new_key_goes_to_keychain_not_disk(cfg: Config, db, tmp_path: Path, memory_keyring):
    vault = QuarantineVault(cfg, db)
    assert vault.key_source == "keyring"
    stored = memory_keyring.store[(keystore.KEYRING_SERVICE, keystore.account_name(cfg))]
    Fernet(stored.encode())
    assert not keystore.legacy_key_path(cfg).exists()
    for f in files_under(cfg.data_dir):
        assert stored.encode() not in f.read_bytes(), f  # key is nowhere in the data dir


def test_same_key_reused(cfg: Config, db, tmp_path: Path):
    f = make_target(tmp_path)
    item = QuarantineVault(cfg, db).quarantine(f, 90, [])
    QuarantineVault(cfg, db).restore(item.id)
    assert f.read_bytes() == b"harmless"


def test_env_var_wins_over_keychain(cfg: Config, db, monkeypatch, memory_keyring):
    key = Fernet.generate_key().decode()
    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", key)
    assert keystore.get_key(cfg).source == "env"
    assert memory_keyring.store == {}


def test_no_keychain_no_env_refuses_with_instructions(cfg: Config, db, no_keyring):
    with pytest.raises(QuarantineError, match="sentinel key generate"):
        QuarantineVault(cfg, db)
    assert not keystore.legacy_key_path(cfg).exists()


def test_no_keychain_uses_env(cfg: Config, db, tmp_path: Path, no_keyring, monkeypatch):
    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", Fernet.generate_key().decode())
    f = make_target(tmp_path)
    vault = QuarantineVault(cfg, db)
    assert vault.key_source == "env"
    vault.restore(vault.quarantine(f, 90, []).id)


def test_invalid_env_key(cfg: Config, monkeypatch):
    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", "not-a-key")
    with pytest.raises(keystore.KeyUnavailable, match="not a valid Fernet key"):
        keystore.get_key(cfg)


def test_locked_keychain_treated_as_unavailable(cfg: Config, memory_keyring, monkeypatch):
    def locked(*a, **k):
        raise keyring.errors.KeyringLocked("locked")
    monkeypatch.setattr(memory_keyring, "get_password", locked)
    assert keystore.find_key(cfg) is None


def test_scan_reports_missing_key_without_crashing(cfg: Config, db, tmp_path: Path, no_keyring):
    f = make_target(tmp_path)
    s = run_scan(cfg, db, f.parent)
    assert not s.quarantined and s.quarantine_errors
    assert any("quarantine unavailable" in n for n in s.notices)
    assert f.read_bytes() == b"harmless"  # nothing moved without a key


def test_wrong_key_refused_up_front(cfg: Config, db, tmp_path: Path, monkeypatch):
    QuarantineVault(cfg, db).quarantine(make_target(tmp_path), 90, [])
    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", Fernet.generate_key().decode())
    with pytest.raises(QuarantineError, match="wrong quarantine key"):
        QuarantineVault(cfg, db)


def test_separate_data_dirs_get_separate_keys(tmp_path: Path, memory_keyring):
    a, b = Config(data_dir=tmp_path / "a"), Config(data_dir=tmp_path / "b")
    assert keystore.account_name(a) != keystore.account_name(b)
    assert keystore.get_key(a).key != keystore.get_key(b).key


# ---- Phase 1 key files ----------------------------------------------------------
def legacy_setup(cfg: Config, db, tmp_path: Path) -> tuple[bytes, int, Path]:
    key = Fernet.generate_key()
    keystore.legacy_key_path(cfg).write_bytes(key)
    f = make_target(tmp_path)
    vault = QuarantineVault(cfg, db)
    assert vault.key_source == "legacy-file" and "migrate" in vault.key_warning
    return key, vault.quarantine(f, 90, []).id, f


def test_legacy_key_file_still_works_with_warning(cfg: Config, db, tmp_path: Path):
    legacy_setup(cfg, db, tmp_path)
    s = run_scan(cfg, db, EICAR_DIR(tmp_path))
    assert any("WARNING" in n and "migrate" in n for n in s.notices)


def EICAR_DIR(tmp_path: Path) -> Path:
    d = tmp_path / "eicar"
    d.mkdir(exist_ok=True)
    (d / "e.com").write_bytes(EICAR)
    return d


def test_migrate_moves_key_into_keychain(cfg: Config, db, tmp_path: Path, memory_keyring):
    key, qid, f = legacy_setup(cfg, db, tmp_path)
    keystore.migrate_legacy(cfg)
    assert not keystore.legacy_key_path(cfg).exists()
    assert keystore.get_key(cfg).source == "keyring"
    QuarantineVault(cfg, db).restore(qid)  # same key: old items still decrypt
    assert f.read_bytes() == b"harmless"


def test_migrate_without_keychain_explains(cfg: Config, db, tmp_path: Path, no_keyring):
    keystore.legacy_key_path(cfg).write_bytes(Fernet.generate_key())
    with pytest.raises(keystore.KeyUnavailable, match="GLEYDE_QUARANTINE_KEY"):
        keystore.migrate_legacy(cfg)
    assert keystore.legacy_key_path(cfg).exists()  # never delete the only copy


def test_migrate_refuses_conflicting_keychain_entry(cfg: Config, memory_keyring):
    keystore.get_key(cfg)  # creates a keychain key
    keystore.legacy_key_path(cfg).parent.mkdir(parents=True, exist_ok=True)
    keystore.legacy_key_path(cfg).write_bytes(Fernet.generate_key())
    with pytest.raises(keystore.KeyUnavailable, match="different key"):
        keystore.migrate_legacy(cfg)
    assert keystore.legacy_key_path(cfg).exists()


# ---- CLI -------------------------------------------------------------------------
def test_cli_key_commands(cfg: Config, db, monkeypatch, capsys):
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    assert cli.main(["key", "status"]) == cli.EXIT_ERROR  # nothing yet
    assert "no quarantine key" in capsys.readouterr().out
    assert cli.main(["key", "generate"]) == 0
    out = capsys.readouterr().out
    key = [l for l in out.splitlines() if l and " " not in l.strip()][0].strip()
    Fernet(key.encode())
    assert cli.main(["key", "generate", "--store"]) == 0
    assert cli.main(["key", "status"]) == 0
    assert "keyring" in capsys.readouterr().out
    assert cli.main(["key", "generate", "--store"]) == cli.EXIT_ERROR  # never overwrite a key


def test_example_config_loads_with_every_phase_15_key():
    from sentinel.config import load_config

    c = load_config(Path(__file__).parent.parent / "sentinel.example.toml")
    assert c.dashboard.host == "127.0.0.1" and c.intel.max_retries == 3
    assert c.canary.fanotify == "permission" and "/proc" in c.scanner.skip_paths
