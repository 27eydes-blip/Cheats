"""Clean corpus for the false-positive gate.

The corpus is files that are known benign because the operating system, the
package manager or Sentinel itself put them there: system binaries and
libraries, Python site-packages, global node_modules, and Sentinel's own source.
Nothing is downloaded, and nothing is executed: files are only read.

Large roots are sampled deterministically (by a hash of the path), so the same
machine gives the same corpus on every run and results can be compared.
"""

from __future__ import annotations

import hashlib
import os
import stat
import sys
import sysconfig
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator

SYSTEM = "system"
PACKAGES = "packages"
PROJECT = "project"

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent  # .../gleyde-sentinel
# Rule text matches its own rules by design; these are never part of the corpus.
PROJECT_EXCLUDE = {".git", ".sentinel", "__pycache__", ".pytest_cache", "test_data",
                   "build", "dist", ".venv", "venv", "node_modules"}
PROJECT_EXCLUDE_PATHS = {Path("sentinel") / "rules"}


@dataclass(frozen=True)
class CorpusRoot:
    path: Path
    kind: str  # system | packages | project


def _site_packages() -> list[Path]:
    out = []
    for key in ("purelib", "platlib"):
        p = sysconfig.get_paths().get(key)
        if p:
            out.append(Path(p))
    try:
        import site
        out += [Path(p) for p in site.getsitepackages()]
    except Exception:  # nosec B110 - site-packages lookup is optional
        pass
    return out


def default_roots(include_project: bool = True) -> list[CorpusRoot]:
    roots: list[CorpusRoot] = []
    if sys.platform.startswith("win"):
        sysroot = Path(os.environ.get("SystemRoot", r"C:\Windows"))
        roots += [CorpusRoot(sysroot / "System32", SYSTEM)]
        for var in ("ProgramFiles", "ProgramFiles(x86)"):
            if os.environ.get(var):
                roots.append(CorpusRoot(Path(os.environ[var]), SYSTEM))
    elif sys.platform == "darwin":
        roots += [CorpusRoot(Path(p), SYSTEM) for p in
                  ("/bin", "/sbin", "/usr/bin", "/usr/sbin", "/usr/lib", "/usr/libexec",
                   "/System/Library/Frameworks", "/System/Applications")]
    else:
        roots += [CorpusRoot(Path(p), SYSTEM) for p in
                  ("/usr/bin", "/usr/sbin", "/bin", "/sbin", "/usr/lib", "/usr/libexec")]
    roots += [CorpusRoot(p, PACKAGES) for p in _site_packages()]
    for nm in ("/usr/lib/node_modules", "/usr/local/lib/node_modules", "/opt/homebrew/lib/node_modules"):
        roots.append(CorpusRoot(Path(nm), PACKAGES))
    if include_project:
        roots.append(CorpusRoot(PROJECT_ROOT, PROJECT))
    return dedupe(roots)


def dedupe(roots: list[CorpusRoot]) -> list[CorpusRoot]:
    """Drop missing roots, resolve symlinks (/bin -> /usr/bin) and nested duplicates."""
    seen: dict[str, CorpusRoot] = {}
    for r in roots:
        try:
            real = r.path.resolve(strict=True)
        except OSError:
            continue
        if not real.is_dir():
            continue
        seen.setdefault(str(real), CorpusRoot(real, r.kind))
    keys = sorted(seen)
    out = []
    for k in keys:
        # The project root is kept even when it sits under a packages root.
        parent = next((p for p in keys if p != k and k.startswith(p.rstrip(os.sep) + os.sep)), None)
        if parent is not None and seen[k].kind != PROJECT and seen[parent].kind == seen[k].kind:
            continue
        out.append(seen[k])
    return out


def roots_from_config(paths: list[str], include_project: bool) -> list[CorpusRoot]:
    if not paths:
        return default_roots(include_project)
    roots = []
    for entry in paths:
        kind, _, p = entry.partition(":") if entry.split(":", 1)[0] in (SYSTEM, PACKAGES, PROJECT) else ("", "", entry)
        roots.append(CorpusRoot(Path(p).expanduser(), kind or SYSTEM))
    if include_project:
        roots.append(CorpusRoot(PROJECT_ROOT, PROJECT))
    return dedupe(roots)


def _rank(path: str) -> str:
    return hashlib.sha1(path.encode("utf-8", "surrogateescape"), usedforsecurity=False).hexdigest()  # a cache file name


def iter_root(root: CorpusRoot, max_files: int, max_size: int,
              exclude: list[Path] = ()) -> Iterator[Path]:
    """Regular files under ``root`` (no symlinks, nothing above ``max_size``),
    at most ``max_files``, chosen by path hash so the sample spreads over the tree."""
    excl = {str(p.resolve()) for p in exclude if p.exists()}
    excl_ids = set()  # the same folders by identity, whatever name they are reached by (macOS firmlinks)
    for p in exclude:
        try:
            st = os.stat(p)
            excl_ids.add((st.st_dev, st.st_ino))
        except OSError:
            pass
    other_roots_skip = PROJECT_EXCLUDE if root.kind == PROJECT else {"__pycache__"}
    found: list[tuple[str, Path]] = []
    dev = None
    try:
        dev = os.stat(root.path).st_dev
    except OSError:
        return
    for cur, dirs, files in os.walk(root.path, followlinks=False):
        curp = Path(cur)
        keep = []
        for d in dirs:
            full = curp / d
            if d in other_roots_skip or str(full) in excl:
                continue
            if root.kind == PROJECT and full.relative_to(root.path) in PROJECT_EXCLUDE_PATHS:
                continue
            try:
                st = os.lstat(full)
                if st.st_dev != dev or (st.st_dev, st.st_ino) in excl_ids:  # stay on one filesystem
                    continue
            except OSError:
                continue
            keep.append(d)
        dirs[:] = sorted(keep)
        for name in files:
            full = curp / name
            try:
                st = os.lstat(full)
            except OSError:
                continue
            if not stat.S_ISREG(st.st_mode) or st.st_size == 0 or st.st_size > max_size:
                continue
            found.append((_rank(str(full)), full))
    found.sort()
    for _, p in found[:max_files]:
        yield p


def iter_corpus(roots: list[CorpusRoot], max_files_per_root: int, max_size: int,
                exclude: list[Path] = ()) -> Iterator[tuple[Path, CorpusRoot]]:
    for r in roots:
        for p in iter_root(r, max_files_per_root, max_size, exclude):
            yield p, r
