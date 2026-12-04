"""Rate limits, timeouts and outages, against mocked VirusTotal/ANY.RUN endpoints.

No request leaves the machine: every client uses httpx.MockTransport, and sleeps
are recorded instead of slept.
"""
from __future__ import annotations

import json
from email.utils import format_datetime
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest

from sentinel import cli
from sentinel.config import Config
from sentinel.intel import AnyRunProvider, VirusTotalProvider, analyze
from sentinel.intel.http import ProviderError, RetryPolicy, request, retry_after
from sentinel.intel.service import retry_policy
from sentinel.scanner.checks import EICAR_SHA256

VT_OK = {"data": {"attributes": {"last_analysis_stats": {"malicious": 40, "undetected": 20}}}}
AR_OK = {"summary": {"threatLevel": "malicious"}}


class Script:
    """Answers requests from a list of responses/exceptions, then repeats the last one."""

    def __init__(self, *steps):
        self.steps = list(steps)
        self.requests: list[httpx.Request] = []

    def __call__(self, req: httpx.Request) -> httpx.Response:
        self.requests.append(req)
        step = self.steps.pop(0) if len(self.steps) > 1 else self.steps[0]
        if isinstance(step, Exception):
            raise step
        return step


def policy(**kw) -> tuple[RetryPolicy, list[float]]:
    slept: list[float] = []
    kw.setdefault("max_retries", 3)
    return RetryPolicy(sleep=slept.append, rand=lambda: 1.0, **kw), slept


def vt(script: Script, **kw):
    pol, slept = policy(**kw)
    p = VirusTotalProvider("dummy", "https://vt.test/api/v3", 5,
                           client=httpx.Client(transport=httpx.MockTransport(script)), policy=pol)
    return p, slept


def anyrun(script: Script, **kw):
    pol, slept = policy(**kw)
    p = AnyRunProvider("dummy", "https://ar.test/v1", 5,
                       client=httpx.Client(transport=httpx.MockTransport(script)), policy=pol)
    return p, slept


def r429(retry_after: str | None = None, body: dict | None = None) -> httpx.Response:
    headers = {"Retry-After": retry_after} if retry_after is not None else {}
    return httpx.Response(429, headers=headers, json=body or {"error": {"code": "TooManyRequestsError"}})


def timeout() -> httpx.ReadTimeout:
    return httpx.ReadTimeout("timed out")


# ---- 429 -----------------------------------------------------------------------
def test_vt_429_then_success_honours_retry_after():
    s = Script(r429("2"), r429("3"), httpx.Response(200, json=VT_OK))
    p, slept = vt(s)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "malicious" and res.malicious == 40
    assert slept == [2.0, 3.0] and len(s.requests) == 3


def test_vt_429_without_retry_after_uses_exponential_backoff():
    s = Script(r429(), r429(), r429(), httpx.Response(200, json=VT_OK))
    p, slept = vt(s, backoff_base=1.0, backoff_max=60.0)
    assert p.lookup_hash(EICAR_SHA256).verdict == "malicious"
    assert slept == [1.0, 2.0, 4.0]


def test_backoff_is_capped_and_jittered():
    pol = RetryPolicy(backoff_base=1.0, backoff_max=5.0, rand=lambda: 0.0)
    assert [pol.backoff(n) for n in range(5)] == [0.5, 1.0, 2.0, 4.0, 5.0]
    pol.rand = lambda: 1.0
    assert pol.backoff(10) == 5.0


def test_vt_429_forever_gives_clean_error():
    s = Script(r429("1"))
    p, slept = vt(s, max_retries=2)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "error"
    assert res.message == "VirusTotal rate limit hit and retries used up; it asked to wait 1s"
    assert res.raw["error"] == "rate_limited"
    assert len(s.requests) == 3 and slept == [1.0, 1.0]


def test_retry_after_longer_than_cap_is_reported_not_slept():
    s = Script(r429("3600"), httpx.Response(200, json=VT_OK))
    p, slept = vt(s, backoff_max=60)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "error" and "asked to wait 3600s" in res.message
    assert slept == [] and len(s.requests) == 1


def test_retry_after_http_date():
    when = datetime.now(timezone.utc) + timedelta(seconds=30)
    resp = httpx.Response(429, headers={"Retry-After": format_datetime(when, usegmt=True)})
    assert 25 <= retry_after(resp) <= 31
    assert retry_after(httpx.Response(429, headers={"Retry-After": "soon"})) is None


def test_vt_quota_exhausted_is_not_retried():
    s = Script(r429("60", {"error": {"code": "QuotaExceededError"}}))
    p, slept = vt(s)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "error" and "quota exhausted" in res.message
    assert len(s.requests) == 1 and slept == []


def test_anyrun_429_then_success():
    s = Script(r429("1"), httpx.Response(200, json=AR_OK))
    p, slept = anyrun(s)
    assert p.lookup_hash(EICAR_SHA256).verdict == "malicious"
    assert slept == [1.0]


def test_anyrun_429_forever():
    s = Script(r429())
    p, _ = anyrun(s, max_retries=1)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "error" and res.message.startswith("ANY.RUN rate limit hit")


# ---- timeouts and outages ---------------------------------------------------------
def test_vt_timeout_then_success():
    s = Script(timeout(), httpx.Response(200, json=VT_OK))
    p, slept = vt(s)
    assert p.lookup_hash(EICAR_SHA256).verdict == "malicious"
    assert len(slept) == 1


def test_vt_timeout_forever():
    s = Script(timeout())
    p, slept = vt(s, max_retries=2)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "error" and res.message == "VirusTotal did not answer in time"
    assert len(s.requests) == 3 and len(slept) == 2


def test_anyrun_timeout_forever():
    s = Script(httpx.ConnectTimeout("slow"))
    p, _ = anyrun(s, max_retries=1)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "error" and res.message == "ANY.RUN did not answer in time"


def test_unreachable_host():
    s = Script(httpx.ConnectError("Name or service not known"))
    p, _ = vt(s, max_retries=1)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "error" and res.message.startswith("cannot reach VirusTotal (ConnectError)")


def test_503_retried_then_succeeds():
    s = Script(httpx.Response(503, text="maintenance"), httpx.Response(200, json=VT_OK))
    p, slept = vt(s)
    assert p.lookup_hash(EICAR_SHA256).verdict == "malicious" and len(slept) == 1


@pytest.mark.parametrize("code", [401, 403])
def test_bad_key_is_not_retried(code):
    s = Script(httpx.Response(code, json={"error": {"code": "WrongCredentialsError"}}))
    p, slept = vt(s)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "error" and "rejected the API key" in res.message
    assert len(s.requests) == 1 and slept == []


def test_non_json_response():
    s = Script(httpx.Response(200, text="<html>proxy login</html>"))
    p, _ = vt(s)
    res = p.lookup_hash(EICAR_SHA256)
    assert res.verdict == "error" and "not JSON" in res.message


def test_no_retries_configured():
    s = Script(r429())
    p, slept = vt(s, max_retries=0)
    assert p.lookup_hash(EICAR_SHA256).verdict == "error"
    assert len(s.requests) == 1 and slept == []


# ---- uploads: never sent twice by accident ---------------------------------------
@pytest.fixture
def sample(tmp_path: Path) -> Path:
    f = tmp_path / "sample.bin"
    f.write_bytes(b"harmless test bytes")
    return f


def test_upload_retried_after_429_with_full_body(sample: Path):
    s = Script(r429("1"), httpx.Response(200, json={"data": {"id": "x"}}))
    p, _ = vt(s)
    res = p.upload_file(sample, "a" * 64)
    assert res.verdict == "submitted" and res.uploaded
    assert len(s.requests) == 2
    assert all(b"harmless test bytes" in r.read() for r in s.requests)  # file reopened, not half-read


def test_upload_not_retried_after_read_timeout(sample: Path):
    s = Script(timeout(), httpx.Response(200, json={"data": {"id": "x"}}))
    p, slept = vt(s)
    res = p.upload_file(sample, "a" * 64)
    assert res.verdict == "error" and not res.uploaded
    assert len(s.requests) == 1 and slept == []


def test_upload_not_retried_after_503(sample: Path):
    s = Script(httpx.Response(503), httpx.Response(201, json={"data": {"taskid": "t"}}))
    p, _ = anyrun(s)
    res = p.upload_file(sample, "a" * 64)
    assert res.verdict == "error" and len(s.requests) == 1


def test_upload_retried_after_connect_error(sample: Path):
    s = Script(httpx.ConnectError("refused"), httpx.Response(201, json={"data": {"taskid": "t"}}))
    p, _ = anyrun(s)
    assert p.upload_file(sample, "a" * 64).verdict == "submitted"


# ---- end to end ------------------------------------------------------------------
def test_analyze_saves_error_report_and_cli_exits_nonzero(cfg: Config, db, monkeypatch, capsys):
    s = Script(r429())
    p, _ = vt(s, max_retries=1)
    result, report = analyze(cfg, db, EICAR_SHA256, provider=p)
    assert result.verdict == "error"
    assert json.loads(report.read_text())["verdict"] == "error"

    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    monkeypatch.setattr("sentinel.intel.service.get_provider", lambda *a, **k: p)
    monkeypatch.setattr("sentinel.intel.get_provider", lambda *a, **k: p)
    assert cli.main(["intel", "lookup", EICAR_SHA256]) == cli.EXIT_ERROR
    err = capsys.readouterr().err
    assert "error: VirusTotal rate limit hit" in err and "Traceback" not in err


def test_provider_bug_does_not_escape_analyze(cfg: Config, db):
    class Broken:
        name = "broken"

        def lookup_hash(self, sha):
            raise KeyError("boom")

    result, _ = analyze(cfg, db, EICAR_SHA256, provider=Broken())  # type: ignore[arg-type]
    assert result.verdict == "error" and "KeyError" in result.message


def test_retry_settings_come_from_config(cfg: Config):
    cfg.intel.max_retries, cfg.intel.backoff_base, cfg.intel.backoff_max = 5, 0.5, 10
    pol = retry_policy(cfg)
    assert (pol.max_retries, pol.backoff_base, pol.backoff_max) == (5, 0.5, 10)
    cfg.intel.max_retries = -1
    assert retry_policy(cfg).max_retries == 0


def test_request_returns_404_for_caller():
    client = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(404)))
    pol, _ = policy()
    assert request(client, "GET", "https://x.test/", label="X", policy=pol).status_code == 404
    with pytest.raises(ProviderError):
        client = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(400, text="bad")))
        request(client, "GET", "https://x.test/", label="X", policy=pol)
