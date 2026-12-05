#!/usr/bin/env python3
"""Generate harmless sample files for trying out Gleyde Sentinel.

Usage: python tools/generate_test_data.py [DEST]   (default: ./test_data/samples)

Creates benign files that trip the heuristics (EICAR test string, double
extension, .scr, inert "dropper" .js, random high-entropy bytes, fake ELF
header) plus a blocklist file next to DEST. No real malware is created.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sentinel.testdata import EXPECTED_QUARANTINE, generate  # noqa: E402


def main() -> int:
    dest = Path(sys.argv[1] if len(sys.argv) > 1 else "test_data/samples")
    if dest.exists() and any(dest.iterdir()):
        print(f"error: {dest} exists and is not empty", file=sys.stderr)
        return 1
    out = generate(dest)
    print(f"Generated {len(EXPECTED_QUARANTINE)} sample files in {dest}")
    print(f"Blocklist for blocked_sample.dat: {out['_blocklist']}")
    print("Expected at/above default threshold (70):")
    for name, flagged in EXPECTED_QUARANTINE.items():
        if flagged:
            print(f"  - {name}")
    print(f"\nTry: sentinel scan {dest} --no-quarantine")
    return 0


if __name__ == "__main__":
    sys.exit(main())
