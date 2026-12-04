"""False-positive gate: `sentinel rules fpcheck` and `sentinel rules promote`.

fpcheck runs every staged rule over a clean corpus (files that the OS, the
package manager or Sentinel itself installed, see ``corpus.py``). A rule that
matches more clean files than allowed (default: none) is disabled and recorded
in ``disabled.json`` with the matching paths as evidence. Disabled rules are
filtered out at match time; they stay compiled so other rules that reference
them keep working.

promote copies the staging set to ``active`` only if fpcheck ran on exactly
this staged version, saw enough clean files, and finished. Nothing else can
make a synced rule active.
"""

from __future__ import annotations

import json
import multiprocessing
import os
import shutil
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterable

from sentinel.config import Config
from sentinel.ruleset import corpus as C
from sentinel.scanner.fileio import externals_for, mapped
from sentinel.scanner.yara_rules import yara

MAX_EVIDENCE = 10


class GateError(Exception):
    pass


# ---- paths ---------------------------------------------------------------------------
def staging_dir(cfg: Config) -> Path:
    return cfg.rulesets_dir / "staging"


def active_dir(cfg: Config) -> Path:
    return cfg.rulesets_dir / "active"


def read_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path: Path, data: Any) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


# ---- worker side (runs in child processes) -------------------------------------------
_RULES: Any = None
_TIMEOUT = 30


def _init_worker(compiled: str, timeout: int) -> None:
    global _RULES, _TIMEOUT
    _RULES = yara.load(compiled)
    _TIMEOUT = timeout


def match_file(path: str, max_bytes: int) -> tuple[str, list[tuple[str, str]], str | None]:
    """(path, [(namespace, rule)], error). Reads the file read-only; never executes it."""
    try:
        with mapped(path, max_bytes) as data:
            if not len(data):
                return path, [], None
            hits = _RULES.match(data=data, externals=externals_for(path), timeout=_TIMEOUT)
    except yara.TimeoutError:
        return path, [], "timeout"
    except (OSError, yara.Error) as exc:
        return path, [], f"{type(exc).__name__}: {exc}"
    return path, [(m.namespace, m.rule) for m in hits], None


def _match_batch(paths: list[str], max_bytes: int) -> list[tuple[str, list[tuple[str, str]], str | None]]:
    return [match_file(p, max_bytes) for p in paths]


# ---- fpcheck ---------------------------------------------------------------------------
@dataclass
class FPReport:
    version: str
    ran_at: str
    corpus_roots: list[dict[str, str]]
    corpus_files: int
    corpus_files_by_kind: dict[str, int]
    seconds: float
    rules_tested: int
    rules_disabled: int
    files_with_errors: int
    timeouts: int
    passed: bool
    reason: str
    per_source: dict[str, dict[str, Any]] = field(default_factory=dict)
    noisiest: list[dict[str, Any]] = field(default_factory=list)
    limits: dict[str, Any] = field(default_factory=dict)


def _batches(items: list[str], size: int) -> Iterable[list[str]]:
    for i in range(0, len(items), size):
        yield items[i:i + size]


def fpcheck(cfg: Config, workers: int | None = None, roots: list[C.CorpusRoot] | None = None,
            log: Callable[[str], None] = lambda m: None) -> FPReport:
    if yara is None:
        raise GateError("yara-python is not installed")
    st = staging_dir(cfg)
    manifest = read_json(st / "manifest.json")
    index = read_json(st / "rules_index.json")
    if not manifest or index is None or not (st / "compiled.yarc").is_file():
        raise GateError("nothing staged: run 'sentinel rules sync' first")
    rc = cfg.rules
    roots = roots if roots is not None else C.roots_from_config(rc.corpus_paths, rc.corpus_include_project)
    exclude = [cfg.data_dir, cfg.rules_dir]
    files: list[tuple[Path, C.CorpusRoot]] = list(
        C.iter_corpus(roots, rc.corpus_max_files_per_root, rc.corpus_max_file_size, exclude))
    kind_of = {str(p): r.kind for p, r in files}
    by_ns = {(r["namespace"], r["rule"]): r for r in index}
    workers = workers or max(1, min(os.cpu_count() or 1, 8))
    log(f"fpcheck: {len(index)} rules x {len(files)} clean files, {workers} worker(s)")

    t0 = time.perf_counter()
    hits: dict[str, list[str]] = defaultdict(list)
    hits_kind: dict[str, Counter[str]] = defaultdict(Counter)
    src_files_hit: dict[str, set[str]] = defaultdict(set)
    errors = timeouts = 0
    paths = [str(p) for p, _ in files]
    # spawn, not fork: forking a process that runs threads can deadlock the child.
    with ProcessPoolExecutor(max_workers=workers, initializer=_init_worker,
                             mp_context=multiprocessing.get_context("spawn"),
                             initargs=(str(st / "compiled.yarc"), cfg.scanner.yara_timeout * 3)) as ex:
        futures = [ex.submit(_match_batch, b, rc.corpus_max_file_size) for b in _batches(paths, 64)]
        for n, fut in enumerate(futures, 1):
            for path, matched, err in fut.result():
                if err == "timeout":
                    timeouts += 1
                elif err:
                    errors += 1
                for ns, rule in matched:
                    meta = by_ns.get((ns, rule))
                    if meta is None:
                        continue
                    rid = meta["id"]
                    hits[rid].append(path)
                    hits_kind[rid][kind_of[path]] += 1
                    src_files_hit[meta["source"]].add(path)
            if n % 20 == 0:
                log(f"  {min(n * 64, len(paths))}/{len(paths)} files")
    elapsed = time.perf_counter() - t0

    disabled: dict[str, Any] = {}
    for rid, paths_hit in hits.items():
        k = hits_kind[rid]
        sys_hits = k.get(C.SYSTEM, 0)
        other_hits = sum(v for kk, v in k.items() if kk != C.SYSTEM)
        if sys_hits > rc.fp_max_hits_system or other_hits > rc.fp_max_hits_other:
            meta = next(r for r in index if r["id"] == rid)
            disabled[rid] = {
                "source": meta["source"], "rule": meta["rule"], "file": meta["file"],
                "hits": len(paths_hit), "hits_by_kind": dict(k),
                "evidence": sorted(paths_hit)[:MAX_EVIDENCE],
                "reason": (f"matched {len(paths_hit)} clean file(s) "
                           f"(allowed: {rc.fp_max_hits_system} in system dirs, {rc.fp_max_hits_other} elsewhere)"),
            }

    per_source: dict[str, dict[str, Any]] = {}
    for src in sorted({r["source"] for r in index}):
        tested = sum(1 for r in index if r["source"] == src)
        dis = sum(1 for d in disabled.values() if d["source"] == src)
        per_source[src] = {
            "rules_tested": tested, "rules_disabled": dis,
            "rule_fp_rate": round(dis / tested, 4) if tested else 0.0,
            "clean_files_hit": len(src_files_hit.get(src, ())),
            "file_fp_rate": round(len(src_files_hit.get(src, ())) / len(files), 5) if files else 0.0,
        }
    noisiest = sorted(({"id": rid, "hits": len(p), "hits_by_kind": dict(hits_kind[rid]),
                        "example": sorted(p)[0]} for rid, p in hits.items()),
                      key=lambda d: (-d["hits"], d["id"]))[:20]
    passed, reason = True, "ok"
    if len(files) < rc.fp_min_corpus_files:
        passed, reason = False, (f"corpus too small: {len(files)} files < fp_min_corpus_files "
                                 f"({rc.fp_min_corpus_files}); add [rules] corpus_paths")
    report = FPReport(
        version=manifest["version"], ran_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        corpus_roots=[{"path": str(r.path), "kind": r.kind} for r in roots],
        corpus_files=len(files), corpus_files_by_kind=dict(Counter(r.kind for _, r in files)),
        seconds=round(elapsed, 2), rules_tested=len(index), rules_disabled=len(disabled),
        files_with_errors=errors, timeouts=timeouts, passed=passed, reason=reason,
        per_source=per_source, noisiest=noisiest,
        limits={"fp_max_hits_system": rc.fp_max_hits_system, "fp_max_hits_other": rc.fp_max_hits_other,
                "corpus_max_files_per_root": rc.corpus_max_files_per_root,
                "corpus_max_file_size": rc.corpus_max_file_size},
    )
    write_json(st / "disabled.json", disabled)
    write_json(st / "fpcheck.json", report.__dict__)
    (st / "fpcheck.md").write_text(fp_markdown(report, disabled), encoding="utf-8")
    manifest["fpcheck"] = {"version": report.version, "ran_at": report.ran_at, "passed": passed,
                           "reason": reason, "corpus_files": len(files), "rules_tested": len(index),
                           "rules_disabled": len(disabled)}
    write_json(st / "manifest.json", manifest)
    return report


def fp_markdown(rep: FPReport, disabled: dict[str, Any]) -> str:
    lines = [f"# False-positive check — ruleset {rep.version}", "",
             f"Ran {rep.ran_at}: {rep.rules_tested} rules over {rep.corpus_files} clean files in {rep.seconds}s "
             f"({', '.join(f'{k}: {v}' for k, v in sorted(rep.corpus_files_by_kind.items()))}). "
             f"Read errors: {rep.files_with_errors}, timeouts: {rep.timeouts}.", "",
             f"**Result: {'PASSED' if rep.passed else 'FAILED'}** — {rep.reason}. "
             f"Rules disabled: **{rep.rules_disabled}**.", "",
             "## Per source", "", "Clean files hit = files matched by the source's rules before disabling.", "",
             "| Source | Rules tested | Disabled | Rule FP rate | Clean files hit | File FP rate |",
             "|---|---|---|---|---|---|"]
    for s, v in rep.per_source.items():
        lines.append(f"| {s} | {v['rules_tested']} | {v['rules_disabled']} | {v['rule_fp_rate']:.2%} | "
                     f"{v['clean_files_hit']} | {v['file_fp_rate']:.3%} |")
    lines += ["", "## Top 20 noisiest rules", "", "| Rule | Clean files hit | Example |", "|---|---|---|"]
    lines += [f"| `{n['id']}` | {n['hits']} | `{n['example']}` |" for n in rep.noisiest]
    lines += ["", "## Disabled rules", ""]
    lines += [f"- `{rid}`: {d['reason']}; e.g. `{d['evidence'][0]}`" for rid, d in sorted(disabled.items())]
    return "\n".join(lines) + "\n"


# ---- promote -----------------------------------------------------------------------------
def promote(cfg: Config, log: Callable[[str], None] = lambda m: None) -> dict[str, Any]:
    st = staging_dir(cfg)
    manifest = read_json(st / "manifest.json")
    if not manifest:
        raise GateError("nothing staged: run 'sentinel rules sync' first")
    fp = manifest.get("fpcheck")
    if not fp:
        raise GateError("the staged ruleset has not been through 'sentinel rules fpcheck'")
    if fp.get("version") != manifest["version"]:
        raise GateError("the false-positive check was run on a different staged version; run fpcheck again")
    if not fp.get("passed"):
        raise GateError(f"the false-positive check did not pass: {fp.get('reason')}")
    if not (st / "disabled.json").is_file():
        raise GateError("disabled.json missing from staging; run fpcheck again")
    act = active_dir(cfg)
    tmp = act.with_name(".active-new")
    if tmp.exists():
        shutil.rmtree(tmp)
    shutil.copytree(st, tmp)
    if cfg.rules.prune_by_type:
        from sentinel.ruleset.groups import build_groups

        build_groups(tmp, set(read_json(st / "disabled.json", {}) or {}), log)
    manifest["promoted_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    write_json(tmp / "manifest.json", manifest)
    prev = act.with_name("active.prev")
    if prev.exists():
        shutil.rmtree(prev)
    if act.exists():
        os.replace(act, prev)
    os.replace(tmp, act)
    return manifest
