"""TOTP two-factor codes (RFC 6238, HMAC-SHA1, 6 digits, 30-second steps), standard library only.

No TOTP library is in the dependency tree, and this is about 30 lines of well-specified code.
It is checked against the RFC 6238 Appendix B test vectors in tests/test_auth_3c.py.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

STEP = 30
DIGITS = 6
WINDOW = 1  # accept the previous and next step too (clock drift of up to 30 s either way)


def new_secret() -> str:
    """160 random bits, base32 without padding (what authenticator apps expect)."""
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _key(secret_b32: str) -> bytes:
    s = secret_b32.strip().replace(" ", "").upper()
    return base64.b32decode(s + "=" * (-len(s) % 8))


def hotp(key: bytes, counter: int, digits: int = DIGITS, digest: str = "sha1") -> str:
    mac = hmac.new(key, struct.pack(">Q", counter), getattr(hashlib, digest)).digest()
    off = mac[-1] & 0x0F
    code = (struct.unpack(">I", mac[off:off + 4])[0] & 0x7FFFFFFF) % (10 ** digits)
    return str(code).zfill(digits)


def code_at(secret_b32: str, t: float, digits: int = DIGITS) -> str:
    return hotp(_key(secret_b32), int(t // STEP), digits)


def match_step(secret_b32: str, code: str, now: float | None = None, last_step: int = 0) -> int | None:
    """The time step the code belongs to (within the window), or None. Steps at or before
    ``last_step`` are refused, so a code cannot be used twice."""
    code = (code or "").strip().replace(" ", "")
    if not (code.isdigit() and len(code) == DIGITS):
        return None
    now = time.time() if now is None else now
    key = _key(secret_b32)
    base = int(now // STEP)
    found = None
    for step in range(base - WINDOW, base + WINDOW + 1):
        if hmac.compare_digest(hotp(key, step), code) and step > last_step:
            found = step  # no early return: same work whichever step matches
    return found


def otpauth_uri(secret_b32: str, account: str, issuer: str = "Gleyde Sentinel") -> str:
    return (f"otpauth://totp/{quote(issuer)}:{quote(account)}?secret={secret_b32}&issuer={quote(issuer)}"
            f"&algorithm=SHA1&digits={DIGITS}&period={STEP}")
