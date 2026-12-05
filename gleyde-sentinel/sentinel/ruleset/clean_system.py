"""Rules switched off per platform because they matched files on a real, clean operating system.

``sentinel/data/clean_system_disabled.json`` is built by CI (``tools/clean_system_fp.py``) on fresh
GitHub-hosted Linux, Windows and macOS installs: every community or starter rule that the existing
false-positive gate disabled there is listed with its evidence (the clean files it matched). The
scanner ignores those rules' matches on that platform, as it does for the local gates' own lists.

Format: ``{"linux": {"<rule id>": {"rule", "hits", "evidence", "reason"}}, "windows": {...}, "macos": {...}}``
Rule ids are those of the gates: ``<source>:<namespace path>:<rule>`` for community rules and
``sentinel-starter:<rule>`` for the bundled starter rules.
"""

from __future__ import annotations

import json
import sys
from functools import lru_cache
from pathlib import Path
from typing import Any

SHIPPED = Path(__file__).resolve().parent.parent / "data" / "clean_system_disabled.json"


def platform_key(platform: str | None = None) -> str:
    p = platform or sys.platform
    return "windows" if p.startswith("win") else "macos" if p == "darwin" else "linux"


@lru_cache(maxsize=8)
def _load(path: str) -> dict[str, Any]:
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def shipped_disabled(platform: str | None = None, path: Path | None = None) -> dict[str, Any]:
    """The shipped list for this platform: {rule id: evidence}. Empty when missing or unreadable."""
    entries = _load(str(path or SHIPPED)).get(platform_key(platform), {})
    return {k: v for k, v in entries.items() if isinstance(v, dict)} if isinstance(entries, dict) else {}


def merge(reports: list[dict[str, Any]], current: dict[str, Any] | None = None) -> dict[str, Any]:
    """Fold CI reports (tools/clean_system_fp.py JSON) into the shipped list. A platform present in
    the reports is REPLACED by what its gates found; platforms not in the reports are kept."""
    out = dict(current or {})
    for rep in reports:
        plat = platform_key({"windows": "win32", "macos": "darwin"}.get(rep.get("platform", ""), "linux"))
        g = rep.get("gates", {})
        entries: dict[str, Any] = {}
        scan = (rep.get("scan") or {}).get("disabled_rules") or {}
        for rid, d in {**(g.get("community_disabled") or {}), **(g.get("starter_disabled") or {}), **scan}.items():
            entries[rid] = {"rule": d.get("rule", rid.rsplit(":", 1)[-1]), "hits": d.get("hits"),
                            "evidence": list(d.get("evidence", []))[:5],
                            "reason": d.get("reason", "matched clean system files")}
        out[plat] = dict(sorted(entries.items()))
    return {k: out[k] for k in sorted(out)}
