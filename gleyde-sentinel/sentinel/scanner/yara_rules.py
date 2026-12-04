"""Optional YARA support (``pip install gleyde-sentinel[yara]``).

Rules come from two places:
* the bundled starter rules in ``sentinel/rules/``
* the local rules folder (``<data_dir>/rules`` by default), managed with
  ``sentinel rules update``

Each rule file is compiled on its own first, so one broken file is reported and
skipped instead of disabling every rule. Matching runs on the in-memory sample
of each file (``match(data=...)``): YARA never opens the files itself.
"""

from __future__ import annotations

import io
import os
import shutil
import tempfile
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sentinel.scanner.checks import CONTENT, DECISIVE, Finding

try:  # optional dependency
    import yara  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover - exercised when yara-python is absent
    yara = None

BUNDLED_RULES_DIR = Path(__file__).resolve().parent.parent / "rules"
RULE_SUFFIXES = (".yar", ".yara")
DEFAULT_SCORE = 30
MAX_RULE_FILE = 5 * 1024 * 1024
MAX_DOWNLOAD = 20 * 1024 * 1024


class RulesError(Exception):
    pass


def yara_available() -> bool:
    return yara is not None


def rule_files(directory: Path) -> list[Path]:
    if not directory.is_dir():
        return []
    return sorted(p for p in directory.rglob("*") if p.suffix.lower() in RULE_SUFFIXES and p.is_file())


def _namespace(path: Path, used: set[str]) -> str:
    base = "".join(c if c.isalnum() or c == "_" else "_" for c in path.stem) or "rules"
    ns, i = base, 1
    while ns in used:
        i += 1
        ns = f"{base}_{i}"
    used.add(ns)
    return ns


def check_rule_file(path: Path) -> str | None:
    """Return an error message if ``path`` does not compile, else None."""
    if yara is None:
        return "yara-python is not installed"
    try:
        yara.compile(filepath=str(path))
    except yara.Error as exc:
        return str(exc)
    return None


class CommunitySet:
    """A promoted community ruleset (``<data_dir>/rulesets/active``): compiled rules,
    per-rule metadata, and the rules the false-positive gate disabled."""

    def __init__(self, directory: Path, policy: Any = None) -> None:
        import json

        from sentinel.ruleset.tiers import DISABLED, TierPolicy, classify

        self.dir = Path(directory)
        self.manifest = json.loads((self.dir / "manifest.json").read_text(encoding="utf-8"))
        index = json.loads((self.dir / "rules_index.json").read_text(encoding="utf-8"))
        self.meta = {(r["namespace"], r["rule"]): r for r in index}
        self.disabled = set(json.loads((self.dir / "disabled.json").read_text(encoding="utf-8")))
        self.policy = policy or TierPolicy()
        self.tiers = {key: classify(entry, self.policy.overrides) for key, entry in self.meta.items()}
        self.disabled |= {self.meta[k]["id"] for k, c in self.tiers.items() if c.tier == DISABLED}
        self.rules = yara.load(str(self.dir / "compiled.yarc"))
        self.version = str(self.manifest.get("version", "?"))

    def tier_counts(self) -> dict[str, int]:
        from collections import Counter

        return dict(Counter("disabled" if self.meta[k]["id"] in self.disabled else c.tier
                            for k, c in self.tiers.items()))

    @property
    def enabled_count(self) -> int:
        return len(self.meta) - len(self.disabled & {m["id"] for m in self.meta.values()})


@dataclass
class YaraEngine:
    directories: list[Path]
    timeout: int = 10
    loaded: list[Path] = field(default_factory=list)
    errors: list[tuple[Path, str]] = field(default_factory=list)
    _rules: object | None = None
    community_dir: Path | None = None
    community: CommunitySet | None = None
    policy: Any = None  # sentinel.ruleset.tiers.TierPolicy

    def __post_init__(self) -> None:
        from sentinel.ruleset.tiers import TierPolicy

        self.policy = self.policy or TierPolicy()
        if yara is None:
            return
        if self.community_dir is not None and (Path(self.community_dir) / "manifest.json").is_file():
            try:
                self.community = CommunitySet(Path(self.community_dir), self.policy)
            except (OSError, ValueError, KeyError, yara.Error) as exc:
                self.errors.append((Path(self.community_dir), f"community ruleset not loaded: {exc}"))
        good: dict[str, str] = {}
        used: set[str] = set()
        for d in self.directories:
            for f in rule_files(d):
                err = check_rule_file(f)
                if err:
                    self.errors.append((f, err))
                    continue
                good[_namespace(f, used)] = str(f)
                self.loaded.append(f)
        if good:
            try:
                self._rules = yara.compile(filepaths=good)
            except yara.Error as exc:  # e.g. clashing includes; report and run without YARA
                self.errors.append((Path("<combined>"), str(exc)))
                self.loaded = []

    @property
    def available(self) -> bool:
        return yara is not None

    @property
    def active(self) -> bool:
        return self._rules is not None or self.community is not None

    def status(self) -> str:
        if yara is None:
            return "YARA disabled: yara-python not installed (pip install 'gleyde-sentinel[yara]')"
        msg = f"YARA: {len(self.loaded)} rule file(s) loaded"
        if self.community is not None:
            msg += (f", community ruleset {self.community.version} ({self.community.enabled_count} rules enabled,"
                    f" {len(self.community.disabled)} disabled by the false-positive gate)")
        if self.errors:
            msg += f", {len(self.errors)} skipped with errors"
        return msg

    def match(self, data: bytes, externals: dict[str, str] | None = None) -> list[Finding]:
        from sentinel.ruleset.tiers import calibrate

        return calibrate(self.match_raw(data, externals), self.policy)

    def match_raw(self, data: bytes, externals: dict[str, str] | None = None) -> list[Finding]:
        """Tiered findings before family de-duplication and caps."""
        if not data:
            return []
        out: list[Finding] = []
        if self.community is not None:
            out += self._match_community(data, externals or {})
        if self._rules is None:
            return out
        try:
            matches = self._rules.match(data=data, timeout=self.timeout)  # type: ignore[attr-defined]
        except yara.TimeoutError:
            return out + [Finding("yara_timeout", 0, f"YARA timed out after {self.timeout}s", CONTENT)]
        except yara.Error:
            return out
        return out + self._starter_findings(matches)

    def _starter_findings(self, matches: list[Any]) -> list[Finding]:
        from sentinel.ruleset.tiers import SUSPICIOUS, classify, make_finding

        out: list[Finding] = []
        for m in matches:
            meta = m.meta or {}
            try:
                score = int(meta.get("score", DEFAULT_SCORE))
            except (TypeError, ValueError):
                score = DEFAULT_SCORE
            desc = str(meta.get("description", "")) or "rule matched"
            c = classify({"id": f"sentinel-starter:{m.rule}", "source": "sentinel-starter", "file": "starter.yar",
                          "rule": m.rule, "tags": list(m.tags), "meta": dict(meta)}, self.policy.overrides)
            if c.tier == "disabled":
                continue
            # Bundled rules carry curated scores; keep them (SUSPICIOUS) or use HIGH's points.
            pts = max(0, min(100, score)) if c.tier == SUSPICIOUS else (100 if c.tier == "high" else None)
            out.append(make_finding(m.rule, "sentinel-starter", c.tier, c.family, c.why, desc, self.policy, pts))
        return out

    def _match_community(self, data: bytes, externals: dict[str, str]) -> list[Finding]:
        cs = self.community
        assert cs is not None
        ext = {"filename": "", "filepath": "", "extension": "", "filetype": "", "owner": "", **externals}
        try:
            matches = cs.rules.match(data=data, externals=ext, timeout=self.timeout)
        except yara.TimeoutError:
            return [Finding("yara_timeout", 0, f"community YARA rules timed out after {self.timeout}s", CONTENT)]
        except yara.Error:
            return []
        from sentinel.ruleset.tiers import make_finding

        out: list[Finding] = []
        for m in matches:
            key = (m.namespace, m.rule)
            meta = cs.meta.get(key)
            if meta is None or meta["id"] in cs.disabled:
                continue
            c = cs.tiers[key]
            rmeta = meta.get("meta", {})
            # DRL 1.1: the rule author is kept with every match.
            out.append(make_finding(m.rule, meta["source"], c.tier, c.family, c.why,
                                    str(rmeta.get("description") or "rule matched"), self.policy,
                                    extra={"id": meta["id"], "author": str(rmeta.get("author", ""))[:120],
                                           "reference": str(rmeta.get("reference", ""))[:200]}))
        return out


# ---- ruleset update --------------------------------------------------------
def _collect_from_zip(blob: bytes, dest: Path) -> list[Path]:
    out: list[Path] = []
    with zipfile.ZipFile(io.BytesIO(blob)) as zf:
        for info in zf.infolist():
            name = Path(info.filename).name  # flatten: no zip-slip
            if info.is_dir() or Path(name).suffix.lower() not in RULE_SUFFIXES:
                continue
            if info.file_size > MAX_RULE_FILE:
                raise RulesError(f"{info.filename}: rule file larger than {MAX_RULE_FILE} bytes")
            target = dest / name
            if target.exists():
                target = dest / f"{Path(name).stem}_{len(out)}{Path(name).suffix}"
            target.write_bytes(zf.read(info))
            out.append(target)
    return out


def _download(url: str) -> tuple[bytes, str]:
    import httpx

    if not url.lower().startswith("https://"):
        raise RulesError("rule downloads must use https://")
    with httpx.Client(timeout=30, follow_redirects=True) as client:
        with client.stream("GET", url) as resp:
            if resp.status_code != 200:
                raise RulesError(f"download failed: HTTP {resp.status_code}")
            buf = bytearray()
            for chunk in resp.iter_bytes():
                buf += chunk
                if len(buf) > MAX_DOWNLOAD:
                    raise RulesError(f"download larger than {MAX_DOWNLOAD} bytes")
    name = Path(url.split("?", 1)[0]).name or "rules.yar"
    return bytes(buf), name


def stage_rules(source: str, staging: Path) -> list[Path]:
    """Copy rule files from a directory, a .yar file, a .zip, or an https URL into ``staging``."""
    staging.mkdir(parents=True, exist_ok=True)
    if source.lower().startswith(("http://", "https://")):
        blob, name = _download(source)
        if blob[:4] == b"PK\x03\x04":
            return _collect_from_zip(blob, staging)
        if Path(name).suffix.lower() not in RULE_SUFFIXES:
            name += ".yar"
        (staging / name).write_bytes(blob)
        return [staging / name]
    src = Path(source)
    if src.is_dir():
        files = rule_files(src)
        out = []
        for f in files:
            target = staging / f.name
            if target.exists():
                target = staging / f"{f.stem}_{len(out)}{f.suffix}"
            shutil.copyfile(f, target)
            out.append(target)
        return out
    if src.is_file() and src.suffix.lower() == ".zip":
        return _collect_from_zip(src.read_bytes(), staging)
    if src.is_file() and src.suffix.lower() in RULE_SUFFIXES:
        shutil.copyfile(src, staging / src.name)
        return [staging / src.name]
    raise RulesError(f"not a rules directory, .yar/.yara file, .zip or https URL: {source}")


def update_rules(source: str, rules_dir: Path) -> tuple[list[Path], list[tuple[str, str]]]:
    """Replace the local ruleset with the rules from ``source``.

    Every file must compile; otherwise nothing is installed. The previous set is
    kept in ``<rules_dir>.prev``. Returns (installed files, rejected files).
    """
    if yara is None:
        raise RulesError("yara-python is not installed: rules cannot be validated")
    rules_dir = Path(rules_dir)
    rules_dir.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=".rules-staging-", dir=rules_dir.parent))
    try:
        staged = stage_rules(source, staging)
        if not staged:
            raise RulesError(f"no .yar/.yara files found in {source}")
        rejected = [(p.name, err) for p in staged if (err := check_rule_file(p))]
        if rejected:
            raise RulesError("rejected (nothing installed): " +
                             "; ".join(f"{n}: {e}" for n, e in rejected))
        combined = {f"r{i}": str(p) for i, p in enumerate(staged)}
        try:
            yara.compile(filepaths=combined)
        except yara.Error as exc:
            raise RulesError(f"rules compile individually but not together: {exc}") from exc
        backup = rules_dir.with_name(rules_dir.name + ".prev")
        if backup.exists():
            shutil.rmtree(backup)
        if rules_dir.exists():
            os.replace(rules_dir, backup)
        os.replace(staging, rules_dir)
        return [rules_dir / p.name for p in staged], []
    finally:
        if staging.exists():
            shutil.rmtree(staging, ignore_errors=True)
