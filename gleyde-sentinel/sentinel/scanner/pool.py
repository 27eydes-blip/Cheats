"""Worker processes for content scanning (reading, hashing, YARA).

Each worker is a separate process (``spawn``: no fork of a threaded parent)
with its own copy of the rules. The parent hands out one file at a time, so at
most ``workers`` files are in flight (backpressure on the directory walk).

A job that runs past its deadline (a read stuck in the kernel, a pathological
regex, a crash such as SIGBUS when a mapped file is truncated) is abandoned:
the worker is killed and replaced, the file is reported as an error, and the
scan continues. The parent never blocks on a worker for longer than the
deadline.
"""

from __future__ import annotations

import multiprocessing
import time
from multiprocessing.connection import Connection, wait
from typing import Any, Iterable, Iterator

_CTX = multiprocessing.get_context("spawn")


def _worker_main(conn: Connection, scanner_cfg: Any, yara_spec: dict[str, Any] | None, threshold: int) -> None:
    from sentinel.scanner.engine import Scanner
    from sentinel.scanner.yara_rules import YaraEngine

    try:
        engine = YaraEngine.from_spec(yara_spec) if yara_spec else None
        sc = Scanner(scanner_cfg, blocklist=set(), mount_table={}, threshold=threshold, yara=engine,
                     workers=0, in_worker=True)
        conn.send(("ready", None, None))
    except BaseException as exc:  # report and exit; the parent falls back to in-process scanning
        conn.send(("failed", None, f"{type(exc).__name__}: {exc}"))
        return
    while True:
        try:
            msg = conn.recv()
        except (EOFError, OSError):
            return
        if msg is None:
            return
        job_id, path = msg
        try:
            res = sc.content(path)
            conn.send(("done", job_id, res))
        except BaseException as exc:
            conn.send(("error", job_id, f"{type(exc).__name__}: {exc}"))


class _Worker:
    def __init__(self, scanner_cfg: Any, yara_spec: dict[str, Any] | None, threshold: int,
                 target: Any = _worker_main) -> None:
        self.conn, child = _CTX.Pipe()
        self.proc = _CTX.Process(target=target, args=(child, scanner_cfg, yara_spec, threshold),
                                 name="sentinel-scan-worker", daemon=True)
        self.proc.start()
        child.close()
        self.job: tuple[Any, str, float] | None = None  # (job id, path, deadline)

    def kill(self) -> None:
        try:
            self.proc.kill()
        except Exception:  # nosec B110 - killing a worker that may already be gone
            pass
        self.proc.join(0.5)  # do not wait on a process stuck in the kernel
        try:
            self.conn.close()
        except OSError:
            pass


class PoolError(Exception):
    pass


class ContentPool:
    def __init__(self, workers: int, scanner_cfg: Any, yara_spec: dict[str, Any] | None, threshold: int,
                 job_timeout: float, start_timeout: float = 120.0, target: Any = _worker_main) -> None:
        # ``target`` is the worker entry point (a module-level function; tests use it to
        # simulate a hung or crashing worker).
        self.args = (scanner_cfg, yara_spec, threshold, target)
        self.job_timeout = job_timeout
        self.abandoned = 0
        self.workers: list[_Worker] = []
        try:
            for _ in range(max(1, workers)):
                self.workers.append(self._start(start_timeout))
        except BaseException:
            self.close()
            raise

    def _start(self, timeout: float = 120.0) -> _Worker:
        w = _Worker(*self.args)
        if not w.conn.poll(timeout):
            w.kill()
            raise PoolError("scan worker did not start in time")
        try:
            kind, _, err = w.conn.recv()
        except (EOFError, OSError) as exc:
            w.kill()
            raise PoolError(f"scan worker exited during start-up ({type(exc).__name__})") from None
        if kind != "ready":
            w.kill()
            raise PoolError(f"scan worker failed to start: {err}")
        return w

    def run(self, jobs: Iterable[tuple[Any, str]]) -> Iterator[tuple[Any, str, Any, str | None]]:
        """Yield (job id, path, result, error) as jobs finish (completion order)."""
        it = iter(jobs)
        idle = list(self.workers)
        busy: list[_Worker] = []
        exhausted = False
        while True:
            while idle and not exhausted:
                try:
                    job_id, path = next(it)
                except StopIteration:
                    exhausted = True
                    break
                w = idle.pop()
                w.job = (job_id, path, time.monotonic() + self.job_timeout)
                try:
                    w.conn.send((job_id, path))
                except (OSError, ValueError):
                    yield job_id, path, None, "scan worker died"
                    w.job = None
                    self._requeue(idle, w)
                    continue
                busy.append(w)
            if not busy:
                if exhausted:
                    return
                if not idle:
                    raise PoolError("no scan worker could be restarted")
                continue
            soonest = min(w.job[2] for w in busy if w.job)
            ready = wait([w.conn for w in busy], timeout=max(0.0, soonest - time.monotonic()))
            now = time.monotonic()
            for w in list(busy):
                if w.job is None:  # an invariant: kept under python -O, unlike assert
                    raise RuntimeError("internal invariant failed: w.job is not None")
                job_id, path, deadline = w.job
                if w.conn in ready:
                    try:
                        kind, _, payload = w.conn.recv()
                    except (EOFError, OSError):
                        busy.remove(w)
                        w.job = None
                        self.abandoned += 1
                        yield job_id, path, None, "scan worker crashed on this file (abandoned)"
                        self._requeue(idle, w)
                        continue
                    busy.remove(w)
                    w.job = None
                    idle.append(w)
                    if kind == "done":
                        yield job_id, path, payload, None
                    else:
                        yield job_id, path, None, str(payload)
                elif now >= deadline:
                    busy.remove(w)
                    w.job = None
                    self.abandoned += 1
                    yield job_id, path, None, (f"no result within {self.job_timeout:g}s; "
                                               "worker abandoned and replaced")
                    self._requeue(idle, w)

    def _replace(self, w: _Worker) -> _Worker | None:
        """A fresh worker in w's place, or None if one cannot be started (the pool shrinks)."""
        w.kill()
        try:
            new = self._start()
        except PoolError:
            self.workers.remove(w)
            return None
        self.workers[self.workers.index(w)] = new
        return new

    def _requeue(self, idle: list[_Worker], w: _Worker) -> None:
        new = self._replace(w)
        if new is not None:
            idle.append(new)

    def close(self) -> None:
        for w in self.workers:
            try:
                w.conn.send(None)
            except (OSError, ValueError):
                pass
        for w in self.workers:
            w.proc.join(2)
            if w.proc.is_alive():
                w.kill()
            try:
                w.conn.close()
            except OSError:
                pass
        self.workers = []
