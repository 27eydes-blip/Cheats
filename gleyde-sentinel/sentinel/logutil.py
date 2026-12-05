"""Visible, bounded reporting of errors that a long-running loop must survive (Phase 3C item 1).

Background loops (heartbeats, alert checks, fleet check-ins, watcher event handlers) must not die
on one bad event, but swallowing the error silently hides a recurring fault. ``swallowed`` logs it
as a WARNING (to stderr, i.e. the service log, unless logging is configured), redacted, with the
traceback, at most once a minute per call site.
"""

from __future__ import annotations

import logging
import sys
import threading
import time
import traceback

_log = logging.getLogger("sentinel")
_last: dict[str, float] = {}
_lock = threading.Lock()
INTERVAL = 60.0


def swallowed(where: str) -> None:
    """Call from an ``except`` block: report the current exception, rate-limited per ``where``."""
    now = time.monotonic()
    with _lock:
        if now - _last.get(where, -INTERVAL * 2) < INTERVAL:
            return
        _last[where] = now
    from sentinel.alerts.redact import redact  # late: alerts imports this module

    exc = sys.exc_info()[1]
    tb = "".join(traceback.format_exception(exc)) if exc else ""
    _log.warning("%s failed (continuing): %s", where, redact(tb.strip()[-2000:]))
