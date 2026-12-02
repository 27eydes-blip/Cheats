"""ONYX MERIDIAN - command-line entry point.

Usage:
    python main.py data        # Phase 1: download, clean, validate, log, report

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


def build_parser() -> argparse.ArgumentParser:
    """CLI definition."""
    p = argparse.ArgumentParser(description="ONYX MERIDIAN - research & paper-trading system")
    p.add_argument("--config", default=None, help="path to settings.yaml")
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("data", help="Phase 1: download, clean, validate data").set_defaults(func=cmd_data)
    return p


def main(argv: list[str] | None = None) -> int:
    """Entry point."""
    args = build_parser().parse_args(argv)
    print(f"ONYX MERIDIAN - {DISCLAIMER}\n")
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
