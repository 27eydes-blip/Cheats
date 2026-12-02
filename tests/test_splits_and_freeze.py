"""Fixed split dates, locked-data guard, and the config/code freeze."""

from __future__ import annotations

import shutil

import pandas as pd
import pytest

from src.backtest import freeze as fz
from src.config import load_config
from src.data.splits import LockedDataError, development_slice, history_through, split_bounds

CFG = load_config()


def test_fixed_boundaries():
    b = split_bounds(None, CFG)
    assert b["development"] == (pd.Timestamp("2004-08-19"), pd.Timestamp("2017-12-27"))
    assert b["validation"] == (pd.Timestamp("2017-12-28"), pd.Timestamp("2022-06-10"))
    assert b["locked_test"] == (pd.Timestamp("2022-06-13"), pd.Timestamp("2026-12-01"))


def test_slices_never_include_locked_rows():
    idx = pd.bdate_range("2004-08-19", "2026-12-31")
    df = pd.DataFrame({"close": range(len(idx))}, index=idx)
    assert development_slice(df, CFG).index[-1] == pd.Timestamp("2017-12-27")
    assert history_through(df, CFG, "validation").index[-1] == pd.Timestamp("2022-06-10")
    assert history_through(df, CFG, "development").index[-1] == pd.Timestamp("2017-12-27")
    with pytest.raises(LockedDataError):
        history_through(df, CFG, "locked_test")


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
    return {"root": root, "config_path": cfg, "log_path": root / "freeze_log.json"}


def test_freeze_requires_reason(sandbox):
    with pytest.raises(ValueError):
        fz.freeze("  ", **sandbox)


def test_verify_detects_config_value_change_but_not_comments(sandbox):
    fz.freeze("test", **sandbox)
    assert fz.verify_freeze(**sandbox)["ok"]
    p = sandbox["config_path"]
    p.write_text(p.read_text() + "\n# just a comment\n")
    assert fz.verify_freeze(**sandbox)["ok"]
    p.write_text(p.read_text().replace("stop_loss_pct: 0.10", "stop_loss_pct: 0.11"))
    v = fz.verify_freeze(**sandbox)
    assert not v["ok"] and v["config_changed"]


def test_verify_detects_code_change_addition_removal(sandbox):
    fz.freeze("test", **sandbox)
    f = sandbox["root"] / "src/strategies/rsi.py"
    f.write_text(f.read_text() + "\n# edit\n")
    v = fz.verify_freeze(**sandbox)
    assert not v["ok"] and v["changed_files"] == ["src/strategies/rsi.py"]
    fz.freeze("re-freeze", **sandbox)
    (sandbox["root"] / "src/backtest/new.py").write_text("x = 1\n")
    assert fz.verify_freeze(**sandbox)["added_files"] == ["src/backtest/new.py"]
    assert len(fz.load_freeze_log(sandbox["log_path"])) == 2


def test_no_freeze_is_not_ok(sandbox):
    assert not fz.verify_freeze(**sandbox)["ok"]
