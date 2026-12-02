"""ONYX MERIDIAN - command-line entry point.

Usage:
    python main.py data        # Phase 1: download, clean, validate, log, report
    python main.py signals     # Phase 2: signal statistics on the DEVELOPMENT split only

Research and simulation tool only. No live trading. No broker connection.
"""

from __future__ import annotations

import argparse
import sys

from src.config import DISCLAIMER, load_config


def cmd_data(args: argparse.Namespace) -> int:
    """Phase 1 data pipeline."""
    from src.data.pipeline import run_phase1

    cfg = load_config(args.config)
    result = run_phase1(cfg)
    print(result["text"])
    print(f"Report saved to {result['report_path']}")
    failed = [t for t, r in result["reports"].items() if not r.passed]
    if failed:
        print(f"VALIDATION ERRORS in: {failed}", file=sys.stderr)
        return 1
    return 0


def cmd_signals(args: argparse.Namespace) -> int:
    """Phase 2: run every strategy on the development split and print signal counts.

    Only the development slice is passed to the strategies; validation and locked
    test rows are never loaded into them. No performance numbers are produced.
    """
    from src.data.pipeline import load_processed
    from src.data.splits import development_slice, split_bounds
    from src.strategies.registry import build_all
    from src.strategies.base import WARMUP_REASON

    cfg = load_config(args.config)
    ticker = cfg["data"]["primary_ticker"]
    full = load_processed(cfg, ticker)
    bounds = split_bounds(full.index, cfg)
    dev = development_slice(full, cfg)
    del full
    d0, d1 = bounds["development"]
    print(f"{ticker} DEVELOPMENT split only: {d0.date()} -> {d1.date()} ({len(dev):,} sessions)")
    print("Validation and locked test data were not passed to any strategy.\n")
    hdr = (f"{'strategy':<24}{'warm-up':>8}{'long days':>10}{'% long':>8}{'% long*':>8}"
           f"{'bearish':>9}{'flat':>7}{'sig chg':>9}{'pos chg':>9}")
    print(hdr)
    print("-" * len(hdr))
    for strat in build_all(cfg):
        out = strat.generate(dev)
        warm = int((out["reason"] == WARMUP_REASON).sum())
        long_days = int((out["signal"] == 1).sum())
        bear = int((out["signal"] == -1).sum())
        flat = len(out) - long_days - bear
        sig_chg = int((out["signal"].diff().fillna(0) != 0).sum())
        pos_chg = int((out["target_position"].diff().fillna(0) != 0).sum())
        tag = " (daily approx, excl.)" if strat.exclude_from_headline else (
            " (variant)" if strat.variant_of else "")
        print(f"{(strat.name + tag):<24.24}{warm:>8}{long_days:>10}{long_days / len(out):>8.1%}"
              f"{long_days / max(1, len(out) - warm):>8.1%}{bear:>9}{flat:>7}{sig_chg:>9}{pos_chg:>9}")
    print("\n% long = long days / all development days; % long* = excluding warm-up days.")
    print("sig chg = days the signal value changed; pos chg = days target_position changed "
          "(entries + exits, long/flat).")
    print("No performance figures are computed in Phase 2.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    """CLI definition."""
    p = argparse.ArgumentParser(description="ONYX MERIDIAN - research & paper-trading system")
    p.add_argument("--config", default=None, help="path to settings.yaml")
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("data", help="Phase 1: download, clean, validate data").set_defaults(func=cmd_data)
    sub.add_parser("signals", help="Phase 2: signal counts on the development split only"
                   ).set_defaults(func=cmd_signals)
    return p


def main(argv: list[str] | None = None) -> int:
    """Entry point."""
    args = build_parser().parse_args(argv)
    print(f"ONYX MERIDIAN - {DISCLAIMER}\n")
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
