"""Threat-intel providers: VirusTotal, ANY.RUN and an offline mock.

Only SHA-256 hashes leave the machine through ``lookup_hash``. ``upload_file``
sends file bytes and is only reachable through ``analyze(..., upload=True)``.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Protocol

import httpx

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


class VirusTotalProvider:
    name = "virustotal"

    def __init__(self, api_key: str, base_url: str, timeout: float,
                 client: httpx.Client | None = None) -> None:
        self.base = base_url.rstrip("/")
        self.client = client or httpx.Client(timeout=timeout)
        self.headers = {"x-apikey": api_key, "accept": "application/json"}

    def lookup_hash(self, sha256: str) -> IntelResult:
        resp = self.client.get(f"{self.base}/files/{sha256}", headers=self.headers)
        link = f"https://www.virustotal.com/gui/file/{sha256}"
        if resp.status_code == 404:
            return IntelResult(sha256, self.name, "unknown", permalink=link,
                               message="hash not found on VirusTotal")
        if resp.status_code != 200:
            return IntelResult(sha256, self.name, "error",
                               message=f"VirusTotal HTTP {resp.status_code}: {resp.text[:200]}")
        body = resp.json()
        attrs = body.get("data", {}).get("attributes", {})
        verdict, mal, total = _verdict_from_stats(attrs.get("last_analysis_stats", {}))
        return IntelResult(sha256, self.name, verdict, mal, total, permalink=link,
                           message=attrs.get("meaningful_name", ""), raw=body)

    def upload_file(self, path: Path, sha256: str) -> IntelResult:
        if path.stat().st_size > VT_MAX_DIRECT_UPLOAD:
            return IntelResult(sha256, self.name, "error", message="file over 32 MB direct-upload limit")
        with open(path, "rb") as fh:
            resp = self.client.post(f"{self.base}/files", headers=self.headers,
                                    files={"file": (sha256 + ".bin", fh)})
        if resp.status_code not in (200, 202):
            return IntelResult(sha256, self.name, "error", uploaded=False,
                               message=f"VirusTotal upload HTTP {resp.status_code}: {resp.text[:200]}")
        body = resp.json()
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

    def __init__(self, api_key: str, base_url: str, timeout: float,
                 client: httpx.Client | None = None) -> None:
        self.base = base_url.rstrip("/")
        self.client = client or httpx.Client(timeout=timeout)
        self.headers = {"Authorization": f"API-Key {api_key}", "accept": "application/json"}

    def lookup_hash(self, sha256: str) -> IntelResult:
        resp = self.client.post(f"{self.base}/intelligence/api/search", headers=self.headers,
                                json={"query": f'sha256:"{sha256}"'})
        if resp.status_code == 404:
            return IntelResult(sha256, self.name, "unknown", message="hash not found on ANY.RUN")
        if resp.status_code != 200:
            return IntelResult(sha256, self.name, "error",
                               message=f"ANY.RUN HTTP {resp.status_code}: {resp.text[:200]}")
        body = resp.json()
        level = str(body.get("summary", {}).get("threatLevel", "")).lower()
        verdict = {"malicious": "malicious", "2": "malicious", "suspicious": "suspicious",
                   "1": "suspicious", "no threats detected": "clean", "0": "clean"}.get(level, "unknown")
        return IntelResult(sha256, self.name, verdict, raw=body)

    def upload_file(self, path: Path, sha256: str) -> IntelResult:
        with open(path, "rb") as fh:
            resp = self.client.post(f"{self.base}/analysis", headers=self.headers,
                                    data={"obj_type": "file"}, files={"file": (path.name, fh)})
        if resp.status_code not in (200, 201):
            return IntelResult(sha256, self.name, "error",
                               message=f"ANY.RUN upload HTTP {resp.status_code}: {resp.text[:200]}")
        body = resp.json()
        task = body.get("data", {}).get("taskid", "?")
        return IntelResult(sha256, self.name, "submitted", uploaded=True,
                           permalink=f"https://app.any.run/tasks/{task}", message=f"task {task}", raw=body)
