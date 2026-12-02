"""Loader (raw immutability, hashing, history comparison) and the offline pipeline."""

from __future__ import annotations

import json
from datetime import datetime, timezone

import numpy as np
import pandas as pd
import pytest

from src.config import file_sha256
from src.data import loader
from src.data.pipeline import load_processed, processed_path, run_phase1
from tests.conftest import make_yahoo_raw

T0 = datetime(2022, 11, 1, 2, 0, tzinfo=timezone.utc)


def fake_fetch_factory(frames: dict[str, pd.DataFrame]):
    def fetch(ticker, start=None, end=None):
        return frames[ticker].copy()
    return fetch


def test_save_raw_refuses_overwrite(tmp_path, yahoo_raw):
    p = loader.save_raw(yahoo_raw, "GOOG", tmp_path, "STAMP")
    with pytest.raises(FileExistsError):
        loader.save_raw(yahoo_raw, "GOOG", tmp_path, "STAMP")
    pd.testing.assert_frame_equal(pd.read_parquet(p), yahoo_raw, check_freq=False)


def test_safe_name():
    assert loader.safe_name("^IRX") == "IRX"


def test_content_hash_deterministic_and_noise_tolerant(yahoo_raw):
    h1 = loader.content_hash(yahoo_raw, decimals=6)
    noisy = yahoo_raw.copy()
    noisy[["Open", "Close"]] *= (1 + 1e-13)
    assert loader.content_hash(noisy, decimals=6) == h1


def test_content_hash_detects_real_change(yahoo_raw):
    h1 = loader.content_hash(yahoo_raw, decimals=6)
    changed = yahoo_raw.copy()
    changed.iloc[5, changed.columns.get_loc("Close")] += 0.01
    h2 = loader.content_hash(changed, decimals=6)
    assert h2["overall"] != h1["overall"]
    assert [c for c in h1["columns"] if h1["columns"][c] != h2["columns"][c]] == ["Close"]


def _prev_record(df, through=None):
    return {"downloaded_at_utc": "x", "raw_file": None,
            "content_hash": loader.content_hash(df, decimals=6, through=through)}


def test_compare_statuses(yahoo_raw):
    assert loader.compare_with_previous(yahoo_raw, None, 6)["status"] == "first_download"
    assert loader.compare_with_previous(yahoo_raw, _prev_record(yahoo_raw), 6)["status"] == "identical"

    older = yahoo_raw.iloc[:-10]
    res = loader.compare_with_previous(yahoo_raw, _prev_record(older), 6)
    assert res["status"] == "extended_history_unchanged"

    revised = yahoo_raw.copy()
    revised.iloc[3, revised.columns.get_loc("Close")] *= 0.99
    res = loader.compare_with_previous(revised, _prev_record(yahoo_raw), 6)
    assert res["status"] == "history_changed" and res["changed_columns"] == ["Close"]

    # Yahoo recomputes Adj Close with float noise on every request: not a history change.
    noisy = yahoo_raw.copy()
    noisy["Adj Close"] *= 1 + np.random.default_rng(0).normal(0, 1e-6, len(noisy))
    assert loader.compare_with_previous(noisy, _prev_record(yahoo_raw), 6)["status"] == "identical"

    # A deleted historical row is also a change.
    res = loader.compare_with_previous(yahoo_raw.drop(index=yahoo_raw.index[3]), _prev_record(yahoo_raw), 6)
    assert res["status"] == "history_changed"


def test_partial_last_bar_excluded_from_hash(yahoo_raw):
    through = yahoo_raw.index[-2].tz_localize(None).normalize()
    h = loader.content_hash(yahoo_raw, decimals=6, through=through)
    assert h["rows"] == len(yahoo_raw) - 1
    # Partial bar later revised -> history still unchanged.
    revised = yahoo_raw.copy()
    revised.iloc[-1, revised.columns.get_loc("Close")] *= 1.05
    prev = {"downloaded_at_utc": "x", "raw_file": None, "content_hash": h}
    assert loader.compare_with_previous(revised, prev, 6)["status"] == "extended_history_unchanged"


def _frames():
    return {"GOOG": make_yahoo_raw(seed=1), "SPY": make_yahoo_raw(seed=2, with_split=False),
            "QQQ": make_yahoo_raw(seed=3, with_split=False),
            "^IRX": make_yahoo_raw(seed=4, with_split=False, with_dividend=False)}


def test_pipeline_end_to_end_offline(cfg):
    out = run_phase1(cfg, fetch=fake_fetch_factory(_frames()),
                     now=pd.Timestamp("2022-11-01 02:00", tz="UTC"))
    assert set(out["reports"]) == {"GOOG", "SPY", "QQQ", "^IRX"}
    assert all(r.passed for r in out["reports"].values())
    assert out["report_path"].exists()
    text = out["report_path"].read_text()
    assert "unofficial" in text and "licensed feed" in text
    assert "Not investment advice" in text

    log = json.loads(loader.data_log_path(cfg).read_text())
    g = log["datasets"]["GOOG"]
    rec = g["downloads"][-1]
    assert rec["comparison_with_previous"]["status"] == "first_download"
    assert rec["raw_file_sha256"] == file_sha256(rec["raw_file"])
    assert [s["step"] for s in g["transformations"]["steps"]][0] == "normalize_dates"
    assert g["validation"]["processed_file_sha256"] == file_sha256(processed_path(cfg, "GOOG"))

    df = load_processed(cfg, "GOOG")
    assert df.index.tz is None and "close" in df.columns


def test_second_run_detects_identical_then_revision(cfg):
    frames = _frames()
    now = pd.Timestamp("2022-11-01 02:00", tz="UTC")
    run_phase1(cfg, fetch=fake_fetch_factory(frames), now=now)
    out2 = run_phase1(cfg, fetch=fake_fetch_factory(frames), now=now + pd.Timedelta(seconds=1))
    assert out2["records"]["GOOG"]["comparison_with_previous"]["status"] == "identical"

    frames["GOOG"].iloc[10, frames["GOOG"].columns.get_loc("Dividends")] = 0.25
    out3 = run_phase1(cfg, fetch=fake_fetch_factory(frames), now=now + pd.Timedelta(seconds=2))
    cmp = out3["records"]["GOOG"]["comparison_with_previous"]
    assert cmp["status"] == "history_changed"
    assert cmp["changed_columns"] == ["Dividends"]
    assert cmp["max_abs_diff"]["Dividends"] == pytest.approx(0.25)
    assert "history_changed" in out3["text"]

    raw_files = sorted((p.name for p in (loader.resolve_path(cfg, "raw")).glob("GOOG_*.parquet")))
    assert len(raw_files) == 3  # every download kept, none overwritten


def test_load_processed_rejects_tampered_file(cfg):
    run_phase1(cfg, fetch=fake_fetch_factory(_frames()),
               now=pd.Timestamp("2022-11-01 02:00", tz="UTC"))
    p = processed_path(cfg, "GOOG")
    df = pd.read_parquet(p)
    df.iloc[0, 0] = np.float64(999.0)
    df.to_parquet(p)
    with pytest.raises(RuntimeError, match="hash does not match"):
        load_processed(cfg, "GOOG")


def test_load_processed_refuses_failed_validation(cfg):
    frames = _frames()
    frames["GOOG"].iloc[5, frames["GOOG"].columns.get_loc("Low")] = -1.0
    run_phase1(cfg, fetch=fake_fetch_factory(frames), now=pd.Timestamp("2022-11-01 02:00", tz="UTC"))
    with pytest.raises(RuntimeError, match="ERRORs"):
        load_processed(cfg, "GOOG")
