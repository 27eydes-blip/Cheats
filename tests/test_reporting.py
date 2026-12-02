"""Presentation layer: runs the frozen pipeline on SYNTHETIC data through the capture
wrapper, and checks the wrapper changes no number and leaves frozen modules untouched."""

from __future__ import annotations

import json

import numpy as np
import pytest

from src.backtest import charts as frozen_charts
from src.backtest import phase4
from src.backtest.freeze import FROZEN_CODE_DIRS
from src.config import load_config
from src.reporting import capture
from src.reporting.theme import DISCLAIMER
from tests.test_phase4_smoke import synthetic

CFG = load_config()


@pytest.fixture
def fake_data(monkeypatch):
    frames = {t: synthetic(t) for t in ("GOOG", "SPY", "QQQ", "^IRX")}
    monkeypatch.setattr(phase4, "load_processed", lambda cfg, t: frames[t].copy())
    from src.strategies import registry
    monkeypatch.setattr(phase4, "REGISTRY", {"rsi": registry.REGISTRY["rsi"]})
    return frames


def test_reporting_lives_outside_frozen_code():
    assert all(not d.startswith("src/reporting") for d in FROZEN_CODE_DIRS)


def test_capture_produces_dashboard_and_restores_hooks(fake_data, tmp_path):
    orig_rb, orig_charts = phase4.random_baseline, frozen_charts.all_charts
    out = capture.run_and_capture(CFG, seeds=5, procs=1, out_dir=tmp_path, require_freeze=False,
                                  log=lambda *a: None)
    assert phase4.random_baseline is orig_rb and frozen_charts.all_charts is orig_charts
    html = (tmp_path / "onyx_meridian_dashboard.html").read_text()
    assert DISCLAIMER in html and "ONYX MERIDIAN" in html and "Precision Beyond Prediction" in html
    assert "<script src=" not in html                     # Plotly embedded inline, works offline
    b = json.loads((tmp_path / "dashboard_data.json").read_text())
    # captured distributions match the frozen run's own percentiles exactly
    for split in ("development", "validation"):
        r = b[split]["random"]["combined"]
        if r["dist"]:
            d = np.array(r["dist"])
            mine = 100.0 * ((d < r["strategy_total_return"]).sum() + 0.5 * (d == r["strategy_total_return"]).sum()) / len(d)
            assert mine == pytest.approx(r["pct_total_return"])
            assert len(d) == 5
    # the dashboard's metrics are the frozen run's metrics, unchanged
    run = out["run"]
    assert b["development"]["metrics"]["combined|on"]["total_return"] == pytest.approx(
        run["dev"]["metrics"]["combined|on"]["total_return"])
    assert len(list(tmp_path.glob("*.png"))) == 10


def test_phase4_note_appended_once(tmp_path):
    from src.reporting.rebuild import PHASE4_NOTE_HEADER, append_phase4_note
    md = tmp_path / "r.md"
    md.write_text("# T\n\n## Did anything beat buy-and-hold GOOG after costs?\n\nno\n")
    assert append_phase4_note(md) and not append_phase4_note(md)
    text = md.read_text()
    assert text.count(PHASE4_NOTE_HEADER) == 1 and "Breaker OFF = signal quality" in text
    assert text.index(PHASE4_NOTE_HEADER) < text.index("## Did anything beat")
