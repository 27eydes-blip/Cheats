"""Worker entry points that misbehave on purpose (for scan-pool tests).

They behave like the real worker except for files whose name says otherwise:
``*.hang`` never returns, ``*.crash`` kills the worker process.
"""
from __future__ import annotations

import os
import time
from typing import Any


def misbehaving_worker(conn: Any, scanner_cfg: Any, yara_spec: Any, threshold: int) -> None:
    from sentinel.scanner.engine import Scanner

    sc = Scanner(scanner_cfg, blocklist=set(), mount_table={}, threshold=threshold, workers=0, in_worker=True)
    conn.send(("ready", None, None))
    while True:
        try:
            msg = conn.recv()
        except (EOFError, OSError):
            return
        if msg is None:
            return
        job_id, path = msg
        if path.endswith(".hang"):
            time.sleep(3600)
        if path.endswith(".crash"):
            os._exit(13)
        conn.send(("done", job_id, sc.content(path)))


def dies_at_start(conn: Any, scanner_cfg: Any, yara_spec: Any, threshold: int) -> None:
    os._exit(3)
