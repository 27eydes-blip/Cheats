"""Real-service end-to-end check (Phase 3D item 1). Run by CI on Linux, Windows and macOS runners, as root or
administrator, AFTER the platform installer has installed the bundle with its services:

    python packaging/service_e2e.py --exe <installed sentinel> --config <sentinel.toml> --prefix <program dir>
                                    --protect <protected dir> --report service-e2e.json

It drives the *installed* services. Nothing is mocked and nothing is started by this script except through the
OS service manager. The steps:
1. Wait for real heartbeats from the canary watcher, the scheduler and the file watcher.
2. Touch a canary (read, then write if reads are not seen) and wait for the canary alert.
3. Drop the EICAR test string into the protected folder and wait for the file watcher to quarantine it.
4. Kill the file watcher's process and wait for the service manager to restart it.
5. Run `sentinel doctor` WITHOUT the installer's environment, so it sees what the services see.

Uninstall and the "nothing left behind" check are run by a second call with ``--after-uninstall``.

Every step is recorded (pass, fail or "not supported here", with timings) in a JSON report, and the script exits
1 if any required step failed. Only EICAR and synthetic files are used. Alerts go to the dry-run transport.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import sqlite3
import subprocess  # nosec B404 - runs the installed sentinel and OS service tools with fixed argv
import sys
import time
import tomllib
from pathlib import Path
from typing import Any

EICAR = (b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")
HEARTBEATS = ("canary-watcher", "scheduler", "file-watcher")
OS = {"linux": "linux", "darwin": "macos", "win32": "windows"}.get(sys.platform, sys.platform)

report: dict[str, Any] = {"platform": OS, "os": platform.platform(), "steps": [], "ok": True}


def step(name: str, ok: bool | None, detail: str, seconds: float | None = None, required: bool = True) -> None:
    """ok=None: not supported on this platform (recorded, not a failure)."""
    status = "pass" if ok else ("n/a" if ok is None else "FAIL")
    report["steps"].append({"step": name, "status": status, "detail": detail, "seconds": seconds,
                            "required": required})
    if ok is False and required:
        report["ok"] = False
    print(f"[{status:4}] {name}: {detail}" + (f" ({seconds:.1f}s)" if seconds is not None else ""), flush=True)


def clean_env() -> dict[str, str]:
    """The environment a service gets: none of the installer's secrets."""
    return {k: v for k, v in os.environ.items() if not k.startswith("GLEYDE_")}


def run(cmd: list[str], env: dict[str, str] | None = None, timeout: float = 300) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=timeout, check=False)  # nosec B603


class State:
    def __init__(self, config: Path):
        cfg = tomllib.loads(config.read_text(encoding="utf-8"))
        data = Path(cfg.get("data_dir", ".sentinel"))
        self.data_dir = data if data.is_absolute() else (config.parent / data)
        self.db_path = self.data_dir / "sentinel.db"

    def query(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        if not self.db_path.exists():
            return []
        con = sqlite3.connect(f"file:{self.db_path.as_posix()}?mode=ro", uri=True, timeout=10)
        con.row_factory = sqlite3.Row
        try:
            return [dict(r) for r in con.execute(sql, params)]
        except sqlite3.OperationalError:
            return []
        finally:
            con.close()

    def heartbeats(self) -> dict[str, dict[str, Any]]:
        return {r["name"]: r for r in self.query("SELECT * FROM heartbeats")}


def wait(fn, timeout: float, interval: float = 2.0):
    end = time.monotonic() + timeout
    while True:
        v = fn()
        if v or time.monotonic() > end:
            return v
        time.sleep(interval)


def fresh(hb: dict[str, Any] | None, since: float) -> bool:
    return bool(hb and hb.get("updated_epoch") and hb["updated_epoch"] >= since and not hb.get("stopped_at"))


def kill(pid: int) -> str:
    if OS == "windows":
        r = run(["taskkill", "/F", "/PID", str(pid)])
        return (r.stdout + r.stderr).strip()
    os.kill(pid, 9)
    return "SIGKILL sent"


def main_running(args: argparse.Namespace) -> None:
    st = State(Path(args.config))
    t0 = time.time()

    # 1. heartbeats
    start = time.monotonic()
    got = wait(lambda: all(fresh(st.heartbeats().get(n), t0 - 600) for n in HEARTBEATS) or None, args.timeout)
    hbs = st.heartbeats()
    step("heartbeats", bool(got), ", ".join(f"{n}: pid {hbs.get(n, {}).get('pid')} mode {hbs.get(n, {}).get('mode')}"
                                            for n in HEARTBEATS) + ("" if got else f"; seen: {sorted(hbs)}"),
         time.monotonic() - start)

    # 2. canary
    canaries = st.query("SELECT id, path FROM canaries WHERE active=1")
    if not canaries:
        step("canary alert", False, "no active canaries in the database")
    else:
        c = canaries[0]
        before = {r["id"] for r in st.query("SELECT id FROM canary_events")}
        start = time.monotonic()
        how = "read"
        Path(c["path"]).read_bytes()
        ev = wait(lambda: [r for r in st.query("SELECT * FROM canary_events") if r["id"] not in before], 45)
        if not ev:
            how = "write (the read was not seen)"
            with open(c["path"], "ab") as fh:
                fh.write(b" ")
            ev = wait(lambda: [r for r in st.query("SELECT * FROM canary_events") if r["id"] not in before], 90)
        alert = wait(lambda: st.query("SELECT id, severity, title FROM alerts WHERE source='canary'"), 60) if ev else []
        deliveries = st.query("SELECT channel, status FROM alert_deliveries WHERE alert_id=?",
                              (alert[0]["id"],)) if alert else []
        step("canary event", bool(ev), f"{how}: {[(e.get('event_type'), e.get('process')) for e in ev][:3]}",
             time.monotonic() - start)
        report["canary_trigger"] = how
        step("canary alert", bool(alert), f"{alert[:1]} deliveries {deliveries}")

    # 3. EICAR into the protected folder
    protect = Path(args.protect)
    target = protect / f"e2e-eicar-{int(t0)}.com"
    start = time.monotonic()
    target.write_bytes(EICAR)
    q = wait(lambda: st.query("SELECT id, original_path, status FROM quarantine WHERE original_path LIKE ?",
                              (f"%{target.name}",)), args.timeout)
    left = target.read_bytes() if target.exists() else b""
    step("EICAR quarantined by the file watcher", bool(q) and EICAR not in left,
         f"records {q}; file now {'a placeholder' if target.exists() else 'gone'}"
         f"{' (STILL EICAR)' if EICAR in left else ''}", time.monotonic() - start)
    qa = wait(lambda: st.query("SELECT id, severity FROM alerts WHERE source='quarantine'"), 120) if q else []
    step("quarantine alert", bool(qa), f"{qa[:1]}", required=False)
    if args.key_fingerprint:
        fp = st.query("SELECT value FROM settings WHERE key='vault_key_fingerprint'")
        got = fp[0]["value"] if fp else None
        step("vault uses the installer's key", got == args.key_fingerprint,
             f"vault key fingerprint {got}, installer's key {args.key_fingerprint}")

    # 4. kill the file watcher, wait for the service manager to restart it
    hb = st.heartbeats().get("file-watcher")
    if not hb or not hb.get("pid"):
        step("restart after kill", False, "no file-watcher heartbeat to kill")
    else:
        old = int(hb["pid"])
        killed_at = time.time()
        msg = kill(old)
        start = time.monotonic()
        new = wait(lambda: (lambda h: h if h and h.get("pid") and int(h["pid"]) != old
                            and h["updated_epoch"] >= killed_at else None)(st.heartbeats().get("file-watcher")),
                   args.restart_timeout, 5)
        if new:
            step("restart after kill", True, f"pid {old} killed ({msg}); restarted as pid {new['pid']}",
                 time.monotonic() - start)
        else:
            step("restart after kill", False, f"pid {old} killed ({msg}); no new process within "
                 f"{args.restart_timeout:.0f}s", time.monotonic() - start)

    # 5. doctor, as the services see it (no GLEYDE_* variables from the installer's shell)
    r = run([args.exe, "--config", args.config, "doctor", "--json"], env=clean_env())
    try:
        d = json.loads(r.stdout)
        checks = d.get("checks", d if isinstance(d, list) else [])
    except ValueError:
        checks = []
    fails = [c for c in checks if c.get("status") == "FAIL"]
    warns = [c for c in checks if c.get("status") == "WARN"]
    report["doctor"] = checks
    step("doctor (service view)", bool(checks) and not fails,
         f"exit {r.returncode}; FAIL: {[(c.get('id'), c.get('detail', c.get('message'))) for c in fails]}; "
         f"WARN: {[c.get('id') for c in warns]}" + ("" if checks else f"; output: {(r.stdout + r.stderr)[-400:]}"))


def leftovers(args: argparse.Namespace) -> list[str]:
    out = []
    prefix = Path(args.prefix)
    if prefix.exists():
        out.append(f"program folder still there: {prefix}")
    if OS == "linux":
        out += [str(p) for p in Path("/etc/systemd/system").glob("gleyde-sentinel*")]
        r = run(["systemctl", "list-units", "--all", "--no-legend", "gleyde-sentinel*"])
        out += [f"systemd unit: {line.strip()}" for line in r.stdout.splitlines() if line.strip()]
    elif OS == "macos":
        out += [str(p) for p in Path("/Library/LaunchDaemons").glob("com.gleyde.*")]
        for label in ("com.gleyde.sentinel.watcher", "com.gleyde.sentinel.files", "com.gleyde.sentinel.scheduler"):
            if run(["launchctl", "print", f"system/{label}"]).returncode == 0:
                out.append(f"launchd job still loaded: {label}")
    elif OS == "windows":
        for task in ("GleydeSentinelWatcher", "GleydeSentinelFiles", "GleydeSentinelScheduler"):
            if run(["schtasks", "/Query", "/TN", task]).returncode == 0:
                out.append(f"scheduled task still registered: {task}")
    try:
        import psutil

        pre = str(prefix.resolve()).lower()
        for p in psutil.process_iter(["pid", "exe"]):
            exe = (p.info.get("exe") or "").lower()
            if exe and exe.startswith(pre):
                out.append(f"process still running: pid {p.info['pid']} {p.info['exe']}")
    except ImportError:
        out.append("psutil not available: processes not checked")
    if args.launcher and Path(args.launcher).exists():
        out.append(f"launcher still there: {args.launcher}")
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--exe", required=True)
    ap.add_argument("--config", required=True)
    ap.add_argument("--prefix", required=True)
    ap.add_argument("--protect")
    ap.add_argument("--launcher")
    ap.add_argument("--timeout", type=float, default=240)
    ap.add_argument("--restart-timeout", type=float, default=150)
    ap.add_argument("--report", default="service-e2e.json")
    ap.add_argument("--key-fingerprint", help="fingerprint of the key given to the installer (sentinel.keystore)")
    ap.add_argument("--after-uninstall", action="store_true")
    args = ap.parse_args()
    path = Path(args.report)
    if args.after_uninstall:
        prev = json.loads(path.read_text()) if path.exists() else {"platform": OS, "steps": [], "ok": True}
        report.update(prev)
        left = leftovers(args)
        end = time.monotonic() + 60  # the service manager may take a moment to reap the processes
        while left and time.monotonic() < end:
            time.sleep(5)
            left = leftovers(args)
        step("uninstall leaves nothing behind", not left, "; ".join(left) or
             "no services, tasks, processes or program files (the state folder is kept on purpose)")
    else:
        try:
            main_running(args)
        except Exception as exc:  # noqa: BLE001 - recorded, so the report shows where it broke
            step("harness", False, f"{type(exc).__name__}: {exc}")
    path.write_text(json.dumps(report, indent=1, default=str))
    print(f"service e2e {OS}: {'OK' if report['ok'] else 'FAILED'}")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
