"""Record (or compare against) the detection/performance baseline.

    python tools/baseline.py record  [--out baseline.json]
    python tools/baseline.py compare [--baseline baseline.json] [--out comparison.json]

Scans (a) the harmless test fixtures and (b) the clean corpus with the scanner
as currently configured (bundled starter YARA rules plus, when present, the
promoted community ruleset in --data-dir). Nothing is quarantined, nothing is
executed, nothing leaves the machine.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import random
import sys
import tempfile
import time
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sentinel import __version__  # noqa: E402
from sentinel.config import Config  # noqa: E402
from sentinel.ruleset.corpus import iter_corpus, roots_from_config  # noqa: E402
from sentinel.testdata import generate  # noqa: E402

# The two fixtures from the Phase 1.5 review, kept stable for before/after comparison.
REVIEW_FIXTURES = {
    # MZ/PE header followed by random bytes: looks packed, contains no code that could run.
    "setup.exe": lambda: (b"MZ" + b"\x00" * 58 + (64).to_bytes(4, "little") + b"PE\x00\x00"
                          + random.Random(7).randbytes(96 * 1024)),
    "notes.txt.sh": lambda: b"echo hi\n",
}


def build_scanner(cfg: Config, use_cache: bool = False):
    """The scanner exactly as `sentinel scan` would build it (minus quarantine)."""
    try:
        from sentinel.core import build_scanner as core_build
        return core_build(cfg, use_cache=use_cache)
    except ImportError:  # baseline: before Phase 2A
        from sentinel.core import build_yara
        from sentinel.scanner import Scanner
        from sentinel.scanner.checks import Allowlist
        y = build_yara(cfg)
        return Scanner(cfg.scanner, allowlist=Allowlist.load(cfg.allowlist_path),
                       threshold=cfg.quarantine.threshold, yara=y if y and y.active else None)


def matched_rules(res) -> list[str]:
    return sorted({f.check.split(":", 1)[1] for f in res.findings if f.check.startswith("yara:")})


def scan_fixtures(cfg: Config, scanner) -> dict:
    tmp = Path(tempfile.mkdtemp(prefix="gs-baseline-"))
    files = generate(tmp / "samples")
    for name, make in REVIEW_FIXTURES.items():
        p = tmp / "samples" / "review" / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(make())
        files[f"review/{name}"] = p
    from sentinel.scanner.checks import load_blocklist
    scanner.blocklist |= load_blocklist(str(files["_blocklist"]))
    out = {}
    t0 = time.perf_counter()
    for name, path in sorted(files.items()):
        if name.startswith("_"):
            continue
        r = scanner.scan_file(path)
        out[name] = {"score": r.score, "quarantine": r.score >= cfg.quarantine.threshold,
                     "reasons": r.reasons, "yara": matched_rules(r)}
    return {"seconds": round(time.perf_counter() - t0, 4), "files": out}


def scan_corpus(cfg: Config, scanner, max_files: int) -> dict:
    roots = roots_from_config(cfg.rules.corpus_paths, cfg.rules.corpus_include_project)
    paths = list(iter_corpus(roots, max_files, cfg.rules.corpus_max_file_size))
    thr = cfg.quarantine.threshold
    flagged, quarantined, errors, nbytes = 0, 0, 0, 0
    yara_hits: Counter[str] = Counter()
    per_kind: Counter[str] = Counter()
    top = []
    t0 = time.perf_counter()
    if hasattr(scanner, "scan_paths"):  # Phase 2A engine: parallel workers + cache
        results = scanner.scan_paths([p for p, _ in paths])
    else:
        results = [scanner.scan_file(p) for p, _ in paths]
    elapsed = time.perf_counter() - t0
    for (path, root), r in zip(paths, results):
        per_kind[root.kind] += 1
        if r is None:
            continue
        nbytes += r.size
        if r.error:
            errors += 1
        if r.score > 0:
            flagged += 1
            top.append((r.score, str(path), r.reasons[:4]))
        if r.score >= thr:
            quarantined += 1
        yara_hits.update(matched_rules(r))
    top.sort(key=lambda t: (-t[0], t[1]))
    return {
        "roots": [{"path": str(r.path), "kind": r.kind} for r in roots],
        "files": len(paths), "files_by_kind": dict(per_kind), "bytes": nbytes,
        "seconds": round(elapsed, 3),
        "files_per_second": round(len(paths) / elapsed, 1) if elapsed else None,
        "mb_per_second": round(nbytes / elapsed / 1e6, 2) if elapsed else None,
        "flagged_score_gt_0": flagged, "would_quarantine": quarantined, "errors": errors,
        "yara_match_counts": dict(yara_hits.most_common()),
        "top_flagged": [{"score": s, "path": p, "reasons": rs} for s, p, rs in top[:25]],
    }


def run(cfg: Config, max_files: int, use_cache: bool = False) -> dict:
    scanner = build_scanner(cfg, use_cache)
    yara = getattr(scanner, "yara", None)
    corpus = scan_corpus(cfg, scanner, max_files)
    if getattr(scanner, "cache", None) is not None:
        # Second pass over the unchanged corpus: what an incremental rescan costs.
        cache = scanner.cache
        h0, m0 = cache.hits, cache.misses
        again = scan_corpus(cfg, scanner, max_files)
        corpus["second_run"] = {"seconds": again["seconds"], "cache_hits": cache.hits - h0,
                                "cache_misses": cache.misses - m0,
                                "cache_hit_rate": round((cache.hits - h0) / max(1, again["files"]), 4),
                                "would_quarantine": again["would_quarantine"]}
    return {
        "sentinel_version": __version__, "recorded_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "host": {"platform": platform.platform(), "python": platform.python_version(),
                 "cpus": os.cpu_count()},
        "threshold": cfg.quarantine.threshold,
        "ruleset": yara.status() if yara is not None and hasattr(yara, "status") else "no YARA",
        "fixtures": scan_fixtures(cfg, scanner),
        "workers": getattr(scanner, "workers", 0),
        "corpus": corpus,
    }


def compare(base: dict, now: dict) -> dict:
    fx = {}
    for name, b in base["fixtures"]["files"].items():
        n = now["fixtures"]["files"].get(name)
        if n and (n["score"] != b["score"] or n["quarantine"] != b["quarantine"]):
            fx[name] = {"before": b["score"], "after": n["score"],
                        "quarantine_before": b["quarantine"], "quarantine_after": n["quarantine"]}
    bc, nc = base["corpus"], now["corpus"]
    return {
        "fixture_changes": fx,
        "corpus": {k: {"before": bc.get(k), "after": nc.get(k)} for k in
                   ("files", "bytes", "seconds", "files_per_second", "mb_per_second",
                    "flagged_score_gt_0", "would_quarantine", "errors")},
        "slowdown_x": round(nc["seconds"] / bc["seconds"], 2) if bc["seconds"] else None,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["record", "compare"])
    ap.add_argument("--out")
    ap.add_argument("--baseline", default="baseline.json")
    ap.add_argument("--data-dir", help="Sentinel data dir (for a promoted community ruleset)")
    ap.add_argument("--max-files", type=int, default=None, help="corpus files per root")
    ap.add_argument("--cache", action="store_true", help="use the scan cache and time a second (warm) run")
    ap.add_argument("--workers", type=int, help="override [scanner] workers")
    args = ap.parse_args()
    cfg = Config(data_dir=Path(args.data_dir) if args.data_dir else Path(tempfile.mkdtemp(prefix="gs-bl-data-")))
    if args.workers is not None:
        cfg.scanner.workers = args.workers
    result = run(cfg, args.max_files or cfg.rules.corpus_max_files_per_root, args.cache)
    if args.mode == "compare":
        result = {"now": result, "diff": compare(json.loads(Path(args.baseline).read_text()), result)}
    out = Path(args.out or ("baseline.json" if args.mode == "record" else "comparison.json"))
    out.write_text(json.dumps(result, indent=2) + "\n")
    if args.mode == "compare" and "second_run" in result["now"]["corpus"]:
        result["diff"]["second_run"] = result["now"]["corpus"]["second_run"]
    summary = result["diff"] if args.mode == "compare" else {
        k: result["corpus"][k] for k in ("files", "seconds", "flagged_score_gt_0", "would_quarantine")}
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
