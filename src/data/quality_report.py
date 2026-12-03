"""Render the Phase 1 data quality report (markdown, also printed to console)."""

from __future__ import annotations

from datetime import datetime
from typing import Any

import re

import pandas as pd

from src.config import DISCLAIMER
from src.data.loader import SOURCE_NOTE
from src.data.validator import SEVERITIES, ValidationReport

_MAX_LIST = 40  # cap long INFO lists (e.g. bond-market holidays); counts are always complete
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
# findings that only state how far the data runs (allowed: they reveal no locked-period price, move or row)
DATA_THROUGH_CHECKS = ("staleness",)
WITHHELD = "inside the locked period, details withheld"


def validation_end(cfg: dict[str, Any]) -> pd.Timestamp:
    """Last date whose data-quality details may be shown (audit fix M2)."""
    return pd.Timestamp(cfg["splits"]["boundaries"]["validation_end"])


def is_locked_finding(issue: Any, val_end: pd.Timestamp) -> bool:
    """A finding dated after the validation end, or whose text names such a date."""
    if issue.check in DATA_THROUGH_CHECKS:
        return False
    dates = ([issue.date] if issue.date else []) + _DATE.findall(issue.detail or "")
    return any(pd.Timestamp(d) > val_end for d in dates)


def split_findings(rep: ValidationReport, val_end: pd.Timestamp) -> tuple[list, list]:
    """(shown, withheld) findings."""
    shown, withheld = [], []
    for i in rep.issues:
        (withheld if is_locked_finding(i, val_end) else shown).append(i)
    return shown, withheld


def summary(cfg: dict[str, Any], reports: dict[str, ValidationReport],
            rows_through: dict[str, int]) -> dict[str, Any]:
    """Redacted per-dataset summary (what the dashboard shows)."""
    val_end = validation_end(cfg)
    out = {}
    for t, r in reports.items():
        shown, withheld = split_findings(r, val_end)
        out[t] = {"asset_type": r.asset_type, "rows_through_validation_end": int(rows_through[t]),
                  "first_date": r.first_date, "data_through": r.last_date, "passed": r.passed,
                  "counts_through_validation_end": {sev: sum(i.severity == sev for i in shown) for sev in SEVERITIES},
                  "locked_period_findings_withheld": len(withheld)}
    return {"validation_end": str(val_end.date()), "datasets": out}


def render_quality_report(cfg: dict[str, Any], reports: dict[str, ValidationReport],
                          records: dict[str, dict[str, Any]], latest: pd.Timestamp,
                          now_utc: datetime, rows_through: dict[str, int] | None = None) -> str:
    """Build the markdown data quality report.

    Locked-period redaction (2026-12-03 audit fix M2): no finding dated after the validation
    end is shown, and no row count includes rows after it. Such findings are replaced by a
    count ("N finding(s) inside the locked period, details withheld"). Only the lines saying
    how far the data runs (data-through date, content-hash range, staleness) mention later dates.
    """
    d = cfg["data"]
    val_end = validation_end(cfg)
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
    L.append(f"**Locked period withheld:** details of every finding after the validation end "
             f"({val_end.date()}) are withheld and only counted, and row counts stop at that date, so this "
             "report shows no locked-period price, move or row. Validation itself still checks every row.")
    L.append("")
    L.append("## Summary")
    L.append("")
    L.append(f"| Ticker | Type | Rows through {val_end.date()} | First | Data through | ERROR | WARNING | FLAG | INFO "
             "| Locked-period findings (withheld) | Passed | vs previous download |")
    L.append("|---|---|---:|---|---|---:|---:|---:|---:|---:|---|---|")
    for t, r in reports.items():
        shown, withheld = split_findings(r, val_end)
        c = {sev: sum(i.severity == sev for i in shown) for sev in SEVERITIES}
        cmp_status = records[t]["comparison_with_previous"]["status"]
        rows = f"{rows_through[t]:,}" if rows_through and t in rows_through else "withheld"
        L.append(f"| {t} | {r.asset_type} | {rows} | {r.first_date} | {r.last_date} | "
                 f"{c['ERROR']} | {c['WARNING']} | {c['FLAG']} | {c['INFO']} | {len(withheld)} | "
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
        shown_all, withheld_all = split_findings(r, val_end)
        for sev in SEVERITIES:
            items = [i for i in shown_all if i.severity == sev]
            hidden = sum(i.severity == sev for i in withheld_all)
            if not items and not hidden:
                continue
            L.append(f"### {sev} ({len(items)} through {val_end.date()}"
                     + (f"; {hidden} {WITHHELD})" if hidden else ")"))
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
            if hidden:
                L.append(f"- {hidden} {sev} finding(s) {WITHHELD}")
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
