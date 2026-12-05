"""Placeholder files left where quarantined files used to be.

Layout (``MARKER_LEN`` = 56 bytes, then zero padding up to the original size)::

    0   8   MAGIC  b"\\x00GSPH\\x01\\x00\\x00"
    8  32   SHA-256 of the original file (raw bytes)  <- the "hash tag"
   40  16   HMAC-SHA256(placeholder key, MAGIC + original hash), truncated

A file is recognised as a placeholder purely from its content: it must start
with a well-formed marker and consist of nothing but that marker followed by
zero bytes. Such a file cannot carry a payload, so it is never quarantined,
whatever its name, mode bits or timestamps say. That makes detection work the
same on Windows (where execute bits come from the extension) as on POSIX.

The HMAC proves Sentinel wrote the marker. It is reported (verified or not) but
not required: a structurally valid placeholder is harmless either way.
"""

from __future__ import annotations

import hashlib
import hmac
from dataclasses import dataclass

MAGIC = b"\x00GSPH\x01\x00\x00"
MARKER_LEN = 56
_TAG_LEN = 16
_ZERO_BLOCK = b"\x00" * (1024 * 1024)


def derive_key(vault_key: bytes) -> bytes:
    """Separate key for placeholder tags, derived from the vault key."""
    return hmac.new(vault_key, b"gleyde-sentinel placeholder v1", hashlib.sha256).digest()


def make_marker(key: bytes, original_sha256: str) -> bytes:
    raw = bytes.fromhex(original_sha256)
    tag = hmac.new(key, MAGIC + raw, hashlib.sha256).digest()[:_TAG_LEN]
    marker = MAGIC + raw + tag
    if not (len(marker) == MARKER_LEN):  # an invariant: kept under python -O, unlike assert
        raise RuntimeError("internal invariant failed: len(marker) == MARKER_LEN")
    return marker


def placeholder_size(original_size: int) -> int:
    return max(original_size, MARKER_LEN)


def placeholder_sha256(marker: bytes, original_size: int) -> str:
    """SHA-256 of marker + zero padding, computed without touching disk."""
    h = hashlib.sha256(marker)
    remaining = placeholder_size(original_size) - len(marker)
    while remaining > 0:
        n = min(remaining, len(_ZERO_BLOCK))
        h.update(_ZERO_BLOCK[:n])
        remaining -= n
    return h.hexdigest()


@dataclass(frozen=True)
class PlaceholderInfo:
    original_sha256: str
    verified: bool  # HMAC checked out with the current key


def parse_marker(head: bytes) -> bytes | None:
    if len(head) >= MARKER_LEN and head.startswith(MAGIC):
        return head[:MARKER_LEN]
    return None


def identify(head: bytes, size: int, sha256: str, key: bytes | None) -> PlaceholderInfo | None:
    """Return info if a file with this head/size/hash is a Sentinel placeholder."""
    marker = parse_marker(head)
    if marker is None or size < MARKER_LEN:
        return None
    if sha256 != placeholder_sha256(marker, size):
        return None  # extra non-zero content: not (or no longer) a placeholder
    original = marker[8:40].hex()
    verified = False
    if key is not None:
        expected = make_marker(key, original)
        verified = hmac.compare_digest(expected, marker)
    return PlaceholderInfo(original, verified)


def identify_bytes(data: bytes, key: bytes | None) -> PlaceholderInfo | None:
    return identify(data[:MARKER_LEN], len(data), hashlib.sha256(data).hexdigest(), key)
