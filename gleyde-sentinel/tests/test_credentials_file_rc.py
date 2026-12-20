"""Release-candidate security review, finding 7: the background services get no environment variables, and
the documented ways to give them alert credentials (setx /M, launchctl setenv, a unit's Environment=) are
readable by other local accounts. The credentials now go in a root / Administrators-only file next to the
service key, written by `sentinel alerts install-credentials`."""

from __future__ import annotations

import os
import sys

import pytest

from sentinel import cli, keystore
from sentinel.alerts.redact import redact
from sentinel.alerts.transports import build_transports
from sentinel.config import ENV_ALERTS_DRY_RUN, Config

PW = "smtp-secret-for-tests-only"  # pragma: allowlist secret - test only


@pytest.fixture
def privileged(monkeypatch):
    monkeypatch.setattr(keystore, "is_privileged", lambda: True)


def test_install_credentials_from_the_environment(cfg: Config, monkeypatch, privileged, capsys):
    monkeypatch.setenv("GLEYDE_SMTP_USER", "alerts@example.com")
    monkeypatch.setenv("GLEYDE_SMTP_PASSWORD", PW)
    monkeypatch.setenv("NOT_A_CREDENTIAL", "ignored")
    assert cli.cmd_alerts_install_credentials(cfg, None) == 0
    path = keystore.credentials_path()
    text = path.read_text()
    assert f"GLEYDE_SMTP_PASSWORD={PW}" in text and "NOT_A_CREDENTIAL" not in text
    if os.name == "posix":
        assert path.stat().st_mode & 0o077 == 0 and path.parent.stat().st_mode & 0o077 == 0
    # the install is in the audit log, with the names but never the values (this event was once dropped
    # silently because it was not registered)
    from sentinel.db import Database

    db = Database(cfg.db_path)
    try:
        [row] = db.query("SELECT detail FROM audit_log WHERE event='credentials_installed'")
        assert "GLEYDE_SMTP_PASSWORD" in row["detail"] and PW not in row["detail"]
    finally:
        db.close()


def test_services_load_the_file_without_overriding_the_environment(cfg: Config, monkeypatch, privileged):
    keystore.write_service_credentials({"GLEYDE_SMTP_USER": "a@example.com", "GLEYDE_SMTP_PASSWORD": PW})
    monkeypatch.delenv("GLEYDE_SMTP_PASSWORD", raising=False)
    monkeypatch.setenv("GLEYDE_SMTP_USER", "from-env@example.com")
    assert keystore.load_service_credentials() == ["GLEYDE_SMTP_PASSWORD"]
    assert os.environ["GLEYDE_SMTP_PASSWORD"] == PW
    assert os.environ["GLEYDE_SMTP_USER"] == "from-env@example.com"
    assert PW not in redact(f"login failed with password {PW} for user")  # masked like an env value


def test_transports_find_file_credentials(cfg: Config, monkeypatch, privileged):
    for k in keystore.CREDENTIAL_VARS:
        monkeypatch.delenv(k, raising=False)
    monkeypatch.delenv(ENV_ALERTS_DRY_RUN, raising=False)
    cfg.alerts.email_transport = "smtp"
    cfg.alerts.smtp_host = "smtp.example.com"
    cfg.alerts.email_from = "s@example.com"
    cfg.alerts.email_to = ["it@example.com"]
    assert type(build_transports(cfg)["email"]).__name__ != "SmtpTransport" or not keystore.service_credentials()
    keystore.write_service_credentials({"GLEYDE_SMTP_USER": "a@example.com", "GLEYDE_SMTP_PASSWORD": PW})
    t = build_transports(cfg)["email"]
    assert type(t).__name__ == "SmtpTransport" and t.password == PW


def test_only_known_names_and_one_line_values(privileged):
    with pytest.raises(keystore.KeyUnavailable):
        keystore.write_service_credentials({"PATH": "/tmp"})
    with pytest.raises(keystore.KeyUnavailable):
        keystore.write_service_credentials({"GLEYDE_SMTP_PASSWORD": "a\nGLEYDE_SMTP_USER=evil"})  # pragma: allowlist secret - test only


def test_needs_root(monkeypatch):
    monkeypatch.setattr(keystore, "is_privileged", lambda: False)
    with pytest.raises(keystore.KeyUnavailable, match="root"):
        keystore.write_service_credentials({"GLEYDE_SMTP_PASSWORD": PW})


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX modes")
def test_a_file_others_could_write_is_refused(privileged):
    keystore.write_service_credentials({"GLEYDE_SMTP_PASSWORD": PW})
    os.chmod(keystore.credentials_path(), 0o644)
    with pytest.raises(keystore.KeyUnavailable, match="readable only by root"):
        keystore.service_credentials()
    assert keystore.load_service_credentials() == []  # and the services ignore it
