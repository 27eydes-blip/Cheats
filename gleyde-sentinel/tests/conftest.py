from __future__ import annotations

from pathlib import Path

import keyring
import pytest
from keyring.backend import KeyringBackend

from sentinel.config import Config
from sentinel.db import Database
from sentinel.testdata import generate


class MemoryKeyring(KeyringBackend):
    """In-memory stand-in for the OS keychain, so tests never touch a real one."""

    priority = 1  # type: ignore[assignment]

    def __init__(self) -> None:
        super().__init__()
        self.store: dict[tuple[str, str], str] = {}

    def get_password(self, service, username):
        return self.store.get((service, username))

    def set_password(self, service, username, password):
        self.store[(service, username)] = password

    def delete_password(self, service, username):
        self.store.pop((service, username), None)


@pytest.fixture(autouse=True)
def memory_keyring(monkeypatch):
    monkeypatch.delenv("GLEYDE_QUARANTINE_KEY", raising=False)
    # No test may ever send a real email or SMS: every alert transport is forced to dry-run
    # (tests of the real transports build them directly, against mocked SMTP/HTTP).
    monkeypatch.setenv("GLEYDE_ALERTS_DRY_RUN", "1")
    for name in ("GLEYDE_SMTP_USER", "GLEYDE_SMTP_PASSWORD", "GLEYDE_SENDGRID_API_KEY", "GLEYDE_TWILIO_ACCOUNT_SID",
                 "GLEYDE_TWILIO_AUTH_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    # The machine's real service key file (/etc/gleyde-sentinel/...) must never leak into a test.
    import tempfile

    from sentinel import keystore

    svc = Path(tempfile.mkdtemp(prefix="gs-svc-key-")) / "quarantine.key"
    monkeypatch.setattr(keystore, "service_key_path", lambda: svc)
    previous = keyring.get_keyring()
    kr = MemoryKeyring()
    keyring.set_keyring(kr)
    yield kr
    keyring.set_keyring(previous)


@pytest.fixture
def cfg(tmp_path: Path) -> Config:
    c = Config(data_dir=tmp_path / "state")
    # pytest's tmp dirs live under /tmp, which is itself an "odd location";
    # the odd-location check has its own tests.
    c.scanner.odd_locations = []
    c.ensure_dirs()
    return c


@pytest.fixture
def db(cfg: Config):
    d = Database(cfg.db_path)
    yield d
    d.close()


@pytest.fixture
def samples(tmp_path: Path, cfg: Config) -> dict[str, Path]:
    out = generate(tmp_path / "samples")
    cfg.scanner.blocklist_path = str(out["_blocklist"])
    return out


@pytest.fixture(autouse=True)
def stop_alert_workers():
    """Each test gets its own alert outbox worker; none outlives the test."""
    yield
    from sentinel.alerts import outbox

    outbox.stop_all()
