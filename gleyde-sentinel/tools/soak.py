"""Soak test (Phase 3C item 3): run Sentinel's moving parts for a long time on fast schedules and
check that memory, open file handles, threads and the database size stay bounded.

Everything is local and harmless:
- synthetic files and the EICAR test string;
- alerts go to an in-memory mock transport;
- the fleet check-in goes to a mock post function;
- no network.

Each round does what a busy day does, compressed:
- file churn in a watched folder (the real-time file watcher runs the whole time, as a thread);
- a scheduled-style scan of the folder (quarantine on);
- alerts raised, collapsed and delivered through the outbox worker;
- a fleet check-in payload built and "sent";
- dashboard pages rendered;
- audit entries;
- the retention purge.

A simulated clock moves forward one hour per round, so the purge really removes old history and the database
reaches a steady size.

Usage: python tools/soak.py --minutes 30 --out soak.json   (CI runs this; --minutes 2 for a quick check)
Exit 1 if a bound is exceeded. The JSON has every sample.
"""

from __future__ import annotations

import argparse
import gc
import json
import os
import sys
import tempfile
import threading
import time
from pathlib import Path

import psutil

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

os.environ.setdefault("GLEYDE_ALERTS_DRY_RUN", "1")

from cryptography.fernet import Fernet  # noqa: E402

os.environ.setdefault("GLEYDE_QUARANTINE_KEY", Fernet.generate_key().decode())

from sentinel import audit, fleet, retention  # noqa: E402
from sentinel.alerts.engine import AlertEngine, AlertInput, ack_alerts  # noqa: E402
from sentinel.alerts.outbox import DeliveryWorker  # noqa: E402
from sentinel.alerts.transports import MockTransport  # noqa: E402
from sentinel.config import Config  # noqa: E402
from sentinel.core import build_scanner, run_scan  # noqa: E402
from sentinel.db import Database  # noqa: E402
from sentinel.scanner.checks import EICAR  # noqa: E402

# Bounds, checked after a warm-up (the first quarter of the run, at least two samples). Phase 3D tightened the
# memory bound from 64 MB once the soak's own creep was fixed: after warm-up the RSS may rise at most
# MAX_RSS_GROWTH_MB above its level at the end of warm-up, and at most half that within the second half (a
# slope, not just a level). Measured after the fixes: a plateau with about 6 MB of swing.
MAX_RSS_GROWTH_MB = 48
MAX_FD_GROWTH = 16
MAX_THREAD_GROWTH = 8
MAX_DB_MB = 64
# Tables the retention purge must keep bounded. The audit log and quarantine records are kept on purpose
# (append-only evidence; a quarantined file's record lives as long as the file), so they may grow with events.
BOUNDED_TABLES = ("scans", "scan_results", "alerts", "alert_deliveries", "canary_events", "schedule_runs")


def handles(p: psutil.Process) -> int:
    return p.num_handles() if os.name == "nt" else p.num_fds()


def db_bytes(path: Path) -> int:
    return sum(Path(str(path) + s).stat().st_size for s in ("", "-wal", "-shm") if Path(str(path) + s).exists())


def _rss_split() -> dict[str, float]:
    """Linux only: RSS split into anonymous (heap, allocator) and file-backed (libraries, mapped files)."""
    try:
        text = Path("/proc/self/status").read_text()
    except OSError:
        return {}
    out = {}
    for line in text.splitlines():
        k, _, v = line.partition(":")
        if k in ("RssAnon", "RssFile"):
            out[k.lower().replace("rss", "") + "_mb"] = round(int(v.split()[0]) / 1024, 1)
    return out


def _malloc_trim() -> None:
    try:
        import ctypes

        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except (OSError, AttributeError):
        pass  # not glibc


def curve(samples: list[dict], points: int = 24) -> str:
    """The RSS curve as text, for CI logs (artifacts are not always reachable): one row per time slice."""
    if not samples:
        return "(no samples)"
    step = max(1, len(samples) // points)
    picked = samples[::step]
    if picked[-1] is not samples[-1]:
        picked.append(samples[-1])
    lo = min(x["rss_mb"] for x in samples)
    hi = max(x["rss_mb"] for x in samples)
    width = 40
    rows = ["memory curve (RSS MB):"]
    for x in picked:
        bar = int(round((x["rss_mb"] - lo) / max(hi - lo, 1e-9) * width))
        rows.append(f"  t={x['t'] / 60:6.1f} min round={x['round']:>6} rss={x['rss_mb']:7.1f} |{'#' * bar}")
    return "\n".join(rows)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--minutes", type=float, default=30.0)
    ap.add_argument("--out", default="soak.json")
    ap.add_argument("--sample-seconds", type=float, default=20.0)
    ap.add_argument("--tracemalloc", action="store_true",
                    help="trace Python allocations after warm-up and report what grew (slower; for investigation)")
    ap.add_argument("--warmup-fraction", type=float, default=0.25)
    ap.add_argument("--curve", action="store_true", help="print the memory curve as text at the end")
    ap.add_argument("--trim", action="store_true", help="investigation: glibc malloc_trim(0) before each "
                    "sample, to tell memory the allocator kept from memory still in use")
    ap.add_argument("--skip", default="", help="investigation: comma-separated parts to leave out "
                    "(scan, alerts, fleet, web, audit, purge)")
    args = ap.parse_args()
    skip = {x.strip() for x in args.skip.split(",") if x.strip()}
    traced: dict = {}

    work = Path(tempfile.mkdtemp(prefix="gs-soak-"))
    cfg = Config(data_dir=work / "state")
    cfg.scanner.odd_locations = []
    cfg.scanner.workers = 0
    cfg.client.email_to = ["ops@example.invalid"]
    cfg.retention.scan_history_days = 2  # with one simulated hour per round: purges start after ~48 rounds
    cfg.retention.alerts_days = 2
    cfg.retention.canary_events_days = 2
    cfg.retention.schedule_runs_days = 2
    cfg.retention.uptime_days = 2
    cfg.retention.web_checks_days = 2
    cfg.ensure_dirs()
    share = work / "share"
    share.mkdir()
    db = Database(cfg.db_path)

    sim = [time.time()]
    transport = MockTransport()
    engine = AlertEngine(cfg, db, transports={"email": transport, "sms": transport}, queued=True)
    worker = DeliveryWorker(cfg, db, transports={"email": transport, "sms": transport}, poll=0.2).start()

    from sentinel.realtime import FileWatcher

    watcher = FileWatcher(cfg, db, [share], scanner=build_scanner(cfg), quarantine=True, fanotify="off")
    watcher.start()

    from fastapi.testclient import TestClient

    from sentinel.dashboard import auth
    from sentinel.dashboard.app import create_app

    import secrets

    pw = secrets.token_urlsafe(24)  # throwaway, generated per run: never a literal in the source
    auth.set_password(db, pw)
    web = TestClient(create_app(cfg, db), base_url="http://127.0.0.1")
    page = web.get("/login").text
    import re

    tok = re.search(r'name="csrf_token" value="([^"]+)"', page).group(1)
    web.post("/login", data={"username": auth.DEFAULT_USER, "password": pw, "csrf_token": tok})
    home = web.get("/", follow_redirects=False)
    if home.status_code != 200:  # the soak must exercise the real pages, not the login form
        raise SystemExit(f"soak: dashboard login failed (GET / -> {home.status_code})")

    proc = psutil.Process()
    samples: list[dict] = []
    deadline = time.monotonic() + args.minutes * 60
    next_sample = time.monotonic()
    rounds = 0
    posted = []
    timing: dict[str, float] = {}
    last_round = 0

    from contextlib import contextmanager

    @contextmanager
    def part(name: str):
        t0 = time.perf_counter()
        try:
            yield
        finally:
            timing[name] = timing.get(name, 0.0) + time.perf_counter() - t0

    while time.monotonic() < deadline:
        rounds += 1
        sim[0] += 3600
        # file churn: new files, rewrites, deletions, the occasional threat
        for i in range(20):
            (share / f"doc-{rounds % 7}-{i}.txt").write_text(f"round {rounds} line {i}\n" * 50)
        if rounds % 3 == 0:
            (share / f"invoice-{rounds}.com").write_bytes(EICAR)
        for old in list(share.glob(f"doc-{(rounds + 3) % 7}-*.txt"))[:10]:
            old.unlink(missing_ok=True)
        for p in share.glob("invoice-*.com"):
            # A placeholder left by quarantine: tidy, as a user would. Compared by content: a placeholder is
            # 68 bytes, the same size as the EICAR string, so the size check this replaced never matched and the
            # placeholders piled up (the folder grew, so every scan grew: most of the 3C soak's creep).
            if p.read_bytes() != EICAR:
                p.unlink(missing_ok=True)
        with part("scan"):
            s = run_scan(cfg, db, share) if "scan" not in skip else None
        # alerts: one new, one repeat; acknowledge everything now and then
        if "alerts" not in skip:
            with part("alerts"):
                engine.raise_alert(AlertInput("quarantine", f"r{rounds}", f"Round {rounds}",
                                              [f"{len(s.flagged) if s else 0} flagged"]))
                engine.raise_alert(AlertInput("watcher_down", "same", "Repeat", []))
        if rounds % 5 == 0:
            ack_alerts(db, [r["id"] for r in db.query("SELECT id FROM alerts WHERE acked_at IS NULL")], "soak")
        # make history look old, so the purge (on the simulated clock) has something to remove
        db.execute("UPDATE alerts SET last_epoch = last_epoch - 3600 * ?", (rounds,))
        db.execute("UPDATE scans SET started_at = datetime(started_at, '-1 hour')")
        if "fleet" not in skip:
            with part("fleet"):
                payload = fleet.build_payload(cfg, db)
                body, headers = fleet.sign("s" * 40, "soak", "machine", payload)
                posted.append(len(body))
                del posted[:-10]
        if "web" not in skip:
            with part("web"):
                for url in ("/", "/alerts", "/scans", "/quarantine"):
                    web.get(url)
        if "audit" not in skip:
            with part("audit"):
                audit.record(db, "alert", "soak", round=rounds)
        if "purge" not in skip:
            with part("purge"):
                retention.purge(cfg, db, now=sim[0])
        if time.monotonic() >= next_sample:
            gc.collect()
            if args.trim:
                _malloc_trim()
            took = {k: round(v / max(1, rounds - last_round) * 1000, 1) for k, v in timing.items()}
            timing.clear()
            last_round = rounds
            samples.append({"ms_per_round": took, "t": round(args.minutes * 60 - (deadline - time.monotonic()), 1), "round": rounds,
                            "rss_mb": round(proc.memory_info().rss / 2 ** 20, 1), "handles": handles(proc),
                            "threads": threading.active_count(), "py_blocks": sys.getallocatedblocks(), **_rss_split(), "db_mb": round(db_bytes(cfg.db_path) / 2 ** 20, 2),
                            "share_files": sum(1 for _ in share.iterdir()),
                            "quarantined": db.query("SELECT count(*) AS n FROM quarantine")[0]["n"],
                            "sent": len(transport.sent), "audit": audit.verify(db).entries,
                            "rows": {t: db.query(f"SELECT count(*) AS n FROM {t}")[0]["n"]  # nosec B608 - constant names
                                     for t in BOUNDED_TABLES}})
            print(json.dumps(samples[-1]), flush=True)
            next_sample = time.monotonic() + args.sample_seconds
            elapsed = args.minutes * 60 - (deadline - time.monotonic())
            if args.tracemalloc and "base" not in traced and elapsed >= args.minutes * 60 * args.warmup_fraction:
                import tracemalloc

                if not tracemalloc.is_tracing():
                    tracemalloc.start(12)  # the baseline is taken one sample later, once tracing has settled
                else:
                    traced["base"] = tracemalloc.take_snapshot()
                    traced["base_round"] = rounds
        transport.sent.clear()  # the mock keeps messages; a real transport does not
        time.sleep(0.2)

    if "base" in traced:
        import tracemalloc

        gc.collect()
        snap = tracemalloc.take_snapshot()
        flt = [tracemalloc.Filter(False, tracemalloc.__file__)]
        stats = snap.filter_traces(flt).compare_to(traced["base"].filter_traces(flt), "traceback")
        traced["top"] = [{"kb": round(st.size_diff / 1024, 1), "count": st.count_diff,
                          "where": [f"{fr.filename.replace(str(ROOT), '.')}:{fr.lineno}" for fr in st.traceback][-6:]}
                         for st in stats[:15]]
        traced["total_kb"] = round(sum(st.size_diff for st in stats) / 1024, 1)
        traced["rounds"] = rounds - traced["base_round"]
        cur, peak = tracemalloc.get_traced_memory()
        traced["traced_now_mb"] = round(cur / 2 ** 20, 1)
        tracemalloc.stop()
        print("tracemalloc: Python allocations grew by", traced["total_kb"], "KB over", traced["rounds"], "rounds")
        for t in traced["top"][:10]:
            print(f"  {t['kb']:>9} KB {t['count']:>7} blocks  {' <- '.join(reversed(t['where'][-3:]))}")
    watcher.stop()
    worker.stop()
    # Warm-up: the first quarter. Caches, the WAL and the allocator fill up, and the purge only starts once
    # simulated history is older than the retention window.
    warm = max(2, len(samples) // 4)
    base = samples[min(warm, len(samples) - 1)]
    tail = samples[warm:] or samples
    half = samples[len(samples) // 2:] or samples
    problems = []
    if max(x["rss_mb"] for x in tail) - base["rss_mb"] > MAX_RSS_GROWTH_MB:
        problems.append(f"memory grew by more than {MAX_RSS_GROWTH_MB} MB after warm-up")
    if len(half) >= 4 and half[-1]["rss_mb"] - half[0]["rss_mb"] > MAX_RSS_GROWTH_MB / 2:
        problems.append(f"memory still growing in the second half (+{half[-1]['rss_mb'] - half[0]['rss_mb']:.1f} MB)")
    if max(x["handles"] for x in tail) - base["handles"] > MAX_FD_GROWTH:
        problems.append(f"open handles grew by more than {MAX_FD_GROWTH} after warm-up")
    if max(x["threads"] for x in tail) - base["threads"] > MAX_THREAD_GROWTH:
        problems.append(f"threads grew by more than {MAX_THREAD_GROWTH} after warm-up")
    if max(x["db_mb"] for x in samples) > MAX_DB_MB:
        problems.append(f"database larger than {MAX_DB_MB} MB")
    # The harness checks itself: a soak that stopped quarantining, or whose folder keeps growing, measures
    # something else than the service under steady load.
    if len(samples) >= 4 and samples[-1]["quarantined"] <= samples[len(samples) // 2]["quarantined"]:
        problems.append("quarantine stopped working during the soak")
    if len(half) >= 4 and max(x["share_files"] for x in half) > 2 * half[0]["share_files"] + 50:
        problems.append(f"the soak folder keeps growing ({half[0]['share_files']} -> {half[-1]['share_files']} files)")
    if len(half) >= 4:
        for t in BOUNDED_TABLES:
            a, b = half[0]["rows"][t], max(x["rows"][t] for x in half)
            if b > 2 * a + 100:
                problems.append(f"table {t} keeps growing ({a} -> {b} rows) although retention should bound it")
    v = audit.verify(db)
    if not v.ok:
        problems.append("audit chain broken: " + "; ".join(v.problems[:2]))
    result = {"minutes": args.minutes, "rounds": rounds, "samples": samples, "problems": problems,
              "tracemalloc": {k: v for k, v in traced.items() if k != "base"},
              "bounds": {"rss_growth_mb": MAX_RSS_GROWTH_MB, "handle_growth": MAX_FD_GROWTH,
                         "thread_growth": MAX_THREAD_GROWTH, "db_mb": MAX_DB_MB},
              "ok": not problems}
    Path(args.out).write_text(json.dumps(result, indent=1))
    if args.curve:
        print(curve(samples))
    print(("SOAK OK" if not problems else "SOAK FAILED: " + "; ".join(problems))
          + f" ({rounds} rounds, {len(samples)} samples)")
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
