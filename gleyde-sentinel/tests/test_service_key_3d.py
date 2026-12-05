"""Phase 3D item 1: the background services use THE SAME quarantine key the installer was given."""

from __future__ import annotations

import os

import pytest
from cryptography.fernet import Fernet

from sentinel import keystore
from sentinel.config import ENV_QUARANTINE_KEY, Config


def test_service_file_is_used_after_env_and_before_keychain(cfg: Config, monkeypatch, memory_keyring):
    key = Fernet.generate_key()
    monkeypatch.setattr(keystore, "is_privileged", lambda: True)
    path = keystore.write_service_key(key)
    assert path == keystore.service_key_path() and path.read_bytes().strip() == key
    if os.name == "posix":
        assert path.stat().st_mode & 0o777 == 0o600 and path.parent.stat().st_mode & 0o777 == 0o700
    info = keystore.find_key(cfg)
    assert (info.source, info.key) == ("service-file", key)
    # a key in the environment still wins (the operator's explicit choice)
    other = Fernet.generate_key()
    monkeypatch.setenv(ENV_QUARANTINE_KEY, other.decode())
    assert keystore.find_key(cfg).source == "env"
    monkeypatch.delenv(ENV_QUARANTINE_KEY)
    # the services never create a second key in the keychain while the service file exists
    assert keystore.get_key(cfg).key == key and keystore._keyring_get(cfg) is None


def test_write_refuses_a_different_key_and_unprivileged_users(cfg: Config, monkeypatch):
    monkeypatch.setattr(keystore, "is_privileged", lambda: True)
    k1 = Fernet.generate_key()
    keystore.write_service_key(k1)
    assert keystore.write_service_key(k1) == keystore.service_key_path()  # same key: fine
    with pytest.raises(keystore.KeyUnavailable, match="different key"):
        keystore.write_service_key(Fernet.generate_key())
    monkeypatch.setattr(keystore, "is_privileged", lambda: False)
    with pytest.raises(keystore.KeyUnavailable, match="root"):
        keystore.write_service_key(k1)


@pytest.mark.skipif(os.name != "posix", reason="POSIX permission bits")
def test_service_file_readable_by_others_is_refused(cfg: Config):
    p = keystore.service_key_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(Fernet.generate_key())
    os.chmod(p, 0o644)
    with pytest.raises(keystore.KeyUnavailable, match="readable only by root"):
        keystore.find_key(cfg)


def test_setup_gives_the_services_the_installers_key(tmp_path, monkeypatch):
    from sentinel import setup as SU

    key = Fernet.generate_key()
    monkeypatch.setenv(ENV_QUARANTINE_KEY, key.decode())
    monkeypatch.setattr(keystore, "is_privileged", lambda: True)
    prot = tmp_path / "share"
    prot.mkdir()
    a = SU.Answers(config_path=str(tmp_path / "cfg" / "sentinel.toml"), client_name="Key Dental",
                   protect=[str(prot)], key_store="env", install_services=True)
    ran = []
    cfg, steps = SU.apply(a, password=None, out=lambda m: None, test_alerts=False,
                          runner=lambda cmd: ran.append(cmd) or 0)
    st = {s.name: s for s in steps}
    assert st["service key"].ok, st["service key"].detail
    assert keystore.service_key_path().read_bytes().strip() == key
    # the services' view: no environment, the same key
    monkeypatch.delenv(ENV_QUARANTINE_KEY)
    assert keystore.find_key(cfg).key == key


def test_cli_install_service(cfg: Config, monkeypatch, capsys):
    from sentinel import cli

    key = Fernet.generate_key()
    monkeypatch.setattr(keystore, "is_privileged", lambda: True)
    monkeypatch.setenv(ENV_QUARANTINE_KEY, key.decode())
    assert cli.cmd_key_install_service(cfg, None) == 0
    assert keystore.service_key_path().read_bytes().strip() == key
    assert key.decode() not in capsys.readouterr().out


def test_cli_install_service_without_a_key_explains_instead_of_crashing(cfg: Config, monkeypatch, capsys):
    """Found by the release-candidate static analysis: this path raised NameError."""
    from sentinel import cli

    monkeypatch.setattr(keystore, "is_privileged", lambda: True)
    monkeypatch.delenv(ENV_QUARANTINE_KEY, raising=False)
    monkeypatch.setattr(keystore, "find_key", lambda c: None)
    assert cli.cmd_key_install_service(cfg, None) == cli.EXIT_ERROR
    assert ENV_QUARANTINE_KEY in capsys.readouterr().err
