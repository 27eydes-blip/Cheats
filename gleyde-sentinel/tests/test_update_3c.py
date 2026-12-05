"""Signed update manifests (Phase 3C item 4). The network is mocked; keys are generated per test and never
saved. Covers: a good update, a tampered manifest, a wrong signature, a downgrade, a replayed expired manifest,
a corrupted download, a hostile archive, apply/rollback, and the empty bundled key file."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import tarfile
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from sentinel import audit, update as U
from sentinel.config import Config
from sentinel.db import Database

URL = "https://updates.example.invalid/sentinel/manifest.json"
ART = "https://updates.example.invalid/sentinel/sentinel-0.2.0.tar.gz"
TAG = "linux-x86_64"
NOW = datetime(2026, 12, 5, tzinfo=timezone.utc)


def tarball(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        for name, data in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            info.mode = 0o755
            t.addfile(info, io.BytesIO(data))
    return buf.getvalue()


class Server:
    """A fake update server: serves exactly what the test put in ``files``."""

    def __init__(self, key: Ed25519PrivateKey, version: str = "0.2.0", artifact: bytes | None = None,
                 expires: datetime | None = None):
        self.key = key
        self.artifact = artifact if artifact is not None else tarball({"gleyde-sentinel/sentinel": b"#!bin\n"})
        self.files: dict[str, bytes] = {}
        self.requests: list[str] = []
        self.publish(version, expires)

    def publish(self, version: str, expires: datetime | None = None, sha: str | None = None,
                size: int | None = None) -> None:
        manifest = {"schema": 1, "product": "gleyde-sentinel", "version": version,
                    "released": NOW.isoformat(), "expires": (expires or NOW + timedelta(days=60)).isoformat(),
                    "artifacts": {TAG: {"url": ART, "sha256": sha or hashlib.sha256(self.artifact).hexdigest(),
                                        "size": size or len(self.artifact)}}}
        body = json.dumps(manifest).encode()
        self.files = {URL: body, URL + ".sig": base64.b64encode(self.key.sign(body)), ART: self.artifact}

    def __call__(self, url: str, limit: int) -> bytes:
        self.requests.append(url)
        data = self.files[url]
        if len(data) > limit:
            raise U.UpdateError("over limit")
        return data


@pytest.fixture
def key():
    return Ed25519PrivateKey.generate()


@pytest.fixture
def setup(tmp_path, key):
    cfg = Config(data_dir=tmp_path / "state")
    cfg.ensure_dirs()
    cfg.update.manifest_url = URL
    root = tmp_path / "install"
    (root / "releases" / "0.1.0").mkdir(parents=True)
    cfg.update.install_dir = str(root)
    return cfg, root, [key.public_key()], Database(cfg.db_path)


def kw(keys):
    return {"keys": keys, "now": NOW, "current": "0.1.0", "tag": TAG}


def test_bundled_key_file_is_empty_so_updates_are_off(setup, key):
    cfg, _, _, _ = setup
    assert U.trusted_keys() == []  # no release key exists yet; never invent one
    with pytest.raises(U.UpdateError, match="not configured"):
        U.check(cfg, fetch=Server(key), now=NOW, current="0.1.0", tag=TAG)


def test_check_reports_only(setup, key):
    cfg, root, keys, _ = setup
    srv = Server(key)
    r = U.check(cfg, fetch=srv, **kw(keys))
    assert r.available and r.latest == "0.2.0"
    assert ART not in srv.requests  # check never downloads the release
    assert not (root / "releases" / "0.2.0").exists()


def test_tampered_manifest_rejected(setup, key):
    cfg, _, keys, _ = setup
    srv = Server(key)
    srv.files[URL] = srv.files[URL].replace(b"0.2.0", b"9.9.9")
    with pytest.raises(U.UpdateError, match="signature does not verify"):
        U.check(cfg, fetch=srv, **kw(keys))


def test_wrong_signing_key_rejected(setup):
    cfg, _, keys, _ = setup
    with pytest.raises(U.UpdateError, match="signature does not verify"):
        U.check(cfg, fetch=Server(Ed25519PrivateKey.generate()), **kw(keys))


@pytest.mark.parametrize("sig", [b"", b"not base64!!", base64.b64encode(b"x" * 63), base64.b64encode(b"\0" * 64)])
def test_malformed_signature_rejected(setup, key, sig):
    cfg, _, keys, _ = setup
    srv = Server(key)
    srv.files[URL + ".sig"] = sig
    with pytest.raises(U.UpdateError):
        U.check(cfg, fetch=srv, **kw(keys))


def test_downgrade_refused(setup, key):
    cfg, root, keys, db = setup
    srv = Server(key, version="0.0.9")
    r = U.check(cfg, fetch=srv, **kw(keys))
    assert not r.available and "downgrade" in r.message
    with pytest.raises(U.UpdateError, match="not newer"):
        U.apply(cfg, fetch=srv, db=db, **kw(keys))
    srv.publish("0.1.0")
    with pytest.raises(U.UpdateError, match="not newer"):
        U.apply(cfg, fetch=srv, db=db, **kw(keys))
    assert not (root / U.STATE).exists()


def test_downgrade_refused_after_an_update(setup, key):
    """Once 0.2.0 is installed, a validly signed 0.1.5 is a downgrade even though the code says 0.1.0."""
    cfg, root, keys, db = setup
    srv = Server(key)
    U.apply(cfg, fetch=srv, db=db, **kw(keys))
    srv.publish("0.1.5")
    with pytest.raises(U.UpdateError, match="not newer than the installed 0.2.0"):
        U.apply(cfg, fetch=srv, db=db, **kw(keys))


def test_expired_manifest_rejected(setup, key):
    cfg, _, keys, _ = setup
    srv = Server(key, expires=NOW - timedelta(seconds=1))
    with pytest.raises(U.UpdateError, match="expired"):
        U.check(cfg, fetch=srv, **kw(keys))


def test_corrupted_download_rejected(setup, key):
    cfg, root, keys, db = setup
    srv = Server(key)
    good = srv.files[ART]
    srv.files[ART] = good[:-1] + bytes([good[-1] ^ 1])
    with pytest.raises(U.UpdateError, match="checksum"):
        U.apply(cfg, fetch=srv, db=db, **kw(keys))
    srv.files[ART] = good[:-10]
    with pytest.raises(U.UpdateError, match="bytes"):
        U.apply(cfg, fetch=srv, db=db, **kw(keys))
    assert not (root / "releases" / "0.2.0").exists() and not (root / U.STATE).exists()


def test_signed_but_hostile_archive_rejected(setup, key):
    """Defence in depth: even a correctly signed archive may not write outside its release folder."""
    cfg, root, keys, db = setup
    for files in ({"../escape": b"x"}, {"/abs": b"x"}, {"a/../../b": b"x"}):
        srv = Server(key, artifact=tarball(files))
        with pytest.raises(U.UpdateError, match="escapes"):
            U.apply(cfg, fetch=srv, db=db, **kw(keys))
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        link = tarfile.TarInfo("evil")
        link.type, link.linkname = tarfile.SYMTYPE, "/etc/passwd"
        t.addfile(link)
    with pytest.raises(U.UpdateError, match="link"):
        U.apply(cfg, fetch=Server(key, artifact=buf.getvalue()), db=db, **kw(keys))
    assert not (root.parent / "escape").exists() and not (root / "releases" / "0.2.0").exists()


def test_apply_and_rollback(setup, key):
    cfg, root, keys, db = setup
    srv = Server(key)
    res = U.apply(cfg, fetch=srv, db=db, **kw(keys))
    assert res.version == "0.2.0" and res.previous == "0.1.0"
    # the archive's single gleyde-sentinel/ folder becomes the release folder (Phase 3D)
    assert (root / "releases" / "0.2.0" / "sentinel").read_bytes() == b"#!bin\n"
    assert (root / "releases" / "0.1.0").is_dir()  # previous version kept
    assert (root / "current").read_text().strip().endswith("0.2.0")
    assert U.rollback(cfg, db=db) == "0.1.0"
    assert (root / "current").read_text().strip().endswith("0.1.0")
    events = [e["event"] for e in audit.recent(db)]
    assert "update_apply" in events and "update_rollback" in events
    assert audit.verify(db).ok


def test_zip_release(setup, key):
    cfg, root, keys, db = setup
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("gleyde-sentinel/readme.txt", "hi")
    U.apply(cfg, fetch=Server(key, artifact=buf.getvalue()), db=db, **kw(keys))
    assert (root / "releases" / "0.2.0" / "readme.txt").read_text() == "hi"


def test_http_and_bad_config_refused(setup, key):
    cfg, _, keys, _ = setup
    cfg.update.manifest_url = "http://updates.example.invalid/m.json"
    with pytest.raises(U.UpdateError, match="https"):
        U.check(cfg, fetch=Server(key), **kw(keys))
    cfg.update.manifest_url = ""
    with pytest.raises(U.UpdateError, match="manifest_url"):
        U.check(cfg, fetch=Server(key), **kw(keys))
    cfg.update.manifest_url = URL
    cfg.update.install_dir = ""
    with pytest.raises(U.UpdateError, match="install_dir"):
        U.apply(cfg, fetch=Server(key), **kw(keys))
    with pytest.raises(U.UpdateError):
        U.http_fetch("http://example.invalid/x", 10)


def test_rollback_without_previous(setup):
    cfg, _, _, _ = setup
    with pytest.raises(U.UpdateError, match="no previous"):
        U.rollback(cfg)


def test_trusted_keys_file_parsing(tmp_path, key):
    from cryptography.hazmat.primitives import serialization

    raw = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    f = tmp_path / "keys.txt"
    f.write_text("# comment\n\nnot-base64\n" + base64.b64encode(b"short").decode() + "\n"
                 + base64.b64encode(raw).decode() + "  # release key\n")
    assert len(U.trusted_keys(f)) == 1
    assert U.trusted_keys(tmp_path / "missing.txt") == []


def test_cli_check_reports_not_configured(tmp_path, capsys):
    from sentinel.cli import main

    conf = tmp_path / "s.toml"
    conf.write_text(f'data_dir = "{(tmp_path / "d").as_posix()}"\n[update]\nmanifest_url = "{URL}"\n')
    assert main(["--config", str(conf), "update", "check"]) == 1
    assert "not configured" in capsys.readouterr().err
