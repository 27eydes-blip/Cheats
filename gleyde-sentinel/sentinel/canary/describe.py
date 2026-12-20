"""Plain-English text for a decoy-file alert: which decoy, when, which computer, which program and
user when known, and an honest note of what this operating system lets Sentinel know.

What each OS can tell (see docs/sentinel/WHAT-IT-DOES.md, "Decoy files"):

* Linux: opens, reads, changes, renames and deletes are all seen. Running as root, fanotify names
  the exact program; otherwise Sentinel looks for a program that still has the file open.
* macOS: changes, renames and deletes are seen; a plain read is seen only through the file's
  last-access time, which macOS does not always update. macOS does not say which program did it.
* Windows: only changes, renames and deletes are seen, never a plain open or read. Windows does not
  say which program did it.

On macOS and Windows a program is named only when it still had the decoy open when Sentinel looked.
"""

from __future__ import annotations

import json
import socket
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

VERBS = {
    "opened": "opened",
    "read_closed": "opened and read",
    "write_closed": "written to",
    "modified": "changed",
    "deleted": "deleted",
    "moved": "renamed or moved",
    "metadata_changed": "had its permissions or dates changed",
    "copy_detected": "copied",
    "read": "read",
}

HOW_SURE = {
    "fanotify": "Exact: the operating system reported which program opened the file.",
    "fanotify (process exited)": "The operating system reported the process number, but the program had "
                                 "already exited, so its name could not be read.",
    "open-files": "Exact: this program had the decoy open when Sentinel looked.",
    "snapshot": "Very likely: the program had just exited; its details come from Sentinel's list of "
                "programs taken a moment earlier.",
    "snapshot-cmdline": "A guess: a program that ran moments earlier mentioned this file by name.",
}


def os_note(platform: str | None = None) -> str:
    p = platform or sys.platform
    if p.startswith("linux"):
        return ("On Linux Sentinel sees opens, reads, changes and deletes, and can usually name the program "
                "(exactly when it runs as administrator).")
    if p == "darwin":
        return ("On a Mac, the system tells Sentinel that a decoy changed but not which program changed it. "
                "A program is named only if it still had the file open when Sentinel looked. A plain read is "
                "noticed only through the file's last-opened time, which macOS does not always update.")
    if p in ("win32", "cygwin"):
        return ("On Windows, Sentinel only notices when a decoy is changed, renamed or deleted, not when it "
                "is just opened or read. Windows does not tell Sentinel which program did it; one is named "
                "only if it still had the file open when Sentinel looked.")
    return "On this system Sentinel may not be able to tell which program touched the decoy."


def computer_name(cfg: Any) -> str:
    machines = getattr(getattr(cfg, "client", None), "machines", None) or []
    return machines[0] if machines else (socket.gethostname() or "this computer")


def _when(iso: str) -> str:
    try:
        t = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        return str(iso)
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    local = t.astimezone()
    return f"{local:%A %d %B %Y, %H:%M:%S} {local.tzname() or ''}".rstrip() + f" ({t.astimezone(timezone.utc):%H:%M:%S} UTC)"


def describe(cfg: Any, ev: dict[str, Any], platform: str | None = None) -> tuple[str, list[str]]:
    """(title, lines) for one canary_events row."""
    path = ev.get("path") or ""
    name = Path(path).name or path
    verb = VERBS.get(ev.get("event_type") or "", ev.get("event_type") or "touched")
    computer = computer_name(cfg)
    try:
        details = json.loads(ev.get("details") or "{}") or {}
    except (TypeError, ValueError):
        details = {}
    title = f"Decoy file {verb}: {name} on {computer}"
    lines = [
        f"Decoy: {name} (a fake file Sentinel placed; it holds no real data)",
        f"Where: {path}",
        f"When: {_when(ev.get('occurred_at') or '')}",
        f"Computer: {computer}",
        f"What happened: the decoy was {verb}",
    ]
    if details.get("dest_path"):
        lines.append(f"Moved to: {details['dest_path']}")
    if ev.get("event_type") == "copy_detected":
        lines.append(f"A copy of a decoy appeared at: {path}")
    method = ev.get("attribution") or "none"
    if ev.get("process") or ev.get("pid"):
        prog = ev.get("process") or "name unknown"
        lines.append(f"Program: {prog}" + (f" (process {ev['pid']})" if ev.get("pid") else ""))
        lines.append(f"Program file: {ev.get('exe') or 'unknown'}")
        lines.append(f"User: {ev.get('username') or 'unknown'}")
        lines.append(f"How sure: {HOW_SURE.get(method, 'Identified by ' + method + '.')}")
    else:
        lines.append("Program: not identified")
        users = details.get("logged_in_users")
        lines.append("User: not identified" + (f" (signed in at the time: {', '.join(users)})" if users else ""))
    lines.append(f"What Sentinel can know here: {os_note(platform)}")
    lines.append("What to do: if nobody in the office meant to touch this file, treat it as a possible "
                 "intruder or ransomware. Disconnect this computer from the network and call your IT contact.")
    return title, lines
