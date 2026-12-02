"""Render the Phase 1 data quality report (markdown, also printed to console)."""

from __future__ import annotations

from datetime import datetime
from typing import Any

import pandas as pd

from src.config import DISCLAIMER
from src.data.loader import SOURCE_NOTE
from src.data.validator import SEVERITIES, ValidationReport

_MAX_LIST = 40  # cap long INFO lists (e.g. bond-market holidays); counts are always complete


def render_quality_report(cfg: dict[str, Any], reports: dict[str, ValidationReport],
                          records: dict[str, dict[str, Any]], latest: pd.Timestamp,
                          now_utc: datetime) -> str:
    """Build the markdown data quality report."""
    d = cfg["data"]
    L: list[str] = []
    L.append(f"# {cfg['project']['name']} - Data Quality Report")
    L.append("")
    L.append(f"Generated: {now_utc.isoformat()}  ")
    L.append(f"Latest completed {d['calendar']} session: {pd.Timestamp(latest).date()}")
    L.append("")
    L.append("> **DATA SOURCE WARNING:** " + SOURCE_NOTE)
    L.append("")
    L.append(f"**Date convention:** every date is the {d['exchange_timezone']} trading-session date, "
             "stored timezone-naive.  ")
    L.append("**Prices:** `open/high/low/close` are split- AND dividend-adjusted "
             "(our own dividend back-adjustment factor applied to Yahoo's split-adjusted O/H/L/C, "
             "cross-checked against Yahoo's Adj Close). Raw Yahoo columns are kept as `raw_*` for "
             "audit. Volume is as delivered (split-adjusted by Yahoo).  ")
    L.append("**History hash:** covers the primary columns (Open, High, Low, Close, Volume, "
             "Dividends, Stock Splits). Yahoo's Adj Close is excluded because Yahoo recomputes it "
             "on every request with float noise.")
    L.append("")
    L.append("## Summary")
    L.append("")
    L.append("| Ticker | Type | Rows | First | Last | ERROR | WARNING | FLAG | INFO | Passed | vs previous download |")
    L.append("|---|---|---:|---|---|---:|---:|---:|---:|---|---|")
    for t, r in reports.items():
        c = r.counts()
        cmp_status = records[t]["comparison_with_previous"]["status"]
        L.append(f"| {t} | {r.asset_type} | {r.rows:,} | {r.first_date} | {r.last_date} | "
                 f"{c['ERROR']} | {c['WARNING']} | {c['FLAG']} | {c['INFO']} | "
                 f"{'YES' if r.passed else 'NO'} | {cmp_status} |")
    L.append("")

    for t, r in reports.items():
        rec = records[t]
        L.append(f"## {t}")
        L.append("")
        L.append(f"- Raw file: `{rec['raw_file']}` (sha256 `{rec['raw_file_sha256'][:16]}...`)")
        L.append(f"- Content hash (through {rec['content_hash']['through']}): "
                 f"`{rec['content_hash']['overall'][:16]}...`")
        cmp = rec["comparison_with_previous"]
        line = f"- Comparison with previous download: **{cmp['status']}**"
        if cmp.get("changed_columns"):
            line += f" - changed columns: {cmp['changed_columns']}"
        if cmp.get("max_abs_diff"):
            line += f" - max abs diff: {cmp['max_abs_diff']}"
        L.append(line)
        L.append("")
        for sev in SEVERITIES:
            items = [i for i in r.issues if i.severity == sev]
            if not items:
                continue
            L.append(f"### {sev} ({len(items)})")
            L.append("")
            by_check: dict[str, list] = {}
            for i in items:
                by_check.setdefault(i.check, []).append(i)
            for check, lst in by_check.items():
                L.append(f"- **{check}** ({len(lst)})")
                shown = lst if sev in ("ERROR", "FLAG") else lst[:_MAX_LIST]
                for i in shown:
                    L.append(f"  - {i.date + ' ' if i.date else ''}{i.detail}")
                if len(shown) < len(lst):
                    L.append(f"  - ... {len(lst) - len(shown)} more (full list in data_log.json)")
            L.append("")

    L.append("## Notes")
    L.append("")
    L.append("- Extreme moves and abnormal-volume days are FLAGGED for manual review and kept; "
             "no row was deleted by validation.")
    L.append("- Rate series (^IRX) follow the bond-market calendar, so gaps on NYSE sessions are INFO.")
    L.append("- yfinance is unofficial and may revise history; each run compares a content hash "
             "with the previous download recorded in `metadata/data_log.json`.")
    L.append("")
    L.append(f"_{DISCLAIMER}_")
    L.append("")
    return "\n".join(L)
