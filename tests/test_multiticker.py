"""Phase 5: refusal on frozen-code mismatch, no locked rows read, random-run equivalence,
aggregation arithmetic, and an end-to-end run on SYNTHETIC data."""

from __future__ import annotations

import os
import shutil

import numpy as np
import pandas as pd
import pytest

from src.backtest import freeze as fz
from src.backtest.baselines import random_entry_run
from src.config import load_config
from src.data.splits import history_through, split_bounds
from src.multiticker import runner
from src.multiticker.phase5 import run
from tests.test_phase4_smoke import synthetic

CFG = load_config()
VAL_END = split_bounds(None, CFG)["validation"][1]


@pytest.fixture
def sandbox(tmp_path):
    root = tmp_path / "proj"
    for d in fz.FROZEN_CODE_DIRS:
        shutil.copytree(fz.PROJECT_ROOT / d, root / d, ignore=shutil.ignore_patterns("__pycache__"))
    for f in fz.FROZEN_CODE_FILES:
        (root / f).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(fz.PROJECT_ROOT / f, root / f)
    cfg = root / "settings.yaml"
    shutil.copy(fz.DEFAULT_CONFIG_PATH, cfg)
    paths = {"config_path": cfg, "root": root, "log_path": root / "freeze.json"}
    fz.freeze("sandbox freeze", **paths)
    return paths


def test_require_frozen_passes_when_unchanged(sandbox):
    assert runner.require_frozen(**sandbox)["ok"]


@pytest.mark.parametrize("what", ["strategy", "risk", "config"])
def test_refuses_when_any_frozen_thing_changes(sandbox, what):
    if what == "config":
        p = sandbox["config_path"]
        p.write_text(p.read_text().replace("stop_loss_pct: 0.10", "stop_loss_pct: 0.12"))
    else:
        f = sandbox["root"] / ("src/strategies/rsi.py" if what == "strategy" else "src/risk/risk_engine.py")
        f.write_text(f.read_text() + "\n# change\n")
    with pytest.raises(runner.FrozenCodeMismatch, match="refuses to run"):
        runner.require_frozen(**sandbox)


def test_run_phase5_refuses_before_any_work(sandbox):
    f = sandbox["root"] / "src/engine/decision_policy.py"
    f.write_text(f.read_text() + "\n# change\n")
    called = []
    with pytest.raises(runner.FrozenCodeMismatch):
        runner.run_phase5(CFG, pd.Timestamp("2005-08-18"), seeds=1, procs=1, goog_phase4_random=None,
                          tickers=["X"], loader=lambda *a: called.append(a), freeze_paths=sandbox, log=lambda *a: None)
    assert not called


def test_real_repo_is_frozen():
    """The working tree must match freeze #2 for Phase 5 results to count."""
    assert fz.verify_freeze()["ok"]


def test_universe_and_windows():
    u = runner.universe(CFG)
    assert u[:3] == ["GOOG", "SPY", "QQQ"] and len(u) == 23 and len(set(u)) == 23
    w = runner.windows(CFG, pd.Timestamp("2005-08-18"))
    assert w["development"] == (pd.Timestamp("2005-08-18"), pd.Timestamp("2017-12-27"))
    assert w["validation"] == (pd.Timestamp("2017-12-28"), pd.Timestamp("2022-06-10"))


def test_real_loader_never_reads_locked_rows():
    try:
        for t in runner.universe(CFG):
            for p in runner.PERIODS:
                bars, rf = runner.load_bars(CFG, t, p)
                assert bars.index.max() <= split_bounds(None, CFG)[p][1]
                assert rf.index.max() <= split_bounds(None, CFG)[p][1]
    except (FileNotFoundError, RuntimeError) as exc:
        if os.environ.get("ONYX_ALLOW_MISSING_DATA") == "1":
            pytest.skip(str(exc))
        raise


def test_random_run_matches_frozen_when_breaker_on():
    bars = synthetic("GOOG").loc[:"2012-12-31"]
    s, e = pd.Timestamp("2008-01-02"), pd.Timestamp("2012-12-31")
    a = random_entry_run(bars, s, e, CFG, "X", None, [30, 50, 12], 77)
    b = runner.random_run(bars, s, e, CFG, "X", None, [30, 50, 12], 77, breaker=True)
    pd.testing.assert_series_equal(a.equity, b.equity, check_names=False)
    c = runner.random_run(bars, s, e, CFG, "X", None, [30, 50, 12], 77, breaker=False)
    assert c.breaker_enabled is False


def _fake_loader(frames):
    def load(cfg, t, p):
        return history_through(frames[t], cfg, p), history_through(frames["^IRX"], cfg, p)["close"]
    return load


def test_end_to_end_on_synthetic_data(tmp_path):
    frames = {t: synthetic(t) for t in ("AAA", "BBB", "^IRX")}
    out = run(CFG, tmp_path, seeds=3, procs=1, dev_start=pd.Timestamp("2005-08-18"), goog_phase4_random=None,
              tickers=["AAA", "BBB"], loader=_fake_loader(frames), require_freeze=False,
              audit_path=tmp_path / "a.sqlite", registry_path=tmp_path / "reg.json", log=lambda *a: None)
    res, agg = out["results"], out["aggregate"]
    assert len(res) == 4 and out["meta"]["last_row_read"] <= str(VAL_END.date())
    for r in res:
        assert set(r["systems"]) == {f"{s}|{m}" for s in runner.system_names() for m in ("on", "off")}
    # aggregation arithmetic, checked by hand for one cell
    sub = [r for r in res if r["period"] == "validation"]
    ex = [r["systems"]["combined|off"]["total_return"] - r["buy_and_hold"]["total_return"] for r in sub]
    row = agg[(agg.system == "combined") & (agg.period == "validation") & (agg.breaker == "off")].iloc[0]
    assert row.beat_bh_return == sum(x > 0 for x in ex) and row.median_excess_return == pytest.approx(np.median(ex))
    text = out["report"]
    for must in ("Survivorship bias", "Breaker OFF = signal quality", "Full table - development, breaker OFF",
                 "Full table - validation, breaker ON", "AAA", "BBB", "not run (0 calls)", "+/-3-4 points"):
        assert must in text
    assert (tmp_path / "phase5_results.json").exists() and (tmp_path / "reg.json").exists()


def test_goog_keeps_phase4_random_numbers(tmp_path):
    frames = {"GOOG": synthetic("GOOG"), "^IRX": synthetic("^IRX")}
    fake = {p: {n: {"n_seeds": 1000, "pct_total_return": 12.5, "pct_sharpe": 7.5, "tr_50": 0.3}
                for n in runner.system_names()} for p in runner.PERIODS}
    res = runner.run_phase5(CFG, pd.Timestamp("2005-08-18"), seeds=2, procs=1, goog_phase4_random=fake,
                            tickers=["GOOG"], loader=_fake_loader(frames), require_freeze=False, log=lambda *a: None)
    for r in res:
        on, off = r["systems"]["combined|on"], r["systems"]["combined|off"]
        assert on["random_source"] == "phase4_1000_seeds" and on["pct_total_return"] == 12.5
        assert off.get("random_source") is None and off["random_seeds"] in (0, 2)
