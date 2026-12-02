"""Rebuild the dashboard and report notes from SAVED results (no backtest is re-run).

Presentation only: reads reports/phase4/dashboard_data.json and, if present,
reports/phase5/phase5_results.json, and writes the dashboard HTML. Also appends
the client's interpretation note to the Phase 4 markdown report (once).
"""

from __future__ import annotations

import json
from pathlib import Path

from src.reporting.dashboard import write_dashboard
from src.reporting.display import MIN_TRADES_FOR_PERCENTILE, PCT_FOOTNOTE, mask_phase4_random, mask_phase5, phase4_too_few

PHASE4_NOTE_HEADER = "## Interpretation note (client decision, 2026-12-02)"
PHASE4_NOTE = f"""{PHASE4_NOTE_HEADER}

**Breaker OFF = signal quality.** The 25% drawdown circuit breaker is kept exactly as designed: once
tripped it stays tripped for the rest of a backtest (no automatic reset). With one position at 100% of
equity it tripped early for most systems (e.g. 2006-02-13 for the 50/200 crossover and momentum), after
which they sat in cash. Breaker-ON results therefore mainly show when the breaker tripped; the quality of
the signals is judged on the breaker-OFF results. No parameter, policy or risk value was changed in
response to these results, and the locked out-of-sample test has not been run.
"""


def append_phase4_note(md_path: Path) -> bool:
    """Append the interpretation note to the Phase 4 report if it is not there yet."""
    text = md_path.read_text(encoding="utf-8")
    if PHASE4_NOTE_HEADER in text:
        return False
    marker = "## Did anything beat buy-and-hold GOOG after costs?"
    text = text.replace(marker, PHASE4_NOTE + "\n" + marker, 1) if marker in text else text + "\n" + PHASE4_NOTE
    md_path.write_text(text, encoding="utf-8")
    return True


PCT_NOTE_HEADER = "## Note on random-entry percentiles (presentation rule, 2026-12-02)"


def append_pct_note(md_path: Path, too_few: list[tuple[str, str, int]]) -> bool:
    """Append (once) the too-few-trades footnote to the frozen Phase 4 report, listing every
    percentile in it that should be read as n/a. The table itself is frozen output and is
    left as generated."""
    text = md_path.read_text(encoding="utf-8")
    if PCT_NOTE_HEADER in text:
        return False
    rows = "\n".join(f"- {split}: {name} ({n} trade{'s' if n != 1 else ''}) -> n/a (too few trades)"
                     for split, name, n in too_few) or "- none"
    note = (f"\n{PCT_NOTE_HEADER}\n\n{PCT_FOOTNOTE} The random-entry table above was produced by the frozen "
            f"Phase 4 code and is left unchanged; read these cells (pct return and pct Sharpe) as "
            f"\"n/a (too few trades)\":\n\n{rows}\n")
    marker = "\n## Performance by regime"
    text = text.replace(marker, note + marker, 1) if marker in text else text + note
    md_path.write_text(text, encoding="utf-8")
    return True


def rebuild(reports_dir: Path, audit_path: Path | None = None) -> Path:
    """Write the dashboard from saved Phase 4 (+ Phase 5) results (no backtest re-run)."""
    bundle = json.loads((reports_dir / "phase4" / "dashboard_data.json").read_text())
    too_few = phase4_too_few(bundle)
    mask_phase4_random(bundle)
    p5 = reports_dir / "phase5"
    if (p5 / "phase5_results.json").exists():
        from src.multiticker.phase5 import rerender
        rerender(p5, audit_path)                       # report + aggregate with the shared rules
        data = json.loads((p5 / "phase5_results.json").read_text())
        data["results"] = mask_phase5(data["results"])
        bundle["phase5"] = data
    md = reports_dir / "phase4" / "phase4_results.md"
    if md.exists():
        append_phase4_note(md)
        append_pct_note(md, too_few)
    return write_dashboard(bundle, reports_dir / "phase4" / "onyx_meridian_dashboard.html")
