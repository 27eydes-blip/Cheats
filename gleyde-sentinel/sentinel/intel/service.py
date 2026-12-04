"""Choose a provider, enforce the hash-only default, and save a report per sample."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path

from sentinel.config import Config
from sentinel.db import Database, utcnow
from sentinel.intel.http import RetryPolicy
from sentinel.intel.providers import (
    AnyRunProvider, IntelProvider, IntelResult, MockProvider, VirusTotalProvider,
)
from sentinel.scanner import sha256_file
from sentinel.scanner.checks import load_blocklist

_HEX64 = re.compile(r"^[0-9a-fA-F]{64}$")


class IntelError(Exception):
    pass


def retry_policy(cfg: Config) -> RetryPolicy:
    ic = cfg.intel
    return RetryPolicy(max(0, int(ic.max_retries)), max(0.0, ic.backoff_base), max(0.0, ic.backoff_max))


def get_provider(cfg: Config, name: str | None = None) -> IntelProvider:
    choice = (name or cfg.intel.provider).lower()
    ic = cfg.intel
    if choice == "auto":
        if cfg.virustotal_api_key:
            choice = "virustotal"
        elif cfg.anyrun_api_key:
            choice = "anyrun"
        else:
            choice = "mock"
    if choice == "virustotal":
        if not cfg.virustotal_api_key:
            raise IntelError("VirusTotal selected but GLEYDE_VT_API_KEY is not set")
        return VirusTotalProvider(cfg.virustotal_api_key, ic.virustotal_url, ic.timeout,
                                  policy=retry_policy(cfg))
    if choice == "anyrun":
        if not cfg.anyrun_api_key:
            raise IntelError("ANY.RUN selected but GLEYDE_ANYRUN_API_KEY is not set")
        return AnyRunProvider(cfg.anyrun_api_key, ic.anyrun_url, ic.timeout, policy=retry_policy(cfg))
    if choice == "mock":
        return MockProvider(load_blocklist(cfg.scanner.blocklist_path))
    raise IntelError(f"unknown intel provider: {choice}")


def analyze(cfg: Config, db: Database, target: str, upload: bool = False,
            provider: IntelProvider | None = None) -> tuple[IntelResult, Path]:
    """Look up ``target`` (a SHA-256 or a file path).

    By default only the hash is sent. File bytes are sent only when ``upload`` is
    True *and* ``target`` is a file path.
    """
    provider = provider or get_provider(cfg)
    path: Path | None = None
    if _HEX64.match(target) and not Path(target).exists():
        sha = target.lower()
    else:
        path = Path(target)
        if not path.is_file():
            raise IntelError(f"not a SHA-256 or a readable file: {target}")
        sha = sha256_file(path)

    if upload and path is None:
        raise IntelError("--upload needs a file path, not a hash")
    try:
        result = provider.upload_file(path, sha) if upload and path else provider.lookup_hash(sha)
    except Exception as exc:  # a provider bug must not crash the CLI with a traceback
        result = IntelResult(sha, getattr(provider, "name", "?"), "error",
                             message=f"lookup failed: {type(exc).__name__}: {exc}")

    report = save_report(cfg, db, result, source_path=str(path) if path else None)
    return result, report


def save_report(cfg: Config, db: Database, result: IntelResult, source_path: str | None = None) -> Path:
    out_dir = cfg.reports_dir / "intel" / result.sha256
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    path = out_dir / f"{result.provider}-{stamp}.json"
    payload = {"generated_at": utcnow(), "source_path": source_path, **result.to_dict()}
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    db.execute(
        "INSERT INTO intel_reports(sha256, provider, verdict, malicious, total, uploaded, report_path, created_at)"
        " VALUES (?,?,?,?,?,?,?,?)",
        (result.sha256, result.provider, result.verdict, result.malicious, result.total,
         int(result.uploaded), str(path), utcnow()),
    )
    return path
