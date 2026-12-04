"""False-positive gate for the bundled starter rules and the local rules folder.

``sentinel rules fpcheck --starter`` runs ``sentinel/rules/*.yar`` and
``<data_dir>/rules/*.yar`` over the same clean corpus as the community gate.
Every rule that matches a clean file is written to
``<data_dir>/rulesets/starter_disabled.json`` with the matching paths as
evidence; the scanner then ignores its matches (the rule stays compiled). Run it
again after fixing a rule, or delete the file, to enable it again.

Runs in-process with a few threads (YARA releases the GIL); the starter set is
a handful of rules, so this takes seconds, not minutes.
"""

from __future__ import annotations

import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from sentinel.config import Config
from sentinel.ruleset import corpus as C
from sentinel.ruleset.gate import MAX_EVIDENCE, GateError, read_json, write_json
from sentinel.scanner.fileio import mapped
from sentinel.scanner.yara_rules import BUNDLED_RULES_DIR, check_rule_file, rule_files, yara

STARTER_SOURCE = "sentinel-starter"


def disabled_path(cfg: Config) -> Path:
    return cfg.rulesets_dir / "starter_disabled.json"


def load_disabled(cfg: Config) -> dict[str, Any]:
    return read_json(disabled_path(cfg), {}) or {}


@dataclass
class StarterReport:
    ran_at: str
    files: list[str]
    rules_tested: int
    corpus_files: int
    seconds: float
    disabled: dict[str, Any] = field(default_factory=dict)
    errors: int = 0
    passed: bool = True
    reason: str = "ok"


def starter_fpcheck(cfg: Config, roots: list[C.CorpusRoot] | None = None, threads: int = 4,
                    log: Callable[[str], None] = lambda m: None) -> StarterReport:
    if yara is None:
        raise GateError("yara-python is not installed")
    files = [f for d in (BUNDLED_RULES_DIR, cfg.rules_dir) for f in rule_files(d) if not check_rule_file(f)]
    if not files:
        raise GateError("no starter or local rule files to check")
    rules = yara.compile(filepaths={f"r{i}": str(f) for i, f in enumerate(files)})
    rule_count = sum(1 for _ in rules)
    rc = cfg.rules
    roots = roots if roots is not None else C.roots_from_config(rc.corpus_paths, rc.corpus_include_project)
    corpus = [str(p) for p, _ in C.iter_corpus(roots, rc.corpus_max_files_per_root, rc.corpus_max_file_size,
                                                [cfg.data_dir, cfg.rules_dir])]
    log(f"starter fpcheck: {rule_count} rules from {len(files)} file(s) x {len(corpus)} clean files")
    hits: dict[str, list[str]] = defaultdict(list)
    errors = 0

    def one(path: str) -> tuple[str, list[str], bool]:
        try:
            with mapped(path, rc.corpus_max_file_size) as data:
                if not len(data):
                    return path, [], False
                return path, [m.rule for m in rules.match(data=data, timeout=cfg.scanner.yara_timeout * 3)], False
        except Exception:
            return path, [], True

    t0 = time.perf_counter()
    with ThreadPoolExecutor(max_workers=max(1, threads)) as ex:
        for path, matched, err in ex.map(one, corpus):
            errors += err
            for rule in matched:
                hits[rule].append(path)
    disabled = {
        f"{STARTER_SOURCE}:{rule}": {"rule": rule, "hits": len(paths), "evidence": sorted(paths)[:MAX_EVIDENCE],
                                     "reason": f"matched {len(paths)} clean file(s)"}
        for rule, paths in sorted(hits.items())
    }
    rep = StarterReport(time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), [str(f) for f in files], rule_count,
                        len(corpus), round(time.perf_counter() - t0, 2), disabled, errors)
    if len(corpus) < rc.fp_min_corpus_files:
        # Too little evidence to trust "no hits": keep the previous list rather than clear it.
        rep.passed, rep.reason = False, (f"corpus too small: {len(corpus)} files < fp_min_corpus_files "
                                         f"({rc.fp_min_corpus_files}); disabled list not changed")
        return rep
    cfg.rulesets_dir.mkdir(parents=True, exist_ok=True)
    write_json(disabled_path(cfg), disabled)
    return rep
