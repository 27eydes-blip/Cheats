"""Threat-intel providers: VirusTotal, ANY.RUN and an offline mock.

Only SHA-256 hashes leave the machine through ``lookup_hash``. ``upload_file``
sends file bytes and is only reachable through ``analyze(..., upload=True)``.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Protocol

import httpx

from sentinel.intel.http import ProviderError, RetryPolicy, json_body, request
from sentinel.scanner.checks import load_blocklist

VT_MAX_DIRECT_UPLOAD = 32 * 1024 * 1024


@dataclass
class IntelResult:
    sha256: str
    provider: str
    verdict: str  # malicious | suspicious | clean | unknown | submitted | error
    malicious: int | None = None
    total: int | None = None
    uploaded: bool = False
    mock: bool = False
    permalink: str | None = None
    message: str = ""
    raw: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class IntelProvider(Protocol):
    name: str

    def lookup_hash(self, sha256: str) -> IntelResult: ...

    def upload_file(self, path: Path, sha256: str) -> IntelResult: ...


class MockProvider:
    """Offline stand-in used when no API key is configured. Never touches the network."""

    name = "mock"

    def __init__(self, blocklist: set[str] | None = None) -> None:
        self.blocklist = blocklist if blocklist is not None else load_blocklist()

    def lookup_hash(self, sha256: str) -> IntelResult:
        if sha256 in self.blocklist:
            return IntelResult(sha256, self.name, "malicious", 60, 70, mock=True,
                               message="MOCK: hash is on the local blocklist")
        return IntelResult(sha256, self.name, "unknown", 0, 0, mock=True,
                           message="MOCK: no API key configured; hash not known to the mock")

    def upload_file(self, path: Path, sha256: str) -> IntelResult:
        res = self.lookup_hash(sha256)
        res.message = "MOCK: upload simulated, no bytes were sent anywhere"
        return res


def _verdict_from_stats(stats: dict[str, int]) -> tuple[str, int, int]:
    mal = int(stats.get("malicious", 0))
    sus = int(stats.get("suspicious", 0))
    total = sum(int(v) for v in stats.values() if isinstance(v, int))
    if mal >= 3:
        return "malicious", mal, total
    if mal > 0 or sus > 0:
        return "suspicious", mal, total
    return "clean", mal, total


def _error(sha256: str, provider: str, exc: ProviderError, uploaded: bool = False) -> IntelResult:
    return IntelResult(sha256, provider, "error", uploaded=uploaded, message=str(exc),
                       raw={"error": exc.kind, "status": exc.status})


class VirusTotalProvider:
    name = "virustotal"
    label = "VirusTotal"

    def __init__(self, api_key: str, base_url: str, timeout: float,
                 client: httpx.Client | None = None, policy: RetryPolicy | None = None) -> None:
        self.base = base_url.rstrip("/")
        self.client = client or httpx.Client(timeout=timeout)
        self.policy = policy or RetryPolicy()
        self.headers = {"x-apikey": api_key, "accept": "application/json"}

    def lookup_hash(self, sha256: str) -> IntelResult:
        link = f"https://www.virustotal.com/gui/file/{sha256}"
        try:
            resp = request(self.client, "GET", f"{self.base}/files/{sha256}", label=self.label,
                           policy=self.policy, build=lambda: {"headers": self.headers})
            if resp.status_code == 404:
                return IntelResult(sha256, self.name, "unknown", permalink=link,
                                   message="hash not found on VirusTotal")
            body = json_body(resp, self.label)
        except ProviderError as exc:
            return _error(sha256, self.name, exc)
        attrs = body.get("data", {}).get("attributes", {})
        verdict, mal, total = _verdict_from_stats(attrs.get("last_analysis_stats", {}))
        return IntelResult(sha256, self.name, verdict, mal, total, permalink=link,
                           message=attrs.get("meaningful_name", ""), raw=body)

    def upload_file(self, path: Path, sha256: str) -> IntelResult:
        if path.stat().st_size > VT_MAX_DIRECT_UPLOAD:
            return IntelResult(sha256, self.name, "error", message="file over 32 MB direct-upload limit")
        try:
            resp = request(self.client, "POST", f"{self.base}/files", label=self.label, policy=self.policy,
                           ok=(200, 202), idempotent=False,
                           build=lambda: {"headers": self.headers,
                                          "files": {"file": (sha256 + ".bin", open(path, "rb"))}})
            if resp.status_code == 404:
                raise ProviderError("VirusTotal upload endpoint not found (HTTP 404); check virustotal_url",
                                    "http", 404)
            body = json_body(resp, self.label)
        except ProviderError as exc:
            return _error(sha256, self.name, exc)
        except OSError as exc:
            return IntelResult(sha256, self.name, "error", message=f"cannot read {path}: {exc.strerror}")
        return IntelResult(sha256, self.name, "submitted", uploaded=True,
                           permalink=f"https://www.virustotal.com/gui/file/{sha256}",
                           message=f"analysis id {body.get('data', {}).get('id', '?')}", raw=body)


class AnyRunProvider:
    """ANY.RUN API client.

    Hash lookups use the Threat Intelligence lookup endpoint and uploads use the
    sandbox analysis endpoint. Endpoint availability depends on the ANY.RUN plan;
    the base URL is configurable via ``[intel] anyrun_url``.
    """

    name = "anyrun"
    label = "ANY.RUN"

    def __init__(self, api_key: str, base_url: str, timeout: float,
                 client: httpx.Client | None = None, policy: RetryPolicy | None = None) -> None:
        self.base = base_url.rstrip("/")
        self.client = client or httpx.Client(timeout=timeout)
        self.policy = policy or RetryPolicy()
        self.headers = {"Authorization": f"API-Key {api_key}", "accept": "application/json"}

    def lookup_hash(self, sha256: str) -> IntelResult:
        try:
            # A search is read-only, so retrying the POST is safe.
            resp = request(self.client, "POST", f"{self.base}/intelligence/api/search", label=self.label,
                           policy=self.policy,
                           build=lambda: {"headers": self.headers, "json": {"query": f'sha256:"{sha256}"'}})
            if resp.status_code == 404:
                return IntelResult(sha256, self.name, "unknown", message="hash not found on ANY.RUN")
            body = json_body(resp, self.label)
        except ProviderError as exc:
            return _error(sha256, self.name, exc)
        level = str(body.get("summary", {}).get("threatLevel", "")).lower()
        verdict = {"malicious": "malicious", "2": "malicious", "suspicious": "suspicious",
                   "1": "suspicious", "no threats detected": "clean", "0": "clean"}.get(level, "unknown")
        return IntelResult(sha256, self.name, verdict, raw=body)

    def upload_file(self, path: Path, sha256: str) -> IntelResult:
        try:
            resp = request(self.client, "POST", f"{self.base}/analysis", label=self.label, policy=self.policy,
                           ok=(200, 201), idempotent=False,
                           build=lambda: {"headers": self.headers, "data": {"obj_type": "file"},
                                          "files": {"file": (path.name, open(path, "rb"))}})
            if resp.status_code == 404:
                raise ProviderError("ANY.RUN analysis endpoint not found (HTTP 404); check anyrun_url",
                                    "http", 404)
            body = json_body(resp, self.label)
        except ProviderError as exc:
            return _error(sha256, self.name, exc)
        except OSError as exc:
            return IntelResult(sha256, self.name, "error", message=f"cannot read {path}: {exc.strerror}")
        task = body.get("data", {}).get("taskid", "?")
        return IntelResult(sha256, self.name, "submitted", uploaded=True,
                           permalink=f"https://app.any.run/tasks/{task}", message=f"task {task}", raw=body)
