"""HTTP calls to intel providers with rate-limit handling and exponential backoff.

Retried: HTTP 429 (unless the provider says a daily/monthly quota is used up),
502/503/504, timeouts and connection errors. ``Retry-After`` is honoured when it
fits inside ``backoff_max``; a longer wait is reported instead of slept through.

Uploads (``idempotent=False``) are only retried when the request certainly did
not reach the provider: 429, or a failure to connect. A read timeout after the
bytes were sent is not retried, so a file is never uploaded twice by accident.

Everything that goes wrong ends as ``ProviderError`` with a one-line message
meant for a person; no httpx exception escapes.
"""

from __future__ import annotations

import random
import time
from dataclasses import dataclass, field
from email.utils import parsedate_to_datetime
from typing import Any, Callable

import httpx

RETRY_STATUSES = {429, 502, 503, 504}
QUOTA_CODES = {"QuotaExceededError"}  # VirusTotal: daily/monthly allowance used up, retrying won't help


class ProviderError(Exception):
    def __init__(self, message: str, kind: str = "error", status: int | None = None) -> None:
        super().__init__(message)
        self.kind = kind  # rate_limited | quota | auth | timeout | unreachable | http | bad_response
        self.status = status


@dataclass
class RetryPolicy:
    max_retries: int = 3  # retries after the first attempt
    backoff_base: float = 1.0
    backoff_max: float = 60.0
    sleep: Callable[[float], None] = field(default=time.sleep, repr=False)
    rand: Callable[[], float] = field(default=random.random, repr=False)

    def backoff(self, attempt: int) -> float:
        """Exponential backoff with jitter: base * 2^attempt, scaled into [50%, 100%], capped."""
        raw = self.backoff_base * (2 ** attempt)
        return min(self.backoff_max, raw * (0.5 + 0.5 * self.rand()))


def retry_after(resp: httpx.Response, now: float | None = None) -> float | None:
    value = resp.headers.get("retry-after")
    if not value:
        return None
    value = value.strip()
    if value.isdigit():
        return float(value)
    try:
        when = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    if when is None:
        return None
    return max(0.0, when.timestamp() - (time.time() if now is None else now))


def _error_code(resp: httpx.Response) -> str | None:
    try:
        body = resp.json()
    except ValueError:
        return None
    err = body.get("error") if isinstance(body, dict) else None
    return err.get("code") if isinstance(err, dict) else None


def _describe(label: str, resp: httpx.Response) -> ProviderError:
    code = resp.status_code
    if code in (401, 403):
        return ProviderError(f"{label} rejected the API key (HTTP {code}); check the key and its plan",
                             "auth", code)
    if code == 429:
        if _error_code(resp) in QUOTA_CODES:
            return ProviderError(f"{label} quota exhausted for this API key; try again after it resets",
                                 "quota", code)
        wait = retry_after(resp)
        hint = f"; it asked to wait {int(wait)}s" if wait is not None else ""
        return ProviderError(f"{label} rate limit hit and retries used up{hint}", "rate_limited", code)
    if code >= 500:
        return ProviderError(f"{label} is having problems (HTTP {code}); try again later", "http", code)
    snippet = " ".join(resp.text.split())[:160]
    return ProviderError(f"{label} returned HTTP {code}" + (f": {snippet}" if snippet else ""), "http", code)


def request(client: httpx.Client, method: str, url: str, *, label: str, policy: RetryPolicy,
            ok: tuple[int, ...] = (200,), idempotent: bool = True,
            build: Callable[[], dict[str, Any]] | None = None) -> httpx.Response:
    """Send a request with retries. Returns a response whose status is in ``ok``.

    ``build`` returns fresh keyword arguments (headers, json, files, ...) for each
    attempt, so a file being uploaded is reopened rather than half-consumed.
    """
    attempt = 0
    while True:
        kwargs = build() if build else {}
        wait: float | None = None
        failure: ProviderError
        try:
            try:
                resp = client.request(method, url, **kwargs)
            finally:
                for f in (kwargs.get("files") or {}).values():
                    fh = f[1] if isinstance(f, tuple) else f
                    if hasattr(fh, "close"):
                        fh.close()
        except httpx.TimeoutException as exc:
            failure = ProviderError(f"{label} did not answer in time", "timeout")
            if not idempotent and not isinstance(exc, (httpx.ConnectTimeout, httpx.PoolTimeout)):
                raise failure from exc  # the upload may have arrived: do not send it again
        except httpx.TransportError as exc:
            failure = ProviderError(f"cannot reach {label} ({type(exc).__name__}); check the network or proxy",
                                    "unreachable")
            if not idempotent and not isinstance(exc, httpx.ConnectError):
                raise failure from exc
        else:
            if resp.status_code in ok or resp.status_code == 404:
                return resp
            failure = _describe(label, resp)
            retryable = resp.status_code in RETRY_STATUSES and failure.kind != "quota"
            if not idempotent and resp.status_code != 429:
                retryable = False
            if not retryable:
                raise failure
            if resp.status_code == 429:
                wait = retry_after(resp)
                if wait is not None and wait > policy.backoff_max:
                    raise ProviderError(f"{label} rate limit: it asked to wait {int(wait)}s, longer than "
                                        f"backoff_max ({int(policy.backoff_max)}s); try again later",
                                        "rate_limited", 429)
        if attempt >= policy.max_retries:
            raise failure
        policy.sleep(wait if wait is not None else policy.backoff(attempt))
        attempt += 1


def json_body(resp: httpx.Response, label: str) -> dict[str, Any]:
    try:
        body = resp.json()
    except ValueError as exc:
        raise ProviderError(f"{label} sent a response that is not JSON", "bad_response") from exc
    if not isinstance(body, dict):
        raise ProviderError(f"{label} sent an unexpected response", "bad_response")
    return body
