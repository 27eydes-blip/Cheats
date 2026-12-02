"""Rebuild the dashboard and report notes from SAVED results (no backtest is re-run).

Presentation only: reads reports/phase4/dashboard_data.json and, if present,
reports/phase5/phase5_results.json, and writes the dashboard HTML. Also appends
the client's interpretation note to the Phase 4 markdown report (once).
"""

from __future__ import annotations

import json
from pathlib import Path

from src.reporting.dashboard import write_dashboard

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


def rebuild(reports_dir: Path) -> Path:
    """Write the dashboard from saved Phase 4 (+ Phase 5) results."""
    bundle = json.loads((reports_dir / "phase4" / "dashboard_data.json").read_text())
    p5 = reports_dir / "phase5" / "phase5_results.json"
    if p5.exists():
        bundle["phase5"] = json.loads(p5.read_text())
    md = reports_dir / "phase4" / "phase4_results.md"
    if md.exists():
        append_phase4_note(md)
    return write_dashboard(bundle, reports_dir / "phase4" / "onyx_meridian_dashboard.html")
