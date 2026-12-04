"""Rule pruning by file type (built at promote time, used at scan time).

The promoted ruleset is recompiled into ``groups/<group>.yarc``:

* ``any``: rules that could match any file;
* ``pe``, ``elf``, ``macho``, ``ole``, ``pdf``, ``zip``, ``rtf``: rules whose
  condition requires that magic at offset 0 (see ``split.gate_group``).

A file runs ``any`` plus the one group its first bytes select
(``split.group_of_data``), so e.g. the ~12k PE-only rules never run on a text
file. This is lossless by construction: a rule is only moved out of ``any``
when it provably cannot match a file without that magic, and a chunk that does
not compile on its own (cross-rule references, global rules) keeps its whole
file in ``any``.

Rules the false-positive gate disabled are left out when the file still
compiles without them (they are filtered at match time either way).
"""

from __future__ import annotations

import json
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Callable

from sentinel.ruleset.split import GROUPS, RuleText, gate_group, split_rules

ANY = "any"
GROUPS_FILE = "groups.json"


def _compiles(yara: Any, text: str, externals: dict[str, str]) -> bool:
    try:
        yara.compile(source=text, externals=externals, includes=False)
        return True
    except yara.Error:
        return False


def _chunk(header: str, support: list[RuleText], rules: list[RuleText]) -> str:
    return "\n\n".join([header] + [r.text for r in support] + [r.text for r in rules]) + "\n"


def build_groups(directory: Path, disabled_ids: set[str] | None = None,
                 log: Callable[[str], None] = lambda m: None) -> dict[str, Any]:
    """Write ``groups/*.yarc`` and ``groups.json`` into a ruleset directory."""
    from sentinel.ruleset.sync import EXTERNALS, _namespace
    from sentinel.scanner.yara_rules import yara

    if yara is None:
        raise RuntimeError("yara-python is not installed")
    directory = Path(directory)
    t0 = time.perf_counter()
    index = json.loads((directory / "rules_index.json").read_text(encoding="utf-8"))
    disabled_ids = disabled_ids or set()
    drop = {(r["namespace"], r["rule"]) for r in index if r["id"] in disabled_ids}

    sources: dict[str, dict[str, str]] = defaultdict(dict)  # group -> namespace -> text
    counts: Counter[str] = Counter()
    fallback_files: list[str] = []
    dropped = 0
    rules_root = directory / "rules"
    for f in sorted(rules_root.rglob("*")):
        if not f.is_file():
            continue
        rel = f.relative_to(rules_root).as_posix()
        source, _, inner = rel.partition("/")
        ns = _namespace(source, inner)
        text = f.read_text(encoding="utf-8", errors="replace")
        try:
            header, rules = split_rules(text)
        except ValueError:
            rules, header = [], ""
        public = [r for r in rules if not r.private and not r.global_]
        if not rules or any(r.global_ for r in rules):
            sources[ANY][ns] = text
            counts[ANY] += len(public)
            continue
        support = [r for r in rules if r.private]
        kept = [r for r in public if (ns, r.name) not in drop]
        if len(kept) < len(public) and not _compiles(yara, _chunk(header, support, kept), EXTERNALS):
            kept = public  # something references a disabled rule: keep it compiled, filter at match time
        dropped += len(public) - len(kept)
        by_group: dict[str, list[RuleText]] = defaultdict(list)
        for r in kept:
            by_group[gate_group(r.condition) or ANY].append(r)
        chunks = {g: _chunk(header, support, rs) for g, rs in by_group.items()}
        if not all(_compiles(yara, c, EXTERNALS) for c in chunks.values()):
            fallback_files.append(rel)
            dropped -= len(public) - len(kept)
            chunks = {ANY: text}
            by_group = {ANY: public}
        for g, c in chunks.items():
            sources[g][ns] = c
            counts[g] += len(by_group[g])

    out = directory / "groups"
    out.mkdir(exist_ok=True)
    for old in out.glob("*.yarc"):
        old.unlink()
    files: dict[str, str] = {}
    for g in (ANY, *GROUPS):
        if not sources.get(g):
            continue
        rules_obj = yara.compile(sources=sources[g], externals=EXTERNALS, includes=False)
        rules_obj.save(str(out / f"{g}.yarc"))
        files[g] = f"groups/{g}.yarc"
    info = {"groups": files, "rules_per_group": dict(counts), "disabled_rules_left_out": dropped,
            "files_kept_whole_in_any": fallback_files, "seconds": round(time.perf_counter() - t0, 2)}
    (directory / GROUPS_FILE).write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    log(f"type groups: {dict(counts)}; {dropped} disabled rule(s) left out; "
        f"{len(fallback_files)} file(s) kept whole")
    return info
