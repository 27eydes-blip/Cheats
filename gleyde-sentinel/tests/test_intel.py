from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest

from sentinel.config import Config
from sentinel.intel import (
    IntelError, MockProvider, VirusTotalProvider, analyze, get_provider,
)
from sentinel.scanner.checks import EICAR, EICAR_SHA256


@pytest.fixture(autouse=True)
def no_keys(monkeypatch):
    monkeypatch.delenv("GLEYDE_VT_API_KEY", raising=False)
    monkeypatch.delenv("GLEYDE_ANYRUN_API_KEY", raising=False)


def test_auto_falls_back_to_mock_without_keys(cfg: Config):
    assert isinstance(get_provider(cfg), MockProvider)


def test_explicit_provider_without_key_errors(cfg: Config):
    with pytest.raises(IntelError):
        get_provider(cfg, "virustotal")


def test_mock_lookup_saves_report(cfg: Config, db):
    result, report = analyze(cfg, db, EICAR_SHA256)
    assert result.mock and result.verdict == "malicious" and not result.uploaded
    data = json.loads(report.read_text())
    assert data["sha256"] == EICAR_SHA256 and data["provider"] == "mock"
    assert report.parent.name == EICAR_SHA256
    assert db.query_one("SELECT * FROM intel_reports")["verdict"] == "malicious"


class RecordingTransport(httpx.MockTransport):
    def __init__(self, handler):
        self.requests: list[httpx.Request] = []

        def wrapped(request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            return handler(request)

        super().__init__(wrapped)


def vt_handler(request: httpx.Request) -> httpx.Response:
    if request.method == "GET":
        return httpx.Response(200, json={"data": {"attributes": {
            "last_analysis_stats": {"malicious": 50, "suspicious": 1, "harmless": 0, "undetected": 10}}}})
    return httpx.Response(200, json={"data": {"id": "abc"}})


def make_vt():
    t = RecordingTransport(vt_handler)
    return VirusTotalProvider("dummy", "https://vt.test/api/v3", 5, client=httpx.Client(transport=t)), t


def test_path_lookup_sends_only_the_hash(cfg: Config, db, tmp_path: Path):
    f = tmp_path / "eicar.com"
    f.write_bytes(EICAR)
    vt, t = make_vt()
    result, _ = analyze(cfg, db, str(f), provider=vt)
    assert result.verdict == "malicious" and result.malicious == 50 and result.total == 61
    assert len(t.requests) == 1
    req = t.requests[0]
    assert req.method == "GET" and req.url.path.endswith(EICAR_SHA256)
    assert EICAR not in req.content


def test_upload_requires_explicit_flag_and_a_path(cfg: Config, db, tmp_path: Path):
    f = tmp_path / "sample.bin"
    f.write_bytes(b"harmless")
    vt, t = make_vt()
    analyze(cfg, db, str(f), provider=vt)  # default: hash only
    assert all(r.method == "GET" for r in t.requests)
    with pytest.raises(IntelError):
        analyze(cfg, db, EICAR_SHA256, upload=True, provider=vt)
    result, _ = analyze(cfg, db, str(f), upload=True, provider=vt)
    assert result.uploaded and t.requests[-1].method == "POST"


def test_vt_404_is_unknown(cfg: Config, db):
    t = RecordingTransport(lambda r: httpx.Response(404, json={}))
    vt = VirusTotalProvider("k", "https://vt.test/api/v3", 5, client=httpx.Client(transport=t))
    result, _ = analyze(cfg, db, "0" * 64, provider=vt)
    assert result.verdict == "unknown"


def test_bad_target(cfg: Config, db):
    with pytest.raises(IntelError):
        analyze(cfg, db, "/no/such/file")
