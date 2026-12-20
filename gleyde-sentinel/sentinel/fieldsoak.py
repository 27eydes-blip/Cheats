"""Field soak: two-plus weeks on a real office PC, measured, with a pass/fail report (docs/sentinel/FIELD-SOAK.md).

tools/soak.py is the synthetic in-process soak CI runs for minutes or hours. This is the other kind: Sentinel
installed as a service on a real machine that sleeps, reboots, gets updates and is used by real people. While a
soak is active the scheduler service records a sample every few minutes (SAMPLE_EVERY): boot time, wall vs
monotonic clock (to see sleeps), each Sentinel process's CPU time / memory / handles, system CPU / memory / disk,
data-folder size, service health, alert counts. Operators add two kinds of events by hand: `soak crash-test`
(kill a service and time how long the service manager takes to bring it back) and `soak label` (was this alert a
real problem or a false alarm?). `soak report` turns it all into a markdown + JSON results report.

Everything lives in <data_dir>/soak/ as JSON lines; nothing leaves the machine. Sampling is off unless a soak was
started, and it never raises into the scheduler.

Honest limits, repeated in the report: sleep detection uses the monotonic clock, which stops during sleep on Linux
and macOS; on Windows it may keep counting, so a sleep there shows up as a "gap" instead. CPU and memory are
measured for Sentinel's own processes only (the heartbeat table names them), not for whatever else they cause
(e.g. antivirus scanning Sentinel's writes).
"""

from __future__ import annotations

import json
import os
import platform
import socket
import statistics
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from sentinel.config import Config
from sentinel.db import Database

SAMPLE_EVERY = 300  # seconds between samples (soak start --interval)
SERVICES = ("canary-watcher", "file-watcher", "scheduler")
SLEEP_SLACK = 60.0  # wall clock ran this much further than the monotonic clock across one gap -> asleep
REBOOT_SLACK = 120.0  # boot time moved by more than this -> a reboot (clock adjustments move it a little)

# Pass/fail thresholds. Deliberately simple, written down, and printed in every report.
CRITERIA = {
    "min_days": 14,
    "service_uptime_pct": 99.0,  # of samples taken while the machine was awake, per service that ran
    "recover_seconds": 180,  # after a crash test or a reboot, the services are back within this
    "cpu_avg_pct": 2.0,  # Sentinel processes together, percent of ONE core, averaged over the soak
    "cpu_p95_pct": 15.0,
    "rss_max_mb": 400,  # all Sentinel processes together
    "rss_growth_mb": 60,  # median of the last day minus median of the first day (a leak shows up here)
    "data_growth_mb_per_week": 100,
    "false_alarms_per_week": 1.0,
}


class SoakError(Exception):
    pass


def soak_dir(cfg: Config) -> Path:
    return Path(cfg.data_dir) / "soak"


def _append(path: Path, rec: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(rec, sort_keys=True) + "\n")


def _read(path: Path) -> list[dict[str, Any]]:
    out = []
    if not path.exists():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            out.append(json.loads(line))
        except ValueError:
            continue  # a line cut short by a power cut: skip it, keep the rest
    return out


def state(cfg: Config) -> dict[str, Any] | None:
    p = soak_dir(cfg) / "state.json"
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, timezone.utc).replace(microsecond=0).isoformat()


def start(cfg: Config, db: Database, label: str, days: int = 14, interval: int = SAMPLE_EVERY,
          now: float | None = None) -> dict[str, Any]:
    from sentinel import audit

    if not 60 <= interval <= 3600:
        raise SoakError("--interval must be 60-3600 seconds")
    cur = state(cfg)
    if cur and cur.get("active"):
        raise SoakError(f"a soak is already running since {cur['started_at']} ({cur['label']}); "
                        "`sentinel soak stop` first")
    now = time.time() if now is None else now
    st = {"active": True, "label": label[:80], "started_epoch": now, "started_at": _iso(now), "days": days,
          "interval": interval, "host": socket.gethostname(), "os": f"{platform.system()} {platform.release()}",
          "machine": platform.machine(), "python": platform.python_version(), "cpus": os.cpu_count()}
    try:
        import psutil

        st["ram_mb"] = round(psutil.virtual_memory().total / 2**20)
    except Exception:  # nosec B110 - environment detail only
        pass
    d = soak_dir(cfg)
    d.mkdir(parents=True, exist_ok=True)
    (d / "state.json").write_text(json.dumps(st, indent=1), encoding="utf-8")
    _append(d / "events.jsonl", {"epoch": now, "kind": "start", "label": st["label"]})
    audit.record(db, "soak_event", "cli", kind="start", label=st["label"], days=days)
    take_sample(cfg, db, now=now)
    return st


def stop(cfg: Config, db: Database, now: float | None = None) -> dict[str, Any]:
    from sentinel import audit

    st = state(cfg)
    if not st or not st.get("active"):
        raise SoakError("no soak is running")
    now = time.time() if now is None else now
    take_sample(cfg, db, now=now)
    st.update(active=False, stopped_epoch=now, stopped_at=_iso(now))
    (soak_dir(cfg) / "state.json").write_text(json.dumps(st, indent=1), encoding="utf-8")
    _append(soak_dir(cfg) / "events.jsonl", {"epoch": now, "kind": "stop"})
    audit.record(db, "soak_event", "cli", kind="stop")
    return st


HEARTBEAT_FRESH = 180.0  # every service beats at least every 30 s by default


def _beating(row: Any, now: float) -> bool:
    return bool(row) and not row["stopped_at"] and now - (row["updated_epoch"] or 0) <= HEARTBEAT_FRESH


def scheduler_running(db: Database, now: float | None = None) -> bool:
    """Is the scheduler service (which takes the samples) heartbeating, whether or not any scans are scheduled?"""
    row = db.query_one("SELECT pid, stopped_at, updated_epoch FROM heartbeats WHERE name='scheduler'")
    return _beating(row, time.time() if now is None else now)


def _dir_bytes(path: Path) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += os.lstat(os.path.join(root, f)).st_size
            except OSError:
                continue
    return total


def _proc(pid: int | None) -> dict[str, Any]:
    import psutil

    if not pid:
        return {"alive": False}
    try:
        p = psutil.Process(pid)
        with p.oneshot():
            if p.status() == psutil.STATUS_ZOMBIE:
                return {"pid": pid, "alive": False}
            ct = p.cpu_times()
            rec = {"pid": pid, "alive": True, "created": p.create_time(), "cpu": ct.user + ct.system,
                   "rss": p.memory_info().rss}
            try:
                rec["handles"] = p.num_handles() if sys.platform == "win32" else p.num_fds()
            except (psutil.Error, AttributeError):
                pass
            return rec
    except psutil.Error:
        return {"pid": pid, "alive": False}


def take_sample(cfg: Config, db: Database, now: float | None = None, mono: float | None = None,
                boot: float | None = None) -> dict[str, Any]:
    import psutil

    from sentinel.canary.health import file_watcher_health, scheduler_health, watcher_health

    now = time.time() if now is None else now
    hb = {r["name"]: r for r in db.query("SELECT name, pid, stopped_at, updated_epoch FROM heartbeats")}
    health = {"canary-watcher": watcher_health(cfg, db, now).state,
              "file-watcher": file_watcher_health(cfg, db, now).state,
              "scheduler": scheduler_health(cfg, db, now).state}
    for name in SERVICES:  # the product calls a running scheduler with no scans "not deployed"; the soak wants
        if health[name] == "not_deployed" and _beating(hb.get(name), now):  # to know whether it is running
            health[name] = "up"
    procs = {}
    for name in SERVICES:
        row = hb.get(name)
        procs[name] = _proc(row["pid"] if row and not row["stopped_at"] else None)
        procs[name]["health"] = health[name]
    data = Path(cfg.data_dir)
    try:
        du = psutil.disk_usage(str(data))
        disk = {"free_mb": round(du.free / 2**20), "used_pct": du.percent}
    except OSError:
        disk = {}
    vm = psutil.virtual_memory()
    counts = {}
    for key, sql in (("alerts", "SELECT COUNT(*) n FROM alerts"), ("decoy_events", "SELECT COUNT(*) n FROM canary_events"),
                     ("responses", "SELECT COUNT(*) n FROM response_incidents"),
                     ("scans", "SELECT COUNT(*) n FROM scans")):
        try:
            counts[key] = db.query_one(sql)["n"]
        except Exception:  # an older database without the table
            counts[key] = None
    rec = {"epoch": now, "mono": time.monotonic() if mono is None else mono,
           "boot": psutil.boot_time() if boot is None else boot, "procs": procs,
           "sys": {"cpu_pct": psutil.cpu_percent(interval=None), "mem_pct": vm.percent, **disk},
           "data_bytes": _dir_bytes(data), "db_bytes": Path(cfg.db_path).stat().st_size
           if Path(cfg.db_path).exists() else 0, "counts": counts}
    _append(soak_dir(cfg) / "samples.jsonl", rec)
    return rec


def maybe_sample(cfg: Config, db: Database, now: float | None = None) -> bool:
    """Scheduler after_tick hook: a sample if a soak is running and one is due. Never raises."""
    try:
        st = state(cfg)
        if not st or not st.get("active"):
            return False
        now = time.time() if now is None else now
        p = soak_dir(cfg) / "samples.jsonl"
        last = p.stat().st_mtime if p.exists() else 0.0
        if now - last < st.get("interval", SAMPLE_EVERY) - 5:
            return False
        take_sample(cfg, db, now=now)
        return True
    except Exception:  # the soak must never take the scheduler down
        return False


def label(cfg: Config, db: Database, alert_id: int, verdict: str, note: str = "",
          now: float | None = None) -> dict[str, Any]:
    from sentinel import audit

    if verdict not in ("real", "false"):
        raise SoakError("verdict must be 'real' or 'false'")
    row = db.query_one("SELECT id, title, source FROM alerts WHERE id=?", (alert_id,))
    if not row:
        raise SoakError(f"no alert {alert_id} (see: sentinel alerts list)")
    rec = {"epoch": time.time() if now is None else now, "kind": "label", "alert": alert_id, "verdict": verdict,
           "title": row["title"][:200], "source": row["source"], "note": note[:300]}
    _append(soak_dir(cfg) / "events.jsonl", rec)
    audit.record(db, "soak_event", "cli", kind="label", alert=alert_id, verdict=verdict)
    return rec


def note(cfg: Config, text: str, now: float | None = None) -> None:
    _append(soak_dir(cfg) / "events.jsonl", {"epoch": time.time() if now is None else now, "kind": "note",
                                             "text": text[:500]})


def _default_kill(pid: int) -> None:
    import psutil

    psutil.Process(pid).kill()  # a hard kill, like a crash: no clean shutdown, no stopped_at


def crash_test(cfg: Config, db: Database, service: str = "canary-watcher", wait: float = 240,
               kill: Callable[[int], None] = _default_kill, clock: Callable[[], float] = time.time,
               sleep: Callable[[float], None] = time.sleep) -> dict[str, Any]:
    """Kill one running Sentinel service hard and time how long until a NEW process is heartbeating.

    This proves the service manager (systemd / launchd / Task Scheduler) restarts it. It does kill a real
    process: run it only on a soak machine, only on purpose (the CLI asks first)."""
    from sentinel import audit

    if service not in SERVICES:
        raise SoakError(f"service must be one of: {', '.join(SERVICES)}")
    row = db.query_one("SELECT pid, stopped_at FROM heartbeats WHERE name=?", (service,))
    if not row or row["stopped_at"] or not _proc(row["pid"]).get("alive"):
        raise SoakError(f"{service} is not running here, so there is nothing to crash-test")
    old = row["pid"]
    t0 = clock()
    kill(old)
    back, new_pid = None, None
    while clock() - t0 < wait:
        sleep(2)
        r = db.query_one("SELECT pid, stopped_at, updated_epoch FROM heartbeats WHERE name=?", (service,))
        if r and r["pid"] != old and not r["stopped_at"] and (r["updated_epoch"] or 0) >= t0:
            back, new_pid = clock() - t0, r["pid"]
            break
    rec = {"epoch": t0, "kind": "crash_test", "service": service, "old_pid": old, "new_pid": new_pid,
           "recovered_seconds": round(back, 1) if back is not None else None, "waited": wait}
    _append(soak_dir(cfg) / "events.jsonl", rec)
    audit.record(db, "soak_event", "cli", kind="crash_test", service=service,
                 recovered_seconds=rec["recovered_seconds"])
    return rec


# ---- analysis ------------------------------------------------------------------------------------------------
def _pct(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    v = sorted(values)
    return v[min(len(v) - 1, int(round(q * (len(v) - 1))))]


def analyze(cfg: Config, db: Database, now: float | None = None) -> dict[str, Any]:
    st = state(cfg)
    if not st:
        raise SoakError("no soak has been started here (sentinel soak start)")
    d = soak_dir(cfg)
    samples = sorted(_read(d / "samples.jsonl"), key=lambda s: s["epoch"])
    events = sorted(_read(d / "events.jsonl"), key=lambda e: e["epoch"])
    if not samples:
        raise SoakError("no samples yet: is the scheduler service running? (sentinel doctor)")
    interval = st.get("interval", SAMPLE_EVERY)
    t_start, t_end = st["started_epoch"], samples[-1]["epoch"]
    days = max((t_end - t_start) / 86400, 1e-9)

    reboots, sleeps, gaps = [], [], []
    for a, b in zip(samples, samples[1:]):
        wall = b["epoch"] - a["epoch"]
        if abs(b["boot"] - a["boot"]) > REBOOT_SLACK:
            reboots.append({"boot": b["boot"], "at": _iso(b["boot"]), "first_sample_after_s": round(b["epoch"] -
                                                                                               b["boot"])})
            continue
        if wall - (b["mono"] - a["mono"]) > SLEEP_SLACK:
            sleeps.append({"at": _iso(a["epoch"]), "minutes": round((wall - (b["mono"] - a["mono"])) / 60)})
        elif wall > max(3 * interval, 900):
            gaps.append({"at": _iso(a["epoch"]), "minutes": round(wall / 60)})

    # back-up time after each reboot: first sample after the boot where every service that ran is up
    ran = {n for s in samples for n, p in s["procs"].items() if p.get("health") in ("up", "down")}
    for rb in reboots:
        for s in samples:
            if s["epoch"] >= rb["boot"] and all(s["procs"][n].get("health") == "up" for n in ran):
                rb["services_up_after_s"] = round(s["epoch"] - rb["boot"])
                break
        else:
            rb["services_up_after_s"] = None

    services: dict[str, Any] = {}
    for n in sorted(ran):
        states = [s["procs"][n].get("health") for s in samples]
        up = sum(1 for x in states if x == "up")
        pids = [s["procs"][n].get("pid") for s in samples if s["procs"][n].get("alive")]
        restarts = sum(1 for x, y in zip(pids, pids[1:]) if x != y)
        services[n] = {"uptime_pct": round(100 * up / len(states), 2), "down_samples": len(states) - up,
                       "process_changes": restarts}
    crash_tests = [e for e in events if e["kind"] == "crash_test"]
    unexplained = 0
    for n, v in services.items():  # a reboot restarts every service; a crash test restarts only the one it killed
        expected = len(reboots) + sum(1 for e in crash_tests if e.get("service") == n)
        v["unexplained_restarts"] = max(0, v["process_changes"] - expected)
        unexplained += v["unexplained_restarts"]

    # CPU: process CPU-seconds per wall second between consecutive samples of the same process, summed
    cpu_pct: list[float] = []
    rss_tot: list[tuple[float, float]] = []
    handles_max = 0
    for a, b in zip(samples, samples[1:]):
        wall = b["epoch"] - a["epoch"]
        if wall <= 0 or abs(b["boot"] - a["boot"]) > REBOOT_SLACK:
            continue
        busy = 0.0
        for n in SERVICES:
            pa, pb = a["procs"].get(n, {}), b["procs"].get(n, {})
            if pa.get("alive") and pb.get("alive") and pa.get("pid") == pb.get("pid") \
                    and pa.get("created") == pb.get("created"):
                busy += max(0.0, pb["cpu"] - pa["cpu"])
        awake = min(wall, max(1.0, b["mono"] - a["mono"]))  # CPU does not run while asleep
        cpu_pct.append(100 * busy / awake)
    for s in samples:
        alive = [p for p in s["procs"].values() if p.get("alive")]
        if alive:
            rss_tot.append((s["epoch"], sum(p["rss"] for p in alive) / 2**20))
            handles_max = max([handles_max] + [p.get("handles", 0) for p in alive])
    first_day = [r for t, r in rss_tot if t - t_start <= 86400]
    last_day = [r for t, r in rss_tot if t_end - t <= 86400]
    rss_growth = (statistics.median(last_day) - statistics.median(first_day)) if first_day and last_day else 0.0
    data_growth = (samples[-1]["data_bytes"] - samples[0]["data_bytes"]) / 2**20

    labels = {e["alert"]: e for e in events if e["kind"] == "label"}  # last label wins
    rows = db.query("SELECT id, title, source, severity, first_at FROM alerts WHERE first_epoch>=? AND first_epoch<=? "
                    "ORDER BY id", (t_start, t_end + 1))
    notices = [r for r in rows if r["severity"] == "info"]  # "your report is ready" etc.: not alarms, not counted
    rows = [r for r in rows if r["severity"] != "info"]
    alerts = [{**r, "verdict": labels.get(r["id"], {}).get("verdict"), "note": labels.get(r["id"], {}).get("note")}
              for r in rows]
    false = [a for a in alerts if a["verdict"] == "false"]
    unlabelled = [a for a in alerts if a["verdict"] is None]
    weeks = max(days / 7, 1 / 7)

    c = CRITERIA
    checks = []

    def check(name: str, ok: bool | None, value: str, want: str) -> None:
        checks.append({"name": name, "result": "PASS" if ok else ("PENDING" if ok is None else "FAIL"),
                       "value": value, "want": want})

    check("Ran long enough", days >= c["min_days"], f"{days:.1f} days", f">= {c['min_days']} days")
    worst = min((v["uptime_pct"] for v in services.values()), default=0.0)
    check("Services stayed up", worst >= c["service_uptime_pct"] if services else False,
          f"lowest {worst:.2f}%", f">= {c['service_uptime_pct']}% of awake samples")
    rec = [e["recovered_seconds"] for e in crash_tests]
    check("Came back after a crash", (all(r is not None and r <= c["recover_seconds"] for r in rec)) if rec else None,
          f"{len(rec)} test(s): {rec}" if rec else "no crash test run yet", f"every one <= {c['recover_seconds']}s")
    rb = [r.get("services_up_after_s") for r in reboots]
    check("Came back after a reboot", (all(r is not None and r <= c["recover_seconds"] for r in rb)) if rb else None,
          f"{len(rb)} reboot(s): {rb}" if rb else "no reboot during the soak yet",
          f"services up <= {c['recover_seconds']}s after the first sample")
    avg_cpu = statistics.fmean(cpu_pct) if cpu_pct else 0.0
    p95 = _pct(cpu_pct, 0.95)
    check("CPU use (average)", avg_cpu <= c["cpu_avg_pct"], f"{avg_cpu:.2f}% of one core", f"<= {c['cpu_avg_pct']}%")
    check("CPU use (busy moments, 95th pct)", p95 <= c["cpu_p95_pct"], f"{p95:.1f}%", f"<= {c['cpu_p95_pct']}%")
    rss_max = max((r for _t, r in rss_tot), default=0.0)
    check("Memory (peak)", rss_max <= c["rss_max_mb"], f"{rss_max:.0f} MB", f"<= {c['rss_max_mb']} MB")
    check("Memory growth (leak check)", rss_growth <= c["rss_growth_mb"], f"{rss_growth:+.0f} MB first day -> last day",
          f"<= {c['rss_growth_mb']} MB")
    check("Disk growth", data_growth / weeks <= c["data_growth_mb_per_week"], f"{data_growth / weeks:.1f} MB/week",
          f"<= {c['data_growth_mb_per_week']} MB/week")
    check("False alarms", len(false) / weeks <= c["false_alarms_per_week"],
          f"{len(false)} in {days:.1f} days ({len(false) / weeks:.2f}/week)", f"<= {c['false_alarms_per_week']}/week")
    check("Every alert reviewed", not unlabelled, f"{len(unlabelled)} not labelled", "0 (sentinel soak label ...)")
    check("No unexplained restarts", unexplained == 0, f"{unexplained}", "0 (restarts not caused by a reboot or test)")

    verdict = "FAIL" if any(x["result"] == "FAIL" for x in checks) else (
        "INCOMPLETE" if any(x["result"] == "PENDING" for x in checks) else "PASS")
    return {"verdict": verdict, "machine": {k: st.get(k) for k in ("label", "host", "os", "machine", "cpus", "ram_mb",
                                                                     "python")},
            "started_at": st["started_at"], "last_sample_at": _iso(t_end), "active": st.get("active", False),
            "days": round(days, 2), "samples": len(samples), "interval": interval, "reboots": reboots,
            "sleeps": sleeps, "gaps": gaps, "services": services, "crash_tests": crash_tests,
            "unexplained_restarts": unexplained,
            "cpu": {"avg_pct": round(avg_cpu, 3), "p95_pct": round(p95, 2), "max_pct": round(max(cpu_pct, default=0), 2)},
            "memory": {"max_mb": round(rss_max, 1), "growth_mb": round(rss_growth, 1), "max_handles": handles_max},
            "disk": {"data_growth_mb": round(data_growth, 2), "data_mb_now": round(samples[-1]["data_bytes"] / 2**20, 1),
                     "min_free_mb": min((s["sys"].get("free_mb", 0) for s in samples), default=None)},
            "alerts": {"total": len(alerts), "false": len(false), "real": sum(a["verdict"] == "real" for a in alerts),
                       "unlabelled": len(unlabelled), "list": alerts, "notices": len(notices)},
            "notes": [e for e in events if e["kind"] == "note"],
            "checks": checks, "criteria": CRITERIA}


def report_markdown(r: dict[str, Any]) -> str:
    m = r["machine"]
    out = [f"# Field soak results: {m.get('label') or m.get('host')}", "",
           f"**Verdict: {r['verdict']}**" + (" (still running)" if r["active"] else ""), "",
           f"- Machine: {m.get('host')}, {m.get('os')} {m.get('machine')}, {m.get('cpus')} CPUs, "
           f"{m.get('ram_mb')} MB RAM",
           f"- Ran {r['days']} days: {r['started_at']} to {r['last_sample_at']}, {r['samples']} samples every "
           f"{r['interval']}s",
           f"- Reboots {len(r['reboots'])}, sleeps {len(r['sleeps'])}, unexplained gaps {len(r['gaps'])}, "
           f"crash tests {len(r['crash_tests'])}", "",
           "## Checks", "", "| Check | Result | Measured | Wanted |", "|---|---|---|---|"]
    out += [f"| {c['name']} | {c['result']} | {c['value']} | {c['want']} |" for c in r["checks"]]
    out += ["", "## Services", "", "| Service | Up (awake samples) | Process changes |", "|---|---|---|"]
    out += [f"| {n} | {v['uptime_pct']}% | {v['process_changes']} |" for n, v in r["services"].items()]
    out += ["", "## Resource use (Sentinel's own processes)", "",
            f"- CPU: average {r['cpu']['avg_pct']}% of one core, 95th percentile {r['cpu']['p95_pct']}%, "
            f"peak {r['cpu']['max_pct']}%",
            f"- Memory: peak {r['memory']['max_mb']} MB, first-to-last-day change {r['memory']['growth_mb']:+} MB, "
            f"most handles/files open {r['memory']['max_handles']}",
            f"- Data folder: {r['disk']['data_mb_now']} MB now, grew {r['disk']['data_growth_mb']} MB; lowest free "
            f"disk {r['disk']['min_free_mb']} MB", ""]
    if r["reboots"]:
        out += ["## Reboots", ""] + [f"- {x['at']}: first sample {x['first_sample_after_s']}s after boot, all services "
                                    f"up after {x.get('services_up_after_s')}s" for x in r["reboots"]] + [""]
    if r["sleeps"] or r["gaps"]:
        out += ["## Sleeps and gaps", ""] + [f"- sleep at {x['at']} for ~{x['minutes']} min" for x in r["sleeps"]] + \
               [f"- gap at {x['at']}: no sample for {x['minutes']} min (asleep on a clock that kept counting, the "
                f"machine was off, or the scheduler was stalled)" for x in r["gaps"]] + [""]
    if r["crash_tests"]:
        out += ["## Crash tests", ""] + [f"- {_iso(x['epoch'])} killed {x['service']} (pid {x['old_pid']}): "
                                        + (f"back as pid {x['new_pid']} after {x['recovered_seconds']}s"
                                           if x["recovered_seconds"] is not None else
                                           f"NOT back within {x['waited']}s") for x in r["crash_tests"]] + [""]
    a = r["alerts"]
    out += ["## Alerts during the soak", "", f"{a['total']} alert(s): {a['real']} real, {a['false']} false alarm(s), "
            f"{a['unlabelled']} not reviewed. ({a['notices']} information-only notice(s), such as \"report ready\", "
            "are not alarms and are not counted.)", ""]
    out += [f"- #{x['id']} {x['first_at']} [{x['severity']}] {x['title']}: {x['verdict'] or 'NOT REVIEWED'}"
            + (f" ({x['note']})" if x.get("note") else "") for x in a["list"][:200]]
    if r["notes"]:
        out += ["", "## Operator notes", ""] + [f"- {_iso(n['epoch'])}: {n['text']}" for n in r["notes"]]
    out += ["", "## What this does and does not show", "",
            "- Measured on this one machine only. It shows how Sentinel behaved here, not everywhere.",
            "- Sleep detection relies on the monotonic clock stopping during sleep (Linux, macOS). On Windows a "
            "sleep may appear as a gap instead.",
            "- CPU and memory are Sentinel's own processes. Work they cause elsewhere (e.g. antivirus scanning "
            "Sentinel's writes) is not counted.",
            "- False-alarm numbers are only as good as the labels the operator gave each alert.", ""]
    return "\n".join(out)


def write_report(cfg: Config, db: Database, out: Path | None = None) -> tuple[Path, Path, dict[str, Any]]:
    r = analyze(cfg, db)
    out = out or soak_dir(cfg)
    out.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M")
    md, js = out / f"soak-report-{stamp}.md", out / f"soak-report-{stamp}.json"
    md.write_text(report_markdown(r), encoding="utf-8")
    js.write_text(json.dumps(r, indent=1, default=str), encoding="utf-8")
    return md, js, r
