"""Audit fixes M3 and M2.

M3: ``load_processed`` returns rows only up to the end of validation, except to its two named
callers: the locked test (``run_locked_oos_test``) and the paper runner's warm-up loader, whose
every call is written to the audit log. Every other caller asking for locked rows is refused.

M2: the data-quality reports and the Data Quality dashboard page show no locked-period date,
move or row (only how far the data runs)."""

from __future__ import annotations

import copy
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from src.backtest import freeze as fz
from src.backtest.locked import run_locked_oos_test
from src.config import PROJECT_ROOT, file_sha256, load_config
from src.data import pipeline
from src.data.pipeline import load_processed
from src.data.quality_report import render_quality_report, summary
from src.data.splits import LockedDataError, split_bounds
from src.data.validator import Issue, ValidationReport
from src.logging_utils.audit_log import AuditLog
from src.paper import paper_runner

CFG = load_config()
VAL_END = split_bounds(None, CFG)["validation"][1]
DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


# ------------------------------------------------------------------ synthetic processed store
@pytest.fixture
def store(tmp_path):
    """A processed-data store with SYNTHETIC rows running past the validation end (no real locked data)."""
    cfg = copy.deepcopy(CFG)
    cfg["data"]["paths"] = {k: str(tmp_path / k) for k in ("raw", "processed", "metadata", "reports")}
    cfg["logging"]["audit_db"] = str(tmp_path / "audit.sqlite")
    idx = pd.bdate_range("2004-01-02", "2027-01-29")
    log = {"datasets": {}}
    for t in ("GOOG", "^IRX"):
        c = 100 + np.arange(len(idx), dtype=float)
        df = pd.DataFrame({"open": c, "high": c, "low": c, "close": c, "volume": 1e6}, index=idx)
        path = pipeline.processed_path(cfg, t)
        df.to_parquet(path)
        log["datasets"][t] = {"validation": {"passed": True, "processed_file_sha256": file_sha256(path)}}
    from src.data.loader import data_log_path
    data_log_path(cfg).write_text(json.dumps(log))
    return cfg


def test_default_never_returns_a_row_after_validation_end(store):
    df = load_processed(store, "GOOG")
    assert df.index.max() == VAL_END and len(df) > 4000


def test_every_other_caller_is_refused(store):
    with pytest.raises(LockedDataError, match="refused"):
        load_processed(store, "GOOG", include_locked=True)

    def default_loader(cfg, ticker):          # same name, different function: still refused
        return load_processed(cfg, ticker, include_locked=True)
    with pytest.raises(LockedDataError):
        default_loader(store, "GOOG")
    with pytest.raises(LockedDataError):      # a lambda wrapping the paper loader's call is refused too
        (lambda: load_processed(store, "^IRX", include_locked=True))()


def test_paper_warmup_loader_gets_full_history_and_every_call_is_logged(store):
    for _ in range(2):
        bars, irx = paper_runner.default_loader(store, "GOOG")
        assert bars.index.max() > split_bounds(None, store)["locked_test"][1] and irx.index.max() == bars.index.max()
    ctl = AuditLog(store["logging"]["audit_db"], track_run=False).table("control_events")
    ctl = ctl[ctl["event"] == "locked_rows_read_for_paper_warmup"]
    assert len(ctl) == 4                                         # 2 calls x (GOOG + ^IRX)
    assert set(ctl["actor"]) == {"src.paper.paper_runner.default_loader"}
    assert all(json.loads(v)["rows_after_validation_end"] > 0 for v in ctl["event_values"])


def test_paper_runner_never_processes_a_locked_session(tmp_path):
    from tests.test_paper import LOCKED_END, make
    from src.paper.paper_runner import PaperRunnerError
    r, _, _ = make(tmp_path)
    bars, irx = r.loader(r.cfg, r.ticker)
    with pytest.raises(PaperRunnerError, match="locked test window"):
        r.step(LOCKED_END, bars.loc[:LOCKED_END], irx)


def test_locked_test_function_still_reads_its_window(store, tmp_path):
    """Sandbox: synthetic data, sandbox freeze log and sandbox locked log (the real count stays 0)."""
    paths = {"config_path": fz.DEFAULT_CONFIG_PATH, "root": PROJECT_ROOT}
    flog, llog = tmp_path / "freeze.json", tmp_path / "locked.json"
    fz.freeze("sandbox", log_path=flog, **paths)
    out = run_locked_oos_test("sandbox guard test", cfg=store, freeze_log=flog, log_path=llog,
                              runner=lambda cfg: load_processed(cfg, "GOOG").index.max(), **paths)
    assert out["result"] > split_bounds(None, store)["locked_test"][0]
    assert not (PROJECT_ROOT / "metadata" / "locked_test_log.json").exists()


def test_only_two_call_sites_ask_for_locked_rows():
    hits = []
    for p in list((PROJECT_ROOT / "src").rglob("*.py")) + [PROJECT_ROOT / "main.py"]:
        for n, line in enumerate(p.read_text().splitlines(), 1):
            if "include_locked=True" in line and not line.strip().startswith(("#", "*", "``")):
                hits.append(str(p.relative_to(PROJECT_ROOT)))
    assert sorted(hits) == ["src/paper/paper_runner.py", "src/paper/paper_runner.py"]


# ------------------------------------------------------------------ M2: reports
def _report():
    r = ValidationReport("GOOG", "equity", 10, "2004-08-19", "2026-12-01", [
        Issue("extreme_moves", "FLAG", "move of +20% on 2008-11-24", "2008-11-24"),
        Issue("extreme_moves", "FLAG", "move of -25% on 2024-03-05", "2024-03-05"),
        Issue("split_continuity", "INFO", "2022-07-18 split ratio 20: adjustment OK"),
        Issue("dividends", "INFO", "10 cash dividend(s), first on 2024-06-10"),
        Issue("staleness", "INFO", "up to date through 2026-12-01")])
    rec = {"raw_file": "r", "raw_file_sha256": "0" * 64, "content_hash": {"through": "2026-12-01", "overall": "a" * 64},
           "comparison_with_previous": {"status": "identical"}}
    return {"GOOG": r}, {"GOOG": rec}


def test_report_withholds_locked_findings():
    reports, records = _report()
    text = render_quality_report(CFG, reports, records, pd.Timestamp("2026-12-01"), datetime.now(timezone.utc),
                                 {"GOOG": 7})
    allowed = re.compile(r"Generated:|Latest completed|Content hash \(through|up to date through|^\| GOOG ")
    leaks = [ln for ln in text.splitlines()
             if any(pd.Timestamp(d) > VAL_END for d in DATE.findall(ln)) and not allowed.search(ln)]
    assert leaks == []
    body = "\n".join(ln for ln in text.splitlines() if not ln.startswith("Generated:"))  # the clock can contain "20:"
    assert "2008-11-24" in text and "-25%" not in body and "20:" not in body
    assert "1 FLAG finding(s) inside the locked period, details withheld" in text
    assert "2 INFO finding(s) inside the locked period, details withheld" in text
    s = summary(CFG, reports, {"GOOG": 7})["datasets"]["GOOG"]
    assert s["locked_period_findings_withheld"] == 3 and s["counts_through_validation_end"]["FLAG"] == 1


def _no_locked_dates(text: str) -> list[str]:
    # how far the data runs, when it was generated, and the date a validator rule change was applied
    allowed = re.compile(r"Generated:|Latest completed|Content hash \(through|up to date through|data through"
                         r"|Data through|^\| |^- \*\*[\w.-]+\*\* \(\d{4}-\d{2}-\d{2}\): ")
    return [ln for ln in text.splitlines()
            if any(pd.Timestamp(d) > VAL_END for d in DATE.findall(ln)) and not allowed.search(ln)]


@pytest.mark.parametrize("name", ["data_quality.md", "data_quality_universe.md"])
def test_saved_reports_show_no_locked_data(name):
    p = PROJECT_ROOT / "reports" / name
    if not p.exists():
        if os.environ.get("ONYX_ALLOW_MISSING_DATA") == "1":
            pytest.skip("reports not generated in this checkout")
        pytest.fail(f"{p} missing; run `python main.py data --report-only`")
    text = p.read_text()
    assert "Locked period withheld" in text and _no_locked_dates(text) == []
    for row in (ln for ln in text.splitlines() if ln.startswith("| ") and "Ticker" not in ln):
        cells = [c.strip() for c in row.strip("|").split("|")]
        assert all(pd.Timestamp(d) <= VAL_END for c in cells[:4] for d in DATE.findall(c)), row   # first date only


def test_dashboard_data_quality_page_shows_no_locked_data(monkeypatch, tmp_path):
    from streamlit.testing.v1 import AppTest

    from tests.dashboard_auth import setup_users, signed_in, use_audit
    setup_users(tmp_path, monkeypatch)
    use_audit(monkeypatch, tmp_path / "audit.sqlite")
    at = signed_in(AppTest.from_file(str(PROJECT_ROOT / "src" / "dashboard" / "views" / "data_quality.py"),
                                     default_timeout=120))
    assert not at.exception
    text = "\n".join([m.value for m in at.markdown] + [c.value for c in at.caption])
    assert _no_locked_dates(text) == []
    for df in (d.value for d in at.dataframe):
        for col in df.columns:
            if col in ("data through", "validated"):     # how far the data runs / when it was checked
                continue
            vals = df[col].astype(str)
            assert not any(pd.Timestamp(d) > VAL_END for v in vals for d in DATE.findall(v)), col
