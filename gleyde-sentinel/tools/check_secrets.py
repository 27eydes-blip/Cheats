"""CI secrets gate: fail on any detect-secrets hit that is not in the reviewed baseline.

``detect-secrets-hook`` rewrites the baseline when line numbers move, which makes a CI check
flaky. This compares (file, secret hash) pairs only, so moving a reviewed false positive is fine
but any new finding, or a known one in a new file, fails the job.
"""

from __future__ import annotations

import json
import subprocess  # nosec B404 - fixed argv, no shell
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASELINE = ROOT / ".secrets.baseline"


def pairs(results: dict) -> set[tuple[str, str]]:
    return {(f, s["hashed_secret"]) for f, items in results.items() for s in items}


def main() -> int:
    files = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True,  # nosec B603 B607
                           check=True).stdout.split()
    files = [f for f in files if f != ".secrets.baseline"]
    out = subprocess.run([sys.executable, "-m", "detect_secrets", "scan", *files], cwd=ROOT,  # nosec B603
                         capture_output=True, text=True, check=True).stdout
    found = json.loads(out)["results"]
    base = json.loads(BASELINE.read_text())["results"]
    unreviewed = {(f, h) for f, items in base.items() for s in items if s.get("is_secret") is not False
                  for h in [s["hashed_secret"]]}
    new = pairs(found) - (pairs(base) - unreviewed)
    for f, h in sorted(new):
        lines = [s["line_number"] for s in found.get(f, []) if s["hashed_secret"] == h]
        print(f"possible secret: {f}:{lines} (not in the reviewed baseline)")
    if new:
        print("Remove the secret, or if it is a false positive, regenerate .secrets.baseline and review it.")
        return 1
    print(f"secrets scan: {sum(len(v) for v in found.values())} hits, all reviewed false positives")
    return 0


if __name__ == "__main__":
    sys.exit(main())
