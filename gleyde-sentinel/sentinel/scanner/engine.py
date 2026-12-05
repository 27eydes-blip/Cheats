"""Directory walker that hashes and risk-scores files.

Safety:
* Files are opened read-only with ``O_NOFOLLOW | O_NONBLOCK`` and re-checked with
  ``fstat`` after opening, so a symlink or FIFO swapped in after the walk is
  never followed or blocked on. Nothing is ever executed or imported.
* Virtual filesystems (/proc, /sys, /dev and kernel pseudo-fs mounts) are never
  entered, and every file read has a deadline: a read that blocks or crawls is
  abandoned and reported as an error, so scanning ``/`` cannot hang.
* Files above ``max_file_size`` are not read at all.
"""

from __future__ import annotations

import contextlib
import hashlib
import os
import queue
import stat
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from pathlib import PurePosixPath
from typing import Any, Callable, Iterable, Iterator

from sentinel.config import ScannerConfig
from sentinel.scanner import checks
from sentinel.scanner.checks import Finding
from sentinel.scanner import archive, behavior, filetype
from sentinel.scanner.fileio import externals_for, mapped, open_regular

CHUNK = 1024 * 1024
HEAD_BYTES = 64
_OPEN_FLAGS = (
    os.O_RDONLY
    | getattr(os, "O_NONBLOCK", 0)
    | getattr(os, "O_NOFOLLOW", 0)
    | getattr(os, "O_CLOEXEC", 0)
    | getattr(os, "O_BINARY", 0)
    | getattr(os, "O_NOCTTY", 0)
)


class ReadTimeout(OSError):
    pass


@dataclass
class FileResult:
    path: str
    sha256: str
    size: int
    findings: list[Finding] = field(default_factory=list)
    error: str | None = None
    skipped: str | None = None
    note: str | None = None
    head: bytes = field(default=b"", repr=False)
    # Quarantine threshold used by the second-signal gate (101 = no gate).
    threshold: int = field(default=101, repr=False)
    cached: bool = field(default=False, repr=False)
    # Magic-byte type: pe, elf, macho, script, office, pdf, archive, other ("" if not read).
    filetype: str = ""

    def _gate(self) -> tuple[int, str | None]:
        score, cap = checks.gate_score(self.findings, self.threshold)
        if score >= self.threshold and checks.protected_location(self.path):  # only stat when it matters
            score, cap = checks.gate_score(self.findings, self.threshold, protected=True)
        return score, cap

    @property
    def score(self) -> int:
        return self._gate()[0]

    @property
    def yara_matches(self) -> list[dict[str, Any]]:
        """Matched rules with tier, source and the one-line reason, for reports."""
        return [{**{k: v for k, v in (f.info or {}).items()
                    if k in ("rule", "tier", "source", "family", "id", "author", "note")},
                 "points": f.points, "reason": f.reason}
                for f in self.findings if f.check.startswith("yara:") and f.info]

    @property
    def reasons(self) -> list[str]:
        out = [f"[+{f.points}] {f.reason}" for f in sorted(self.findings, key=lambda f: -f.points)]
        cap = self._gate()[1]
        both = checks.independent_signals(self.findings)
        if len(both) >= 2:
            out.append(f"[combined] {len(both)} independent strong signals ({', '.join(both)}): enough to quarantine")
        if cap:
            out.append(f"[cap] {cap}")
        return out


# ---- reading -------------------------------------------------------------
def read_file(path: str | Path, sample_bytes: int, deadline: float | None = None) -> tuple[str, bytes]:
    """Stream a regular file once: full SHA-256 plus its first ``sample_bytes`` bytes.

    Raises OSError if the path is not (or stops being) a regular file, and
    ReadTimeout if ``deadline`` (time.monotonic()) passes between chunks.
    """
    fd = os.open(path, _OPEN_FLAGS)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise OSError(f"not a regular file at open time: {path}")
        h = hashlib.sha256()
        sample = bytearray()
        while True:
            chunk = os.read(fd, CHUNK)
            if not chunk:
                break
            h.update(chunk)
            if len(sample) < sample_bytes:
                sample += chunk[: sample_bytes - len(sample)]
            if deadline is not None and time.monotonic() > deadline:
                raise ReadTimeout(f"read exceeded its time limit: {path}")
        return h.hexdigest(), bytes(sample)
    finally:
        os.close(fd)


def sha256_file(path: str | Path) -> str:
    return read_file(path, 0)[0]


class _ReadWorker:
    """Runs reads on a daemon thread so a read stuck inside the kernel can be abandoned.

    If a job misses its deadline the worker thread is left behind (it is a daemon,
    so it cannot keep the process alive) and a fresh thread takes over.

    The thread exits after IDLE_EXIT seconds without work and is started again on the next read.
    Before this, every scanner kept one thread forever, and the service builds a scanner per scan: the
    soak test (tools/soak.py) saw one leaked thread per scan.
    """

    IDLE_EXIT = 2.0

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: queue.Queue[Any] | None = None

    def _loop(self, jobs: queue.Queue[Any]) -> None:
        while True:
            try:
                fn, box, done = jobs.get(timeout=self.IDLE_EXIT)
            except queue.Empty:
                with self._lock:
                    if jobs.empty():  # nothing slipped in while we decided: retire this thread
                        if self._jobs is jobs:
                            self._jobs = None
                        return
                continue
            try:
                box["result"] = fn()
            except BaseException as exc:  # handed back to the caller
                box["error"] = exc
            done.set()

    def _submit(self, job: Any) -> queue.Queue[Any]:
        with self._lock:
            if self._jobs is None:
                self._jobs = queue.Queue()
                threading.Thread(target=self._loop, args=(self._jobs,), name="sentinel-read", daemon=True).start()
            self._jobs.put(job)
            return self._jobs

    def run(self, fn: Callable[[], Any], timeout: float) -> Any:
        box: dict[str, Any] = {}
        done = threading.Event()
        jobs = self._submit((fn, box, done))
        if not done.wait(timeout):
            with self._lock:
                if self._jobs is jobs:
                    self._jobs = None  # abandon the stuck thread; the next read starts a fresh one
            raise ReadTimeout(f"read blocked for more than {timeout:g}s")
        if "error" in box:
            raise box["error"]
        return box["result"]


# ---- virtual filesystems -------------------------------------------------
def _unescape_mount(path: str) -> str:
    # /proc/mounts escapes space, tab, newline and backslash as octal (\040 ...).
    out, i = [], 0
    while i < len(path):
        if path[i] == "\\" and i + 3 < len(path) and path[i + 1:i + 4].isdigit():
            out.append(chr(int(path[i + 1:i + 4], 8)))
            i += 4
        else:
            out.append(path[i])
            i += 1
    return "".join(out)


def read_mount_table(mounts_file: str = "/proc/mounts") -> dict[str, str]:
    """Mount point -> filesystem type (Linux). Empty on other platforms."""
    table: dict[str, str] = {}
    try:
        with open(mounts_file, "r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                parts = line.split()
                if len(parts) >= 3:
                    table[_unescape_mount(parts[1])] = parts[2]
    except OSError:
        pass
    return table


def _norm(p: str | Path) -> str:
    return os.path.normcase(os.path.abspath(p))


def _is_under(path: str, roots: Iterable[str]) -> str | None:
    for root in roots:
        if path == root or path.startswith(root.rstrip(os.sep) + os.sep):
            return root
    return None


def _dir_id(p: str | Path) -> tuple[int, int] | None:
    try:
        st = os.lstat(p)
    except OSError:
        return None
    return (st.st_dev, st.st_ino) if st.st_ino else None  # some Windows filesystems report no file id


def _dir_ids(paths: Iterable[str]) -> set[tuple[int, int]]:
    return {i for i in (_dir_id(p) for p in paths) if i is not None}


CACHE_SCHEMA = "2a-3"
# Without worker processes YARA gets a bounded in-memory copy instead of a mapping:
# a mapped file truncated mid-scan raises SIGBUS, which must only ever kill a worker.
INPROCESS_YARA_MAX = 64 * 1024 * 1024
POOL_MIN_FILES = 32  # below this, starting worker processes costs more than it saves


def auto_workers(n: int) -> int:
    if n >= 0:
        return n
    return max(1, min(4, os.cpu_count() or 1))


class Scanner:
    def __init__(self, config: ScannerConfig, blocklist: set[str] | None = None,
                 mount_table: dict[str, str] | None = None, allowlist: checks.Allowlist | None = None,
                 threshold: int = 101, yara: Any = None, cache: Any = None, workers: int = 0,
                 in_worker: bool = False) -> None:
        self.config = config
        self.blocklist = blocklist if blocklist is not None else checks.load_blocklist(config.blocklist_path)
        self.allowlist = allowlist or checks.Allowlist()
        self.threshold = threshold
        self.yara = yara  # YaraEngine or None
        self.cache = cache  # ScanCache or None
        self.workers = auto_workers(workers)
        self.in_worker = in_worker
        self.pool_abandoned = 0
        self.pool_error: str | None = None
        if mount_table is None:
            mount_table = read_mount_table() if sys.platform.startswith("linux") else {}
        skip_types = set(config.skip_fs_types)
        self.skip_roots: list[str] = sorted(
            {_norm(p) for p in config.skip_paths}
            | {_norm(mp) for mp, fstype in mount_table.items() if fstype in skip_types and mp != "/"},
            key=len, reverse=True,
        )
        self._worker = None if in_worker else _ReadWorker()
        self.version = self._version()
        if self.cache is not None:
            self.cache.begin(self.version)

    def _version(self) -> str:
        """Engine version for the scan cache: config + rules + tier policy + code."""
        import json
        from dataclasses import asdict

        from sentinel import __version__

        relevant = {k: v for k, v in asdict(self.config).items()
                    if k not in ("workers", "cache", "skip_paths", "skip_fs_types", "exclude_dirs",
                                 "allowlist_path", "blocklist_path")}
        h = hashlib.sha256(json.dumps([CACHE_SCHEMA, __version__, relevant, self.threshold],
                                      sort_keys=True, default=str).encode())
        if self.yara is not None and hasattr(self.yara, "fingerprint"):
            h.update(self.yara.fingerprint().encode())
        return h.hexdigest()[:16]

    # ---- walking -------------------------------------------------------
    def check_target(self, target: Path) -> None:
        hit = _is_under(_norm(target), self.skip_roots)
        if hit:
            raise ValueError(
                f"{target} is inside {hit}, which is skipped (virtual filesystem or scanner.skip_paths)"
            )

    def iter_files(self, target: Path, skip_dirs: Iterable[Path] = ()) -> Iterator[Path]:
        self.check_target(Path(os.path.abspath(target)))
        # Canonical root (the walk below never follows links), so paths match the
        # resolved paths stored for canaries and quarantine records.
        target = Path(os.path.realpath(target))
        self.check_target(target)
        if target.is_file():
            yield target
            return
        skip = set(self.skip_roots) | {_norm(p) for p in skip_dirs}
        # The same folders by identity: a skipped folder reached under another name is still skipped. On macOS
        # /System/Volumes/Data/Users/... IS /Users/... (a firmlink, not a symlink, so realpath does not help);
        # a real clean-system scan of /System walked into Sentinel's own data folder that way and matched YARA
        # rules against the rule files themselves (Phase 3D). Bind mounts on Linux are the same case.
        skip_ids = _dir_ids(skip)
        excluded = set(self.config.exclude_dirs)
        for root, dirs, files in os.walk(target, followlinks=False):
            rootp = Path(root)
            dirs[:] = sorted(
                d for d in dirs
                if d not in excluded and _norm(rootp / d) not in skip
                and not (skip_ids and _dir_id(rootp / d) in skip_ids)
                and not self.allowlist.match_dir(rootp / d)
            )
            for name in sorted(files):
                yield rootp / name

    # ---- per-file: three stages ------------------------------------------------
    def _pre(self, path: Path) -> tuple[os.stat_result | None, FileResult | None, bool]:
        """(stat, early result, regular). Cheap checks that never open the file."""
        try:
            st = os.lstat(path)
        except OSError as exc:
            return None, FileResult(str(path), "", 0, error=f"stat failed: {exc}"), True
        if not stat.S_ISREG(st.st_mode):
            return st, None, False
        trusted = self.allowlist.match_path(path)
        if trusted:
            return st, FileResult(str(path), "", st.st_size, skipped=f"allowlisted ({trusted}); not read"), True
        if st.st_size > self.config.max_file_size:
            return st, FileResult(
                str(path), "", st.st_size,
                skipped=f"larger than max_file_size ({st.st_size} > {self.config.max_file_size} bytes); not read",
            ), True
        return st, None, True

    def content(self, path: str | Path) -> FileResult:
        """Read the file once (hash + sample), run content checks and YARA.

        Runs in a worker process (whole-file YARA over a read-only mapping) or
        in-process (bounded copy). Time-dependent and list-based checks are left to
        ``_post`` so cached results stay valid.
        """
        path = Path(path)
        cfg = self.config
        st = os.lstat(path)
        deadline = time.monotonic() + cfg.read_timeout
        if self.in_worker:
            sha, sample = read_file(path, cfg.sample_bytes, deadline)
        else:
            if self._worker is None:  # an invariant: kept under python -O, unlike assert
                raise RuntimeError("internal invariant failed: self._worker is not None")
            sha, sample = self._worker.run(lambda: read_file(path, cfg.sample_bytes, deadline),
                                           cfg.read_timeout + 1.0)
        ft = filetype.sniff(sample[:4096], path.name)
        found: list[Finding | None] = [
            checks.check_eicar(sample),
            checks.check_entropy(sample, st.st_size, cfg.entropy_threshold, cfg.entropy_min_size),
            *checks.check_extensions(path, sample),
            checks.check_odd_location(path, sample, st.st_mode, cfg.odd_locations),
            filetype.check_mismatch(path.name, ft),
            *behavior.analyse(path.name, sample),
        ]
        inspect = cfg.archive_inspect and ft.container is not None
        if self.yara is not None or inspect:
            more, ft = self._deep(path, sample, st.st_size, ft, inspect)
            found.extend(more)
        res = FileResult(str(path), sha, st.st_size, head=sample[:HEAD_BYTES], threshold=self.threshold,
                         filetype=ft.kind)
        res.findings = [f for f in found if f is not None]
        return res

    @contextlib.contextmanager
    def _data(self, path: Path, sample: bytes, size: int) -> Iterator[tuple[Any, str | None]]:
        """The bytes deep checks see: (buffer, error). Whole file up to yara_max_bytes via a
        read-only mapping in a worker; a bounded copy (INPROCESS_YARA_MAX) in-process."""
        limit = min(self.config.yara_max_bytes, self.config.max_file_size)
        if size <= len(sample) or limit <= len(sample):
            yield sample[:limit], None
            return
        if not self.in_worker:
            limit = min(limit, INPROCESS_YARA_MAX)
        stack = contextlib.ExitStack()
        data: Any
        err: str | None = None
        try:
            if self.in_worker:
                data = stack.enter_context(mapped(path, limit))
            else:  # never a mapping in-process: SIGBUS on truncation would kill the scanner
                fd, _ = open_regular(path)
                with os.fdopen(fd, "rb", buffering=0) as fh:
                    parts, left = [], limit
                    while left > 0:
                        b = fh.read(min(left, CHUNK))
                        if not b:
                            break
                        parts.append(b)
                        left -= len(b)
                    data = b"".join(parts)
        except OSError as exc:
            data, err = sample, str(exc)
        with stack:
            yield data, err

    def _deep(self, path: Path, sample: bytes, size: int, ft: filetype.FileType,
              inspect: bool) -> tuple[list[Finding], filetype.FileType]:
        """YARA over the file, and archive / Office inspection, on one buffer."""
        cfg = self.config
        out: list[Finding] = []
        with self._data(path, sample, size) as (data, err):
            if err is not None:
                out.append(Finding("yara_partial", 0, f"deep checks saw only the first {len(sample)} bytes: {err}",
                                   "info"))
            if self.yara is not None:
                out += self.yara.match(data, externals_for(str(path), ft.kind))
            if inspect:
                if size > cfg.archive_max_bytes or len(data) < size:
                    out.append(Finding("archive_note", 0, f"{ft.detail} larger than archive_max_bytes "
                                       f"({cfg.archive_max_bytes}) or not fully readable; contents not inspected",
                                       "info"))
                else:
                    found, _, ft = archive.inspect(data, ft, path.name, self._limits(), self._member)
                    out += found
        return out, ft

    def _limits(self) -> archive.Limits:
        cfg = self.config
        return archive.Limits(max_depth=cfg.archive_max_depth, max_total=cfg.archive_max_total,
                              max_entries=cfg.archive_max_entries, max_ratio=cfg.archive_max_ratio,
                              max_member=cfg.archive_max_member,
                              deadline=time.monotonic() + 2 * max(1, getattr(self.yara, "timeout", 10)),
                              threshold=self.threshold)

    def _member(self, member: str, blob: bytes) -> list[Finding]:
        """Content checks for one archive member (bytes in memory; never written or run)."""
        inner = PurePosixPath(member.rsplit("!/", 1)[-1])
        head = blob[:self.config.sample_bytes]
        ft = filetype.sniff(blob[:4096], inner.name)
        mismatch = filetype.check_mismatch(inner.name, ft)
        found: list[Finding | None] = [checks.check_eicar(head), *checks.check_extensions(Path(inner.name), head),
                                       mismatch if mismatch is not None and mismatch.points > 0 else None]
        found += behavior.analyse(inner.name, head)
        if checks.executable_kind(Path(inner.name), head, 0) is not None:
            # 0 points: lets _post apply "recently changed executable" to the archive that delivers it
            found.append(Finding("executable_member", 0, f"{inner.name} is an executable or script", "info"))
        if ft.container == "ole" and archive.ole_macro_markers(blob):
            found.append(Finding("office_macros", archive.SCORE_MACROS,
                                 "Office document contains a VBA macro project (signal only)", checks.CONTENT))
        if self.yara is not None:
            found += self.yara.match(blob, externals_for(member, ft.kind))
        return [f for f in found if f is not None]

    def _post(self, res: FileResult, st: os.stat_result) -> FileResult:
        """Checks that depend on time or on lists that can change between scans."""
        path = Path(res.path)
        res.threshold = self.threshold
        blocked = checks.check_blocklist(res.sha256, self.blocklist)
        if res.sha256 in self.allowlist.hashes and blocked is None:
            res.findings = []
            res.note = "allowlisted hash"
            return res
        recent = checks.check_recent_executable(path, res.head, st.st_mode, st.st_mtime,
                                                self.config.recent_exec_days)
        if recent is None:
            recent = checks.check_recent_delivery(res.findings, st.st_mtime, self.config.recent_exec_days)
        res.findings = [f for f in ([blocked] + res.findings + [recent]) if f is not None]
        if blocked and res.sha256 in self.allowlist.hashes:
            res.note = "hash is on both the allowlist and the blocklist; blocklist wins"
        return res

    def _cache_put(self, res: FileResult, st: os.stat_result) -> None:
        if self.cache is None or res.error or res.skipped:
            return
        if any(f.check in ("yara_timeout", "yara_partial", "yara_max_matches", "archive_timeout")
               or f.check.startswith("archive:yara_") for f in res.findings):
            return  # incomplete: scan again next time
        self.cache.put(res.path, st, self.version, res.sha256, res.head, res.findings, res.filetype)

    def _from_cache(self, path: Path, st: os.stat_result) -> FileResult | None:
        if self.cache is None:
            return None
        hit = self.cache.get(str(path), st, self.version)
        if hit is None:
            return None
        sha, head, findings, ftype = hit
        res = FileResult(str(path), sha, st.st_size, findings=findings, head=head, threshold=self.threshold,
                         filetype=ftype)
        res.cached = True
        return res

    def scan_file(self, path: Path) -> FileResult | None:
        """Score one file in-process. Returns None for non-regular files."""
        st, early, regular = self._pre(path)
        if not regular:
            return None
        if early is not None:
            return early
        if st is None:  # an invariant: kept under python -O, unlike assert
            raise RuntimeError("internal invariant failed: st is not None")
        res = self._from_cache(path, st)
        if res is None:
            try:
                res = self.content(path)
            except ReadTimeout as exc:
                return FileResult(str(path), "", st.st_size, error=f"read timed out: {exc}")
            except OSError as exc:
                return FileResult(str(path), "", st.st_size, error=f"read failed: {exc}")
            self._cache_put(res, st)
        return self._post(res, st)

    # ---- many files ------------------------------------------------------------
    def scan_paths(self, paths: Iterable[Path], on_result: Callable[[FileResult], None] | None = None,
                   ) -> list[FileResult]:
        """Scan many files, in worker processes when it pays off. Results keep input order."""
        paths = list(paths)
        out: list[FileResult | None] = [None] * len(paths)
        todo: list[tuple[int, Path, os.stat_result]] = []
        for i, p in enumerate(paths):
            st, early, regular = self._pre(p)
            if not regular:
                continue
            if early is not None:
                out[i] = early
                continue
            if st is None:  # an invariant: kept under python -O, unlike assert
                raise RuntimeError("internal invariant failed: st is not None")
            cached = self._from_cache(p, st)
            if cached is not None:
                out[i] = self._post(cached, st)
                continue
            todo.append((i, p, st))
        if self.workers > 0 and len(todo) >= POOL_MIN_FILES:
            self._scan_pool(todo, out)
        else:
            for i, p, _ in todo:
                out[i] = self.scan_file(p)
        if self.cache is not None:
            self.cache.flush()
        results = [r for r in out if r is not None]
        if on_result:
            for r in results:
                on_result(r)
        return results

    def _scan_pool(self, todo: list[tuple[int, Path, os.stat_result]], out: list[FileResult | None]) -> None:
        from sentinel.scanner.pool import ContentPool, PoolError

        job_timeout = self.config.read_timeout + 3 * max(1, getattr(self.yara, "timeout", 10)) + 5
        try:
            pool = ContentPool(min(self.workers, len(todo)), self.config,
                               self.yara.spec() if self.yara is not None else None, self.threshold, job_timeout)
        except (PoolError, OSError) as exc:
            self.pool_error = f"worker processes unavailable ({exc}); scanned in-process"
            for i, p, _ in todo:
                out[i] = self.scan_file(p)
            return
        stats = {i: st for i, _, st in todo}
        done: set[int] = set()
        try:
            for i, path, res, err in pool.run((i, str(p)) for i, p, _ in todo):
                done.add(i)
                st = stats[i]
                if err is not None or res is None:
                    out[i] = FileResult(path, "", st.st_size, error=err or "no result")
                    continue
                self._cache_put(res, st)
                out[i] = self._post(res, st)
        except PoolError as exc:
            self.pool_error = f"worker processes failed ({exc}); finished in-process"
            for i, p, _ in todo:
                if i not in done:
                    out[i] = self.scan_file(p)
        finally:
            self.pool_abandoned += pool.abandoned
            pool.close()

    def scan(self, target: str | Path, skip_paths: Iterable[str] = (), skip_dirs: Iterable[Path] = (),
             on_result: Callable[[FileResult], None] | None = None) -> list[FileResult]:
        """Scan a file or directory tree. ``skip_paths`` are never opened (canaries)."""
        skip = {_norm(p) for p in skip_paths}
        paths = [p for p in self.iter_files(Path(target), skip_dirs) if _norm(p) not in skip]
        return self.scan_paths(paths, on_result)
