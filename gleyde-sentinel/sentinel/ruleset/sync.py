"""`sentinel rules sync`: fetch pinned community YARA rulesets into a staging set.

Safety and licensing:
* Only rule text is fetched. Each source is a partial, sparse git checkout of
  ``*.yar``/``*.yara`` files and the licence file at a pinned commit; no other
  file in those repositories (sample e-mails, scripts, docs) is ever checked out,
  and nothing from them is executed. Git hooks are disabled for the checkout.
* The pinned commit and the SHA-256 of the licence file are recorded in a
  lockfile. If the licence text at the pinned commit differs from the lockfile,
  the source is refused until a person re-reviews it (``--update``).
* Sources are classified by licence. Licences that are unclear or restrict
  commercial use (GPL, Elastic License 2.0, CC BY-NC, unknown) are only synced
  when listed in ``[rules] sources``. Inside a permissive source, rule files that
  carry their own restrictive ``license`` meta are excluded the same way.
* Synced rules land in ``<data_dir>/rulesets/staging``. They are never used for
  scanning until ``sentinel rules promote`` accepts them after the
  false-positive gate (``sentinel rules fpcheck``).

Every rule file is compiled on its own, with the external variables community
rules expect (filename, filepath, extension, filetype, owner) declared. Files
that fail go to ``<data_dir>/rulesets/broken/<source>/`` together with the
compiler error; the rest of the source is unaffected.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess  # nosec B404 - git is run with a fixed argv, never a shell
import tempfile
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable

from sentinel.config import Config
from sentinel.scanner.yara_rules import yara

BUNDLED_LOCK = Path(__file__).resolve().parent.parent / "rules" / "sources.lock.json"
LOCK_VERSION = 1
MAX_RULE_FILE = 5 * 1024 * 1024
# External variables used by LOKI/THOR-style community rules. Declared with
# neutral defaults at compile time; real values are passed at scan time.
EXTERNALS: dict[str, Any] = {"filename": "", "filepath": "", "extension": "", "filetype": "", "owner": ""}

# ---- licences ------------------------------------------------------------------------
OK = "commercial-ok"
RESTRICTED = "restricted"  # unclear, copyleft or non-commercial: opt-in only

LICENSE_POLICY = {
    "MIT": OK, "Apache-2.0": OK, "BSD": OK, "DRL-1.1": OK, "OGL-UK-3.0": OK, "CC-BY-4.0": OK,
    "GPL": RESTRICTED, "Elastic-2.0": RESTRICTED, "CC-BY-NC": RESTRICTED, "unknown": RESTRICTED,
}
LICENSE_NOTES = {
    "DRL-1.1": "Detection Rule License 1.1: commercial use allowed; keep the rule author in match output "
               "and credit the source when sharing rules.",
    "MIT": "MIT: commercial use allowed; keep the copyright notice when redistributing.",
    "GPL": "GPL: copyleft. Using rules internally is fine, but shipping them to clients puts obligations on "
           "Gleyde. Opt-in only.",
    "Elastic-2.0": "Elastic License 2.0: may not be provided to third parties as a hosted or managed service. "
                   "Opt-in only; get legal review before using it in a Gleyde service.",
    "CC-BY-NC": "Creative Commons Non-Commercial: no commercial use. Opt-in only.",
    "unknown": "Licence not recognised. Opt-in only.",
    "CC-BY-4.0": "Creative Commons Attribution 4.0: commercial use allowed with attribution.",
    "OGL-UK-3.0": "UK Open Government Licence v3: commercial use allowed with attribution.",
    "BSD": "BSD: commercial use allowed; keep the copyright notice.",
    "Apache-2.0": "Apache 2.0: commercial use allowed; keep notices.",
}


def detect_license(text: str) -> str:
    t = " ".join(text.split()).lower()
    if ("detection rule license" in t and "1.1" in t) or "sigmahq/detection-rule-license" in t:
        return "DRL-1.1"
    if re.search(r"elastic[ -]license[ -]v?2", t):
        return "Elastic-2.0"
    # GPL first: its own text mentions "noncommercial distribution".
    if "gnu general public license" in t or "gpl-2" in t or "gpl-3" in t or "/capev2/blob/master/license" in t:
        return "GPL"
    if "creativecommons.org/licenses/by-nc" in t or "noncommercial" in t or "non-commercial" in t:
        return "CC-BY-NC"
    if "apache license" in t and "2.0" in t:
        return "Apache-2.0"
    if "permission is hereby granted, free of charge" in t or t.strip() in ("mit", "mit license"):
        return "MIT"
    if re.search(r"\bcc by 4\.0\b", t) or "creativecommons.org/licenses/by/4.0" in t:
        return "CC-BY-4.0"
    if "redistribution and use in source and binary forms" in t or re.search(r"\bbsd[ -][23]-clause\b", t):
        return "BSD"
    if "open-government-licence" in t:
        return "OGL-UK-3.0"
    return "unknown"


_LICENSE_META = re.compile(r'(?<![$\w])license\s*=\s*"([^"]*)"', re.IGNORECASE)  # not $license1 strings


def rule_file_licenses(text: str) -> set[str]:
    """Licences named in a rule file's own ``license = "..."`` meta fields."""
    return {detect_license(m) for m in _LICENSE_META.findall(text)}


# ---- lockfile ------------------------------------------------------------------------
@dataclass
class Source:
    name: str
    repo: str
    commit: str
    paths: list[str]
    license: str
    license_file: str
    license_sha256: str
    exclude: list[str] = field(default_factory=list)  # glob patterns (relative paths)
    homepage: str = ""
    reviewed_at: str = ""

    @property
    def policy(self) -> str:
        return LICENSE_POLICY.get(self.license, RESTRICTED)


class SyncError(Exception):
    pass


def lock_path(cfg: Config) -> Path:
    if cfg.rules.lockfile:
        return Path(cfg.rules.lockfile)
    local = cfg.rulesets_dir / "sources.lock.json"
    return local if local.is_file() else BUNDLED_LOCK


def load_lock(path: Path) -> dict[str, Source]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if data.get("version") != LOCK_VERSION:
        raise SyncError(f"{path}: unsupported lockfile version {data.get('version')}")
    out = {}
    for name, s in data["sources"].items():
        if not re.fullmatch(r"[0-9a-f]{40}", s.get("commit", "")):
            raise SyncError(f"{path}: source {name} is not pinned to a full commit hash")
        out[name] = Source(name=name, **s)
    return out


def write_lock(path: Path, sources: dict[str, Source]) -> None:
    payload = {"version": LOCK_VERSION,
               "sources": {n: {k: v for k, v in asdict(s).items() if k != "name"} for n, s in sources.items()}}
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


# ---- git -----------------------------------------------------------------------------
Runner = Callable[[list[str], Path | None, float], str]


def _git(args: list[str], cwd: Path | None, timeout: float) -> str:
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1"}
    cmd = ["git", "-c", "core.hooksPath=/dev/null", "-c", "protocol.file.allow=always",
           "-c", "advice.detachedHead=false", *args]
    try:
        proc = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, timeout=timeout)  # nosec B603 - argv list, no shell; hooks disabled via core.hooksPath
    except FileNotFoundError as exc:
        raise SyncError("git is not installed") from exc
    except subprocess.TimeoutExpired as exc:
        raise SyncError(f"git {args[0]} timed out after {timeout:g}s") from exc
    if proc.returncode != 0:
        raise SyncError(f"git {' '.join(args[:2])} failed: {(proc.stderr or proc.stdout).strip()[-400:]}")
    return proc.stdout


def remote_head(repo: str, timeout: float, git: Runner = _git) -> str:
    out = git(["ls-remote", repo, "HEAD"], None, timeout).split()
    if not out or not re.fullmatch(r"[0-9a-f]{40}", out[0]):
        raise SyncError(f"could not read HEAD of {repo}")
    return out[0]


def sparse_patterns(src: Source) -> list[str]:
    pats = [f"/{src.license_file}"]
    for p in src.paths:
        base = "/" + p.strip("/") if p.strip("/") else ""
        pats += [f"{base}/**/*.yar", f"{base}/**/*.yara"]
    return pats


def fetch(src: Source, dest: Path, commit: str, timeout: float, git: Runner = _git) -> Path:
    """Sparse checkout of ``commit`` into ``dest`` (rule files and the licence only)."""
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    git(["init", "-q"], dest, timeout)
    git(["remote", "add", "origin", src.repo], dest, timeout)
    git(["sparse-checkout", "set", "--no-cone", *sparse_patterns(src)], dest, timeout)
    try:
        git(["fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", commit], dest, timeout)
    except SyncError:  # servers without partial-clone support: full blobs, still sparse on disk
        git(["fetch", "-q", "--depth", "1", "origin", commit], dest, timeout)
    git(["checkout", "-q", "--detach", "FETCH_HEAD"], dest, timeout)
    head = git(["rev-parse", "HEAD"], dest, timeout).strip()
    if head != commit:
        raise SyncError(f"{src.name}: checked out {head}, expected pinned {commit}")
    return dest


# ---- compile -------------------------------------------------------------------------
def _namespace(source: str, rel: str) -> str:
    return re.sub(r"[^0-9A-Za-z_]", "_", f"{source}__{rel}")


def _excluded(rel: str, patterns: list[str]) -> bool:
    from fnmatch import fnmatch
    return any(fnmatch(rel, p) for p in patterns)


@dataclass
class SourceReport:
    name: str
    commit: str
    license: str
    policy: str
    files_total: int = 0
    files_compiled: int = 0
    files_broken: int = 0
    files_license_excluded: int = 0
    files_excluded: int = 0
    rules: int = 0
    excluded_by_license: list[str] = field(default_factory=list)
    status: str = "ok"  # ok | skipped | failed
    message: str = ""


def compile_source(src: Source, checkout: Path, staging: Path, broken: Path,
                   allow_restricted_files: bool) -> tuple[SourceReport, list[dict[str, Any]]]:
    rep = SourceReport(src.name, src.commit, src.license, src.policy)
    index: list[dict[str, Any]] = []
    files: list[Path] = []
    for p in src.paths:
        base = checkout / p.strip("/")
        if base.is_dir():
            files += sorted(f for f in base.rglob("*") if f.suffix.lower() in (".yar", ".yara") and f.is_file()
                            and not f.is_symlink())
    for f in files:
        rel = f.relative_to(checkout).as_posix()
        if _excluded(rel, src.exclude):
            rep.files_excluded += 1
            continue
        rep.files_total += 1
        if f.stat().st_size > MAX_RULE_FILE:
            _quarantine_broken(f, broken / src.name / rel, f"rule file larger than {MAX_RULE_FILE} bytes")
            rep.files_broken += 1
            continue
        text = f.read_text(encoding="utf-8", errors="replace")
        # A file's own licence meta only matters when it is more restrictive than what the
        # operator already accepted for the whole source.
        restricted = sorted(lic for lic in rule_file_licenses(text)
                            if LICENSE_POLICY.get(lic) != OK and lic != src.license)
        if restricted and not allow_restricted_files:
            rep.files_license_excluded += 1
            rep.excluded_by_license.append(f"{rel} ({', '.join(restricted)})")
            continue
        try:
            compiled = yara.compile(filepath=str(f), externals=EXTERNALS, includes=False)
        except yara.Error as exc:
            _quarantine_broken(f, broken / src.name / rel, str(exc).replace(str(checkout) + os.sep, ""))
            rep.files_broken += 1
            continue
        target = staging / "rules" / src.name / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, target)
        rep.files_compiled += 1
        ns = _namespace(src.name, rel)
        for rule in compiled:
            if rule.is_private:
                continue
            rep.rules += 1
            index.append({"id": f"{src.name}/{rel}:{rule.identifier}", "source": src.name, "file": rel,
                          "namespace": ns, "rule": rule.identifier, "tags": list(rule.tags),
                          "meta": _meta(rule.meta)})
    return rep, index


def _meta(meta: dict[str, Any]) -> dict[str, Any]:
    keep = ("description", "author", "reference", "score", "severity", "threat_name", "category",
            "malware", "malware_type", "malware_family", "family", "tier", "os", "license", "date")
    return {k: (v[:300] if isinstance(v, str) else v) for k, v in meta.items() if k in keep}


def _quarantine_broken(src: Path, dest: Path, error: str) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dest)
    dest.with_name(dest.name + ".error.txt").write_text(error + "\n", encoding="utf-8")


def compile_all(staging: Path, index: list[dict[str, Any]]) -> Path:
    """Compile every staged file into one ruleset (one namespace per file)."""
    filepaths = {}
    for f in sorted((staging / "rules").rglob("*")):
        if f.is_file():
            rel = f.relative_to(staging / "rules").as_posix()
            source, _, inner = rel.partition("/")
            filepaths[_namespace(source, inner)] = str(f)
    out = staging / "compiled.yarc"
    if not filepaths:
        return out
    rules = yara.compile(filepaths=filepaths, externals=EXTERNALS, includes=False)
    rules.save(str(out))
    return out


def ruleset_version(staging: Path) -> str:
    h = hashlib.sha256()
    for f in sorted((staging / "rules").rglob("*")):
        if f.is_file():
            h.update(f.relative_to(staging).as_posix().encode() + b"\0")
            h.update(hashlib.sha256(f.read_bytes()).digest())
    return h.hexdigest()[:16]


# ---- orchestration -------------------------------------------------------------------
@dataclass
class SyncResult:
    staging: Path
    version: str
    reports: list[SourceReport]
    warnings: list[str]


def utcnow() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def sync(cfg: Config, only: list[str] | None = None, update: bool = False,
         git: Runner = _git, log: Callable[[str], None] = lambda m: None) -> SyncResult:
    """Fetch the configured sources at their pinned commits into a fresh staging set.

    ``update`` moves each pin to the source's current HEAD and re-checks its
    licence; the new pins are written to ``<data_dir>/rulesets/sources.lock.json``.
    """
    if yara is None:
        raise SyncError("yara-python is not installed (pip install 'gleyde-sentinel[yara]')")
    lock_file = lock_path(cfg)
    lock = load_lock(lock_file)
    wanted = only or list(cfg.rules.sources)
    unknown = [n for n in wanted if n not in lock]
    if unknown:
        raise SyncError(f"unknown source(s) {', '.join(unknown)}; known: {', '.join(sorted(lock))}")
    rs = cfg.rulesets_dir
    rs.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix=".sync-", dir=rs))
    staging = work / "staging"
    broken = work / "broken"
    (staging / "rules").mkdir(parents=True)
    broken.mkdir()
    reports: list[SourceReport] = []
    warnings: list[str] = []
    index: list[dict[str, Any]] = []
    new_lock = dict(lock)
    try:
        for name in wanted:
            src = lock[name]
            if src.policy != OK:
                warnings.append(f"{name}: licence {src.license} is restricted for commercial use and was "
                                f"synced only because it is listed in [rules] sources. "
                                f"{LICENSE_NOTES.get(src.license, '')}")
            commit = remote_head(src.repo, cfg.rules.git_timeout, git) if update else src.commit
            log(f"{name}: fetching {commit[:12]}")
            try:
                checkout = fetch(src, work / "checkout" / name, commit, cfg.rules.git_timeout, git)
            except SyncError as exc:
                reports.append(SourceReport(name, commit, src.license, src.policy, status="failed",
                                            message=str(exc)))
                continue
            lic_file = checkout / src.license_file
            lic_text = lic_file.read_text(encoding="utf-8", errors="replace") if lic_file.is_file() else ""
            lic_hash = hashlib.sha256(lic_text.encode()).hexdigest()
            detected = detect_license(lic_text)
            if update:
                src = Source(**{**asdict(src), "commit": commit, "license": detected,
                                "license_sha256": lic_hash, "reviewed_at": utcnow()})
                new_lock[name] = src
                if detected != lock[name].license:
                    warnings.append(f"{name}: licence changed from {lock[name].license} to {detected}")
                if src.policy != OK and name not in cfg.rules.sources:
                    reports.append(SourceReport(name, commit, detected, src.policy, status="skipped",
                                                message="licence is now restricted; not synced"))
                    continue
            elif lic_hash != src.license_sha256:
                reports.append(SourceReport(name, commit, src.license, src.policy, status="failed",
                                            message=f"licence file changed at the pinned commit "
                                                    f"(detected: {detected}); refusing until re-reviewed"))
                continue
            rep, idx = compile_source(src, checkout, staging, broken, cfg.rules.allow_restricted_rule_files)
            reports.append(rep)
            index += idx
            log(f"{name}: {rep.files_compiled}/{rep.files_total} files compiled, {rep.files_broken} broken, "
                f"{rep.files_license_excluded} excluded by licence, {rep.rules} rules")
        if not any(r.status == "ok" and r.files_compiled for r in reports):
            raise SyncError("no source produced any usable rule: " +
                            "; ".join(f"{r.name}: {r.message or r.status}" for r in reports))
        compile_all(staging, index)
        version = ruleset_version(staging)
        manifest = {"version": version, "built_at": utcnow(), "lockfile": str(lock_file),
                    "sources": {r.name: asdict(r) for r in reports},
                    "externals": sorted(EXTERNALS), "warnings": warnings, "fpcheck": None}
        (staging / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        (staging / "rules_index.json").write_text(json.dumps(index) + "\n", encoding="utf-8")
        (staging / "SOURCES.md").write_text(sources_markdown(lock if not update else new_lock, reports,
                                                             manifest["built_at"]), encoding="utf-8")
        _replace_dir(staging, rs / "staging")
        _replace_dir(broken, rs / "broken")
        if update:
            write_lock(rs / "sources.lock.json", new_lock)
        return SyncResult(rs / "staging", version, reports, warnings)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _replace_dir(new: Path, target: Path) -> None:
    old = target.with_name(target.name + ".old")
    if old.exists():
        shutil.rmtree(old)
    if target.exists():
        os.replace(target, old)
    os.replace(new, target)
    shutil.rmtree(old, ignore_errors=True)


def sources_markdown(lock: dict[str, Source], reports: list[SourceReport], fetched_at: str) -> str:
    by = {r.name: r for r in reports}
    lines = ["# Community YARA rule sources", "",
             f"Generated by `sentinel rules sync` at {fetched_at}. Rule text is fetched at the pinned commit; "
             "nothing else from these repositories is checked out.", "",
             "| Source | Licence | Commercial use | Default | Commit | Files compiled / total | Broken | "
             "Excluded by per-rule licence | Rules |",
             "|---|---|---|---|---|---|---|---|---|"]
    from sentinel.config import RulesConfig
    defaults = set(RulesConfig().sources)
    for name, s in sorted(lock.items()):
        r = by.get(name)
        stats = (f"{r.files_compiled} / {r.files_total} | {r.files_broken} | {r.files_license_excluded} | {r.rules}"
                 if r and r.status == "ok" else f"not synced ({r.message or r.status if r else 'not selected'}) | | |")
        lines.append(f"| [{name}]({s.homepage or s.repo}) | {s.license} | "
                     f"{'yes' if s.policy == OK else '**no / unclear: opt-in only**'} | "
                     f"{'yes' if name in defaults else 'no'} | `{s.commit[:12]}` | {stats} |")
    lines += ["", "## Licence notes", ""]
    for lic in sorted({s.license for s in lock.values()}):
        lines.append(f"- **{lic}**: {LICENSE_NOTES.get(lic, '')}")
    excluded = [x for r in reports for x in r.excluded_by_license]
    if excluded:
        lines += ["", "## Rule files excluded by their own licence meta", ""]
        lines += [f"- {x}" for x in excluded[:200]]
    return "\n".join(lines) + "\n"
