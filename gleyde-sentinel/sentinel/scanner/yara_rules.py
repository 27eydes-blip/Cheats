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


@dataclass
class YaraEngine:
    directories: list[Path]
    timeout: int = 10
    loaded: list[Path] = field(default_factory=list)
    errors: list[tuple[Path, str]] = field(default_factory=list)
    _rules: object | None = None

    def __post_init__(self) -> None:
        if yara is None:
            return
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
        return self._rules is not None

    def status(self) -> str:
        if yara is None:
            return "YARA disabled: yara-python not installed (pip install 'gleyde-sentinel[yara]')"
        msg = f"YARA: {len(self.loaded)} rule file(s) loaded"
        if self.errors:
            msg += f", {len(self.errors)} skipped with errors"
        return msg

    def match(self, data: bytes) -> list[Finding]:
        if self._rules is None or not data:
            return []
        try:
            matches = self._rules.match(data=data, timeout=self.timeout)  # type: ignore[attr-defined]
        except yara.TimeoutError:
            return [Finding("yara_timeout", 0, f"YARA timed out after {self.timeout}s", CONTENT)]
        except yara.Error:
            return []
        out: list[Finding] = []
        for m in matches:
            meta = m.meta or {}
            try:
                score = int(meta.get("score", DEFAULT_SCORE))
            except (TypeError, ValueError):
                score = DEFAULT_SCORE
            category = DECISIVE if str(meta.get("category", "")).lower() == DECISIVE else CONTENT
            desc = str(meta.get("description", "")) or "rule matched"
            out.append(Finding(f"yara:{m.rule}", max(0, min(100, score)),
                               f"YARA {m.rule}: {desc}", category))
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
