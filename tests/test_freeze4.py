"""Freeze #4 (2026-12-03 audit fixes H1, H2 part B, M6 part B).

H1: the freeze covers the data cleaner, the trading calendar, the Phase 5 runner and the price
data itself (hashes through the locked-test end); changing any of them breaks verification.
H2/M6: Phase 4 audit rows carry system / breaker / period / window, the run is closed (marked
completed), and results and registry entries carry the provenance stamp."""

from __future__ import annotations

import copy
import json
import shutil
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import yaml

from src.backtest import freeze as fz
from src.config import file_sha256
from src.logging_utils.audit_log import NA, AuditLog
from tests.test_phase4_smoke import CFG, fake_data  # noqa: F401  (fixture)


def test_new_inputs_are_frozen():
    for f in ("src/data/cleaner.py", "src/data/calendar.py", "src/multiticker/runner.py"):
        assert f in fz.FROZEN_CODE_FILES
        assert f in fz.code_hashes()


@pytest.fixture
def sandbox(tmp_path):
    """Sandbox project: copies of the frozen code, a config whose data paths point to SYNTHETIC data."""
    root = tmp_path / "proj"
    for d in fz.FROZEN_CODE_DIRS:
        shutil.copytree(fz.PROJECT_ROOT / d, root / d, ignore=shutil.ignore_patterns("__pycache__"))
    for f in fz.FROZEN_CODE_FILES:
        (root / f).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(fz.PROJECT_ROOT / f, root / f)
    cfg = yaml.safe_load(fz.DEFAULT_CONFIG_PATH.read_text())
    cfg["data"]["paths"] = {k: str(tmp_path / "data" / k) for k in ("raw", "processed", "metadata", "reports")}
    for k in cfg["data"]["paths"].values():
        Path(k).mkdir(parents=True)
    idx = pd.bdate_range("2004-01-02", "2027-02-26")
    log = {"datasets": {}}
    for t in ("GOOG", "^IRX"):
        from src.data.pipeline import processed_path
        p = processed_path(cfg, t)
        pd.DataFrame({"close": 100 + np.arange(len(idx), dtype=float)}, index=idx).to_parquet(p)
        log["datasets"][t] = {"validation": {"passed": True, "processed_file_sha256": file_sha256(p)}}
    (Path(cfg["data"]["paths"]["metadata"]) / "data_log.json").write_text(json.dumps(log))
    cpath = root / "settings.yaml"
    cpath.write_text(yaml.safe_dump(cfg))
    paths = {"config_path": cpath, "root": root, "log_path": root / "freeze.json"}
    rec = fz.freeze("sandbox freeze", **paths)
    return paths, cfg, rec


def _edit(cfg, t, when, factor):
    from src.data.pipeline import processed_path
    p = processed_path(cfg, t)
    df = pd.read_parquet(p)
    df.loc[pd.Timestamp(when), "close"] *= factor
    df.to_parquet(p)


def test_freeze_records_data_hashes_and_verifies(sandbox):
    paths, cfg, rec = sandbox
    assert set(rec["data_hashes"]) == {"GOOG", "^IRX"} and rec["data_hashes_through"] == "2026-12-01"
    assert fz.verify_freeze(**paths)["ok"]


@pytest.mark.parametrize("f", ["src/data/cleaner.py", "src/data/calendar.py", "src/multiticker/runner.py"])
def test_changing_a_newly_frozen_file_breaks_the_freeze(sandbox, f):
    paths, _, _ = sandbox
    with open(paths["root"] / f, "a") as fh:
        fh.write("\n# edit\n")
    v = fz.verify_freeze(**paths)
    assert not v["ok"] and v["changed_files"] == [f]


@pytest.mark.parametrize("when", ["2010-06-01", "2024-03-05"])   # development and locked window
def test_revised_price_history_breaks_the_freeze(sandbox, when):
    paths, cfg, _ = sandbox
    _edit(cfg, "GOOG", when, 1.0000001)                     # e.g. a re-adjustment for a new dividend
    v = fz.verify_freeze(**paths)
    assert not v["ok"] and v["changed_data"] == ["GOOG"]


def test_rows_after_the_locked_end_do_not_break_the_freeze(sandbox):
    paths, cfg, _ = sandbox
    _edit(cfg, "GOOG", "2027-01-05", 2.0)                    # a new paper-trading-era session
    assert fz.verify_freeze(**paths)["ok"]


def test_freeze_refuses_when_data_is_missing(sandbox):
    paths, cfg, _ = sandbox
    from src.data.pipeline import processed_path
    processed_path(cfg, "^IRX").unlink()
    assert fz.verify_freeze(**paths)["changed_data"] == ["^IRX"]
    with pytest.raises(ValueError, match="missing"):
        fz.freeze("again", **paths)


def test_phase4_audit_rows_are_attributed_run_closed_and_provenance_stamped(fake_data, tmp_path):  # noqa: F811
    from src.backtest import phase4
    out = phase4.run_phase4(CFG, seeds=2, procs=1, out_dir=tmp_path, audit_path=tmp_path / "a.sqlite",
                            require_freeze=False, registry_path=tmp_path / "reg.json", log=lambda *a: None)
    log = AuditLog(tmp_path / "a.sqlite", track_run=False)
    rej = log.table("rejections")
    assert not rej.empty and (rej[["system", "breaker", "period", "window"]] != NA).all().all()
    assert set(rej["period"]) <= {"development", "validation", "walk_forward"}
    assert "walk_forward" in set(log.table("risk_events")["period"])
    st = log.runs_status()
    assert st["status"].tolist() == ["completed"] and st["run_id"].iloc[0].startswith("phase4_")
    prov = out["provenance"]
    assert prov["audit_run_id"] == st["run_id"].iloc[0]
    assert set(prov["data_sha256"]) == {"GOOG", "SPY", "QQQ", "^IRX"} and prov["freeze_number"] >= 3
    saved = json.loads((tmp_path / "phase4_results.json").read_text())
    assert saved["provenance"]["audit_run_id"] == prov["audit_run_id"]
    assert json.loads((tmp_path / "reg.json").read_text())[-1]["provenance"]["git_commit"] == prov["git_commit"]


def test_backtest_signal_rows_carry_period_and_window(tmp_path):
    from src.engine.decision_policy import DecisionPolicy
    from src.engine.signal_engine import run_signal_engine
    from src.logging_utils.backtest_audit import log_window
    from src.strategies.registry import build_all
    from tests.test_phase4_smoke import synthetic
    bars = synthetic("GOOG").loc[:"2012-12-31"]
    sig = run_signal_engine(bars, build_all(CFG))
    cond = DecisionPolicy(CFG).evaluate(sig)
    log = AuditLog(tmp_path / "a.sqlite", run_id="phase4_signals_t")
    log_window(log, ticker="GOOG", signals=sig, cond=cond, start="2012-01-03", end="2012-12-31", period="development")
    for t in ("signals", "decisions"):
        df = log.table(t)
        assert set(df["period"]) == {"development"} and set(df["window"]) == {"2012-01-03..2012-12-31"}
    assert set(log.table("signals")["system"]) == set(sig["strategy"])
