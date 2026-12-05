"""False-positive proof on a real, clean operating system (Phase 3D item 2).

Run by CI on fresh GitHub-hosted Linux, Windows and macOS runners:

    python tools/clean_system_fp.py --data-dir <tmp> --out clean-fp-<os>.json [--community] [--root DIR ...]

1. ``--community``: fetch the pinned community rulesets (``rules sync``, read-only git clones from github.com),
   run the existing false-positive gate (``rules fpcheck``) over the system folders, and promote the result,
   so the scan below uses the ACTIVE ruleset exactly as an installed machine would after its first update.
2. Run the starter-rule gate (``rules fpcheck --starter``) over the same folders.
3. Full scan of every file under the system folders with the active ruleset and all heuristics, with
   quarantine OFF (a dry run: nothing is moved). For every file: was anything scored, would it be quarantined.
4. Write a JSON report (numbers, the noisiest checks and rules, every would-be-quarantined file, the rules the
   gates disabled with evidence) and a Markdown summary, and exit 1 if ANY clean system file would be quarantined.

Only reads files. Never runs, uploads or moves anything. Reports carry paths, hashes and rule names, never content.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

ROOT = Path(__file__).resolve().parent.parent.parent  # the source checkout (the repository)
OS = {"linux": "linux", "darwin": "macos", "win32": "windows"}.get(sys.platform, sys.platform)


def default_roots() -> list[str]:
    if OS == "windows":
        roots = [os.environ.get("SystemRoot", r"C:\Windows")]
        roots += [os.environ[v] for v in ("ProgramFiles", "ProgramFiles(x86)") if os.environ.get(v)]
        roots += [p for p in (r"C:\hostedtoolcache", r"C:\tools", r"C:\Strawberry") if Path(p).is_dir()]
    elif OS == "macos":
        roots = ["/System", "/Applications", "/Library", "/usr", "/opt"]
    else:
        roots = ["/usr", "/opt", "/var/lib/dpkg", "/snap"]
    return [r for r in roots if Path(r).is_dir()]


def make_config(data_dir: Path, roots: list[str], per_root: int):
    from sentinel.config import load_config

    data_dir.mkdir(parents=True, exist_ok=True)
    cfg_path = data_dir / "clean-fp.toml"
    corpus = ", ".join(json.dumps(f"system:{r}") for r in roots)
    cfg_path.write_text(
        f"data_dir = {json.dumps(str(data_dir))}\n"
        "[scanner]\ncache = false\n"
        "[quarantine]\nauto_quarantine = false\n"
        f"[rules]\ncorpus_paths = [{corpus}]\ncorpus_include_project = false\n"
        f"corpus_max_files_per_root = {per_root}\n", encoding="utf-8")
    return load_config(cfg_path)


def gates(cfg, community: bool, log) -> dict[str, Any]:
    from sentinel.ruleset import corpus as C
    from sentinel.ruleset.gate import fpcheck, promote, read_json
    from sentinel.ruleset.starter_gate import starter_fpcheck
    from sentinel.ruleset.sync import sync

    out: dict[str, Any] = {}
    roots = C.roots_from_config(cfg.rules.corpus_paths, False)
    cfg.ensure_dirs()
    if community:
        t = time.perf_counter()
        res = sync(cfg, log=log)
        out["community_sync"] = {"version": res.version, "seconds": round(time.perf_counter() - t, 1),
                                 "sources": [{"name": r.name, "status": r.status, "rules": r.rules}
                                             for r in res.reports]}
        rep = fpcheck(cfg, roots=roots, log=log)
        out["community_gate"] = {"version": rep.version, "corpus_files": rep.corpus_files,
                                 "seconds": rep.seconds, "rules_tested": rep.rules_tested,
                                 "rules_disabled": rep.rules_disabled, "passed": rep.passed, "reason": rep.reason,
                                 "noisiest": rep.noisiest[:25]}
        disabled = read_json(cfg.rulesets_dir / "staging" / "disabled.json", {}) or {}
        out["community_disabled"] = disabled
        if rep.passed:
            promote(cfg, log=log)
    st = starter_fpcheck(cfg, roots=roots, log=log)
    out["starter_gate"] = {"rules_tested": st.rules_tested, "corpus_files": st.corpus_files, "seconds": st.seconds,
                           "passed": st.passed, "reason": st.reason}
    out["starter_disabled"] = st.disabled
    return out


def skip_dirs(cfg) -> list[Path]:
    """Never part of "the clean system": this tool's own data folder (rule files and compiled rules match
    themselves), the source checkout (it holds the starter rules and test fixtures), and on macOS the data
    volume /System/Volumes/Data, which holds /Users and, through firmlinks, a second copy of /Applications,
    /Library and /usr/local. The first macOS run walked into all three through that volume and disabled 706
    rules on the evidence of the rule files themselves."""
    out = [cfg.data_dir, ROOT]
    if OS == "macos":
        out.append(Path("/System/Volumes/Data"))
    return out


def _rule_id(f) -> str:
    """The gate's id for a YARA finding: the community id, or sentinel-starter:<rule>."""
    info = f.info or {}
    if info.get("id"):
        return str(info["id"])
    return f"{info.get('source', 'sentinel-starter')}:{info.get('rule', f.check[5:])}"


class _Budget(Exception):
    """Raised from the result callback to stop the scan when the time budget is spent."""


def full_scan(cfg, roots: list[str], max_files: int, log, budget_s: float = 0) -> dict[str, Any]:
    from sentinel.core import build_scanner

    scanner = build_scanner(cfg, use_cache=False)
    threshold = cfg.quarantine.threshold
    n = scored = errors = skipped = 0
    by_check: Counter[str] = Counter()
    by_rule: Counter[str] = Counter()
    examples: dict[str, list[str]] = {}
    score_hist: Counter[str] = Counter()
    would: list[dict[str, Any]] = []
    held: list[tuple[Any, list[Any]]] = []  # (result, findings) of files at or over the threshold
    rule_hits: dict[str, dict[str, Any]] = {}
    t0 = time.perf_counter()
    per_root: dict[str, int] = {}

    stopped = ""

    def on_result(r) -> None:
        nonlocal n, scored, errors, skipped
        n += 1
        if budget_s and n % 1000 == 0 and time.perf_counter() - t0 > budget_s:
            raise _Budget()
        if r.error:
            errors += 1
            return
        if r.skipped:
            skipped += 1
            return
        s = r.score
        if s <= 0:
            return
        scored += 1
        score_hist[f"{(s // 10) * 10:02d}-{(s // 10) * 10 + 9:02d}" if s < 100 else "100"] += 1
        for f in r.findings:
            key = f.check
            by_check[key] += 1
            examples.setdefault(key, [])
            if len(examples[key]) < 5:
                examples[key].append(r.path)
            if f.check.startswith("yara:") and f.info:
                rid = _rule_id(f)
                by_rule[rid] += 1
                h = rule_hits.setdefault(rid, {"rule": str(f.info.get("rule", rid.rsplit(":", 1)[-1])), "hits": 0,
                                               "evidence": [], "reason": ""})
                h["hits"] += 1
                if len(h["evidence"]) < 5:
                    h["evidence"].append(r.path)
        if s >= threshold:
            held.append((r, list(r.findings)))

    for root in roots:
        before = n
        log(f"scanning {root} ...")
        try:
            scanner.scan(Path(root), skip_dirs=skip_dirs(cfg), on_result=on_result)
        except _Budget:
            stopped = f"time budget of {budget_s / 60:.1f} min spent in {root}"
            log(f"  stopping: {stopped}")
            per_root[root] = n - before
            break
        except Exception as exc:  # noqa: BLE001 - a root we cannot scan is reported, not fatal
            log(f"  {root}: {type(exc).__name__}: {exc}")
        per_root[root] = n - before
        log(f"  {root}: {n - before} files ({time.perf_counter() - t0:.0f}s so far, {scored} scored)")
        if max_files and n >= max_files:
            log(f"stopping at {n} files (--max-files)")
            break
    secs = time.perf_counter() - t0
    # The gate over the WHOLE scan: every YARA rule that matched a clean system file is disabled for this
    # platform, with its evidence (the sampled gates above see only part of the system: on the first real
    # Linux run a ShadowBroker string rule they never saw matched pydantic_core, a very common library).
    for h in rule_hits.values():
        h["reason"] = f"matched {h['hits']} clean system file(s) in the full scan"
    before = [{"path": r.path, "sha256": r.sha256, "score": r.score, "reasons": r.reasons} for r, _ in held]
    from sentinel.scanner import checks as K

    for r, found in held:
        r.findings = [f for f in found if not (f.check.startswith("yara:") and f.info and _rule_id(f) in rule_hits)]
        if K.gate_score(r.findings, threshold)[0] >= threshold:
            would.append({"path": r.path, "sha256": r.sha256, "score": r.score, "reasons": r.reasons})
    return {"files_scanned": n, "files_per_root": per_root, "files_with_any_score": scored, "stopped": stopped,
            "would_quarantine_before_gate": len(before), "would_quarantine_before_gate_files": before[:200],
            "disabled_rules": dict(sorted(rule_hits.items())),
            "would_quarantine": len(would), "would_quarantine_files": would[:200], "read_errors": errors,
            "skipped": skipped, "seconds": round(secs, 1), "files_per_second": round(n / secs, 1) if secs else 0,
            "threshold": threshold, "score_histogram": dict(sorted(score_hist.items())),
            "noisiest_checks": [{"check": k, "files": v, "examples": examples.get(k, [])}
                                for k, v in by_check.most_common(25)],
            "noisiest_rules": [{"rule": k, "files": v} for k, v in by_rule.most_common(25)],
            "yara": scanner.yara_status.status() if scanner.yara_status else "YARA off"}


def markdown(rep: dict[str, Any]) -> str:
    s = rep["scan"]
    lines = [f"# Clean-system false-positive check: {rep['platform']}", "",
             f"- OS: {rep['os']}", f"- Roots: {', '.join(rep['roots'])}", f"- {s['yara']}",
             f"- Files scanned: {s['files_scanned']:,} in {s['seconds']:,}s ({s['files_per_second']} files/s)"
             + (f" (partial: {s['stopped']})" if s.get("stopped") else ""),
             f"- Files with any score: {s['files_with_any_score']:,}",
             f"- Files that would be quarantined (threshold {s['threshold']}) before the full-scan gate: "
             f"{s['would_quarantine_before_gate']}; after it: **{s['would_quarantine']}**",
             f"- Rules disabled by the full-scan gate: {len(s['disabled_rules'])}",
             f"- Read errors: {s['read_errors']:,}; skipped (size/type limits): {s['skipped']:,}", ""]
    g = rep.get("gates", {})
    if "community_gate" in g:
        cg = g["community_gate"]
        lines += [f"Community gate: {cg['rules_tested']:,} rules on {cg['corpus_files']:,} files, "
                  f"{cg['rules_disabled']} disabled ({cg['reason']})."]
    if "starter_gate" in g:
        lines += [f"Starter gate: {g['starter_gate']['rules_tested']} rules on {g['starter_gate']['corpus_files']:,}"
                  f" files, {len(g.get('starter_disabled', {}))} disabled.", ""]
    lines += ["| check | files |", "|---|---:|"] + [f"| {c['check']} | {c['files']:,} |" for c in s["noisiest_checks"]]
    if s["noisiest_rules"]:
        lines += ["", "| rule | files |", "|---|---:|"] + [f"| {r['rule']} | {r['files']:,} |"
                                                             for r in s["noisiest_rules"]]
    if s["disabled_rules"]:
        lines += ["", "## Disabled by the full-scan gate (evidence: clean files matched)"]
        lines += [f"- {rid} ({d['hits']} files): {', '.join(d['evidence'][:3])}" for rid, d in s["disabled_rules"].items()]
    if s["would_quarantine_before_gate_files"]:
        lines += ["", "## Over the threshold before the full-scan gate"]
        lines += [f"- {w['score']} {w['path']}: {'; '.join(w['reasons'])}" for w in s["would_quarantine_before_gate_files"]]
    if s["would_quarantine_files"]:
        lines += ["", "## Would be quarantined (FAILURE)"] + [f"- {w['score']} {w['path']}: {'; '.join(w['reasons'])}"
                                                            for w in s["would_quarantine_files"]]
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", required=True)
    ap.add_argument("--root", action="append", help="system folder to check (default: per-OS list)")
    ap.add_argument("--community", action="store_true", help="sync, gate and promote the community rulesets first")
    ap.add_argument("--gate-files-per-root", type=int, default=60000)
    ap.add_argument("--max-files", type=int, default=0, help="stop the full scan after this many files (0: all)")
    ap.add_argument("--budget-minutes", type=float, default=0,
                    help="stop the full scan after this long and report what was covered (0: no limit)")
    ap.add_argument("--out", default="clean-fp.json")
    args = ap.parse_args()

    def log(m: str) -> None:
        print(m, flush=True)

    roots = args.root or default_roots()
    cfg = make_config(Path(args.data_dir).resolve(), roots, args.gate_files_per_root)
    rep: dict[str, Any] = {"platform": OS, "os": platform.platform(), "python": platform.python_version(),
                           "roots": roots}
    t = time.perf_counter()
    rep["gates"] = gates(cfg, args.community, log)
    rep["gates_seconds"] = round(time.perf_counter() - t, 1)
    rep["scan"] = full_scan(cfg, roots, args.max_files, log, args.budget_minutes * 60)
    out = Path(args.out)
    out.write_text(json.dumps(rep, indent=1, default=str), encoding="utf-8")
    out.with_suffix(".md").write_text(markdown(rep), encoding="utf-8")
    print(markdown(rep))
    s = rep["scan"]
    if s["would_quarantine"]:
        print(f"FAIL: {s['would_quarantine']} clean system file(s) would be quarantined", file=sys.stderr)
        return 1
    if s["files_scanned"] < 1000:
        print(f"FAIL: only {s['files_scanned']} files scanned; the check proves nothing", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
