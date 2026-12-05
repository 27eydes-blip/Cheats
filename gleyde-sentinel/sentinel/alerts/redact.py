"""Remove credentials from any text before it is stored, logged or shown.

Two layers: every secret environment variable's current value is replaced
wherever it appears (also URL-encoded and base64 forms, which is how HTTP basic
auth and form bodies carry them), and common credential shapes are masked
(Authorization headers, user:password@ in URLs, password=... pairs).
"""

from __future__ import annotations

import base64
import os
import re
from urllib.parse import quote, quote_plus

from sentinel.config import SECRET_ENV_VARS

MASK = "[REDACTED]"
_PATTERNS = [
    (re.compile(r"(?i)(authorization\s*[:=]\s*)(\w+\s+)?[^\s,;'\"]+"), r"\1\2" + MASK),
    (re.compile(r"(?i)(\b(?:password|passwd|pwd|token|api[_-]?key|secret|auth_token)\b\s*[:=]\s*)[^\s,;&'\"]+"),
     r"\1" + MASK),
    (re.compile(r"(?i)(https?://)[^/\s:@]+:[^/\s@]+@"), r"\1" + MASK + "@"),
    (re.compile(r"\bSG\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"), MASK),  # SendGrid key shape
]


def secret_values(extra: tuple[str, ...] = ()) -> list[str]:
    vals = [os.environ.get(name, "") for name in SECRET_ENV_VARS] + list(extra)
    out: set[str] = set()
    for v in vals:
        v = v.strip()
        if len(v) < 4:  # too short to replace safely
            continue
        out |= {v, quote(v, safe=""), quote_plus(v)}
    user, pw = os.environ.get("GLEYDE_TWILIO_ACCOUNT_SID", ""), os.environ.get("GLEYDE_TWILIO_AUTH_TOKEN", "")
    su, sp = os.environ.get("GLEYDE_SMTP_USER", ""), os.environ.get("GLEYDE_SMTP_PASSWORD", "")
    for a, b in ((user, pw), (su, sp)):
        if a and b:
            out.add(base64.b64encode(f"{a}:{b}".encode()).decode())
    return sorted(out, key=len, reverse=True)


def redact(text: object, extra: tuple[str, ...] = ()) -> str:
    s = str(text)
    for v in secret_values(extra):
        s = s.replace(v, MASK)
    for pat, rep in _PATTERNS:
        s = pat.sub(rep, s)
    return s
