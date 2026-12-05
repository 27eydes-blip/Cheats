"""Write DETECTION_REPORT.md from baseline comparisons and the promoted rulesets.

    python tools/baseline.py compare --data-dir D1 --cache --out default.json
    python tools/baseline.py compare --data-dir D2 --cache --out full.json      (optional)
    python tools/detection_report.py --default default.json --default-data-dir D1 \\
        [--full full.json --full-data-dir D2] [--baseline baseline.json] [--out DETECTION_REPORT.md]

Reads JSON only; scans nothing itself. Every number in the report comes from those files.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sentinel.config import Config  # noqa: E402
from sentinel.ruleset.overview import overview  # noqa: E402

REVIEW = ("review/setup.exe", "review/notes.txt.sh")


def _load(path: str | None) -> dict[str, Any] | None:
    return json.loads(Path(path).read_text()) if path else None


def _ov(data_dir: str | None) -> dict[str, Any] | None:
    if not data_dir:
        return None
    cfg = Config(data_dir=Path(data_dir))
    cfg.rules.sources = []  # the report describes what was promoted, not what a config enables
    return overview(cfg)


def _pct(x: float) -> str:
    return f"{x * 100:.2f}%"


def ruleset_section(title: str, ov: dict[str, Any] | None) -> list[str]:
    if not ov or not ov["active"]:
        return [f"### {title}", "", "No promoted ruleset.", ""]
    a = ov["active"]
    fp = a["fp_report"] or {}
    lines = [f"### {title}", "",
             f"Version `{a['version']}`, synced {a['built_at']}, FP-checked {a['fpcheck'].get('ran_at', '-')}, "
             f"promoted {a['promoted_at']}.", "",
             "| Source | Commit | Licence | Files compiled | Broken | Excluded by licence | Rules | High | "
             "Suspicious | Info | Disabled |", "|---|---|---|---|---|---|---|---|---|---|---|"]
    for src, t in a["tiers"].items():
        s = a["sources"].get(src, {})
        lines.append(f"| {src} | `{str(s.get('commit', ''))[:12]}` | {s.get('license', '?')} | "
                     f"{s.get('files_compiled', '?')} | {s.get('files_broken', '?')} | "
                     f"{s.get('files_license_excluded', '?')} | {sum(t.values())} | {t['high']} | {t['suspicious']} | "
                     f"{t['informational']} | {t['disabled']} |")
    tt = a["tier_totals"]
    lines.append(f"| **total** | | | | | | **{a['rules']}** | {tt['high']} | {tt['suspicious']} | "
                 f"{tt['informational']} | {tt['disabled']} |")
    lines.append("")
    if a["groups"]:
        lines.append("Type groups (rules that only run on files with that magic): "
                     + ", ".join(f"{g} {n:,}" for g, n in a["groups"].items()) + ".")
        lines.append("")
    if fp:
        lines += [f"**False-positive check**: {fp.get('rules_tested')} rules over {fp.get('corpus_files')} clean files "
                  f"({', '.join(f'{k} {v}' for k, v in sorted((fp.get('corpus_files_by_kind') or {}).items()))}) "
                  f"in {fp.get('seconds')} s; read errors {fp.get('files_with_errors')}, timeouts "
                  f"{fp.get('timeouts')}.", "",
                  "\"Clean files hit\" counts files matched by any of the source's rules **before** the gate disabled "
                  "them (with the default limit of 0 hits, every rule that hit a clean file is now disabled).", "",
                  "| Source | Rules tested | Disabled | Rule FP rate | Clean files hit (before gate) | "
                  "File FP rate (before gate) |",
                  "|---|---|---|---|---|---|"]
        for s, v in (fp.get("per_source") or {}).items():
            lines.append(f"| {s} | {v['rules_tested']} | {v['rules_disabled']} | {_pct(v['rule_fp_rate'])} | "
                         f"{v['clean_files_hit']} | {v['file_fp_rate'] * 100:.3f}% |")
        lines.append("")
    lines += [f"**Disabled rules ({len(a['disabled'])})**:", ""]
    if a["disabled"]:
        lines += ["| Rule | Clean files hit | Example evidence |", "|---|---|---|"]
        for d in a["disabled"][:100]:
            ev = (d.get("evidence") or [""])[0]
            lines.append(f"| `{d['id']}` | {d.get('hits', '')} | `{ev}` |")
        if len(a["disabled"]) > 100:
            lines.append(f"| … {len(a['disabled']) - 100} more in disabled.json | | |")
    else:
        lines.append("none")
    lines.append("")
    return lines


def perf_section(base: dict[str, Any], runs: list[tuple[str, dict[str, Any]]]) -> list[str]:
    bc = base["corpus"]
    lines = ["| Configuration | Files | Cold scan | vs baseline | Flagged | Would quarantine | Errors | "
             "Warm rerun | Cache hit rate |", "|---|---|---|---|---|---|---|---|---|",
             f"| Baseline (Phase 1.5 scanner, starter rules, first 1 MB only) | {bc['files']} | {bc['seconds']} s | "
             f"1.00x | {bc['flagged_score_gt_0']} | {bc['would_quarantine']} | {bc['errors']} | - | - |"]
    for label, cmp in runs:
        n = cmp["now"]["corpus"]
        sr = n.get("second_run") or {}
        lines.append(f"| {label} | {n['files']} | {n['seconds']} s | {cmp['diff']['slowdown_x']}x | "
                     f"{n['flagged_score_gt_0']} | {n['would_quarantine']} | {n['errors']} | "
                     f"{sr.get('seconds', '-')} s | {_pct(sr['cache_hit_rate']) if sr else '-'} |")
    return lines + [""]


def fixture_section(base: dict[str, Any], runs: list[tuple[str, dict[str, Any]]]) -> list[str]:
    lines = []
    bf = base["fixtures"]["files"]
    for name in REVIEW:
        b = bf.get(name)
        if not b:
            continue
        lines += [f"**`{name.split('/')[-1]}`**", "", f"- Before ({b['score']}, quarantine {'yes' if b['quarantine'] else 'no'}): "
                  + "; ".join(b["reasons"])]
        for label, cmp in runs:
            n = cmp["now"]["fixtures"]["files"].get(name)
            if n:
                lines.append(f"- After, {label} ({n['score']}, quarantine {'yes' if n['quarantine'] else 'no'}): "
                             + "; ".join(n["reasons"]))
        lines.append("")
    changes = []
    for label, cmp in runs:
        for name, ch in cmp["diff"]["fixture_changes"].items():
            changes.append(f"- {label}: `{name}` {ch['before']} → {ch['after']} "
                           f"(quarantine {ch['quarantine_before']} → {ch['quarantine_after']})")
    lines += ["All other fixture score changes vs baseline:", ""] + (changes or ["- none"]) + [""]
    return lines


def matrix_section() -> list[str]:
    try:
        from tests.test_detection_matrix import DECOYS, POSITIVE
    except Exception as exc:  # pragma: no cover
        return [f"(matrix not importable: {exc})", ""]
    lines = ["| Fixture | Must produce | Quarantine |", "|---|---|---|"]
    for name, (_, expected, q) in sorted(POSITIVE.items()):
        lines.append(f"| `{name}` | {', '.join(f'`{e}`' for e in sorted(expected))} | {'yes' if q else 'no'} |")
    lines += ["", "Decoys that must score ≤ 5 and produce no YARA, type, archive, macro or EICAR finding: "
              + ", ".join(f"`{d}`" for d in sorted(DECOYS)) + ".", ""]
    return lines


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline", default="baseline.json")
    ap.add_argument("--default", required=True)
    ap.add_argument("--default-data-dir")
    ap.add_argument("--full")
    ap.add_argument("--full-data-dir")
    ap.add_argument("--out", default="DETECTION_REPORT.md")
    ap.add_argument("--extra", help="markdown file appended as-is (measurement notes, caveats)")
    args = ap.parse_args()
    base = json.loads(Path(args.baseline).read_text())
    runs = [("default sources (signature-base + ReversingLabs)", _load(args.default))]
    if args.full:
        runs.append(("all four sources (opt-in GPL / Elastic included)", _load(args.full)))
    dov, fov = _ov(args.default_data_dir), _ov(args.full_data_dir)
    host = runs[0][1]["now"]["host"]
    lines = ["# Gleyde Sentinel — Detection report (Phase 2A)", "",
             f"Generated from `tools/baseline.py` comparisons recorded {runs[0][1]['now']['recorded_at']} on "
             f"{host['platform']}, Python {host['python']}, {host['cpus']} CPUs. Baseline recorded "
             f"{base['recorded_at']} with the Phase 1.5 scanner. Clean corpus: system binaries and libraries, "
             "site-packages, Sentinel's own source (see `sentinel/ruleset/corpus.py`). Only EICAR and harmless "
             "synthetic fixtures were used; no malware was downloaded or run.", "",
             "## Rulesets", ""]
    lines += ruleset_section("Default promoted set", dov)
    if fov:
        lines += ruleset_section("All four sources (for comparison; not the default)", fov)
    lines += ["## Scan time, cache and false positives on the clean corpus", ""]
    lines += perf_section(base, runs)
    lines += ["\"Flagged\" = score > 0. \"Would quarantine\" = score ≥ threshold "
              f"({base['threshold']}). Warm rerun = same corpus again with the incremental cache.", "",
              "## Review fixtures: before / after", ""]
    lines += fixture_section(base, runs)
    lines += ["## Detection matrix (tests/test_detection_matrix.py)", "",
              "A synthetic community ruleset (one HIGH, one SUSPICIOUS, one INFORMATIONAL rule and one rule per "
              "file-type route, each gated on that type's magic bytes) is promoted with type groups and run "
              "through the same scanner as `sentinel scan`, in-process, in the worker pool, and without type groups; "
              "all three must agree.", ""]
    lines += matrix_section()
    if args.extra:
        lines += [Path(args.extra).read_text(encoding="utf-8").rstrip(), ""]
    Path(args.out).write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
