"""Crash points for the chaos tests (Phase 3C item 3). Inert in normal use.

A test starts Sentinel in a child process with ``GLEYDE_CHAOS_POINT`` naming one of these points.
When the child reaches that point it writes the file named by ``GLEYDE_CHAOS_MARK`` and stops there,
and the test kills it. That is the "power cut at exactly this moment" case. With
``GLEYDE_CHAOS_AFTER=n``, the point fires on its n-th pass. Without the environment variable, ``point()``
is a single dictionary lookup.
"""

from __future__ import annotations

import os
import time
from pathlib import Path

ENV_POINT = "GLEYDE_CHAOS_POINT"
ENV_MARK = "GLEYDE_CHAOS_MARK"
ENV_AFTER = "GLEYDE_CHAOS_AFTER"
_count: dict[str, int] = {}


def point(name: str) -> None:
    if os.environ.get(ENV_POINT) != name:
        return
    _count[name] = _count.get(name, 0) + 1
    if _count[name] < int(os.environ.get(ENV_AFTER, "1")):
        return
    mark = os.environ.get(ENV_MARK)
    if mark:
        Path(mark).write_text(name, encoding="utf-8")
    while True:  # wait here to be killed
        time.sleep(1)
