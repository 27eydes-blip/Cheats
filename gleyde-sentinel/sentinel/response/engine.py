"""Automatic response when a decoy trips: a tripwire-based response, not full blocking.

When the canary watcher records a decoy being changed, renamed or deleted, the engine watches for a
second, independent signal for ``window_seconds``. Only when one arrives does it act, at the level
the owner chose (see ``ResponseConfig``):

  1. alert only (the incident is still recorded)
  2. + copy the files changed in that window to a snapshot folder (evidence, partial recovery)
  3. + stop the program that touched the decoy, if it was identified exactly (never a guess)
  4. + cut the computer off the network (``sentinel response restore-network`` undoes it)

Safety rails:

* one weak signal never triggers anything: a read, a metadata change, or an event from an ignored
  program (search indexers, backup tools) does not count, and one decoy change alone does not
  either; it needs ``mass_change_files`` changed files or ``min_decoys`` decoys in the window;
* a program is only stopped when the operating system named it exactly (fanotify, or it had the
  decoy open), it is still running, it is the same process (start time, name), and it is not on the
  built-in or configured never-stop lists (system processes, Sentinel itself, its parent);
* after an action, ``cooldown_minutes`` pass before the next automatic action;
* ``dry_run`` (the default) records what WOULD have been done and does nothing;
* every decision and action goes to the tamper-evident audit log and the ``response_incidents`` table.

What it cannot do: it reacts after the decoy (and possibly other files) were already changed, it
cannot undo encryption, and ransomware that never touches a decoy is not seen by it at all.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys
import threading
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from sentinel import audit
from sentinel.config import Config
from sentinel.db import Database, utcnow
from sentinel.logutil import swallowed

# Decoy events that are strong enough to start watching for corroboration.
QUALIFYING = {"write_closed", "modified", "deleted", "moved"}
# Attribution methods that name the exact process (attribution.py); anything else is never stopped.
EXACT = {"fanotify", "open-files"}
LEVELS = {1: "alert only", 2: "alert + snapshot of changed files", 3: "alert + snapshot + stop the program",
          4: "alert + snapshot + stop the program + cut off the network"}
SYSTEM_NEVER_KILL = {
    # Windows
    "system", "system idle process", "smss.exe", "csrss.exe", "wininit.exe", "winlogon.exe", "services.exe",
    "lsass.exe", "svchost.exe", "explorer.exe", "dwm.exe", "fontdrvhost.exe", "msmpeng.exe", "searchindexer.exe",
    "spoolsv.exe", "taskhostw.exe", "registry", "memory compression",
    # macOS
    "kernel_task", "launchd", "windowserver", "loginwindow", "finder", "dock", "mds", "mds_stores", "mdworker",
    "backupd", "systemuiserver", "coreservicesd", "opendirectoryd",
    # Linux
    "systemd", "init", "kthreadd", "sshd", "dbus-daemon", "journald", "systemd-journald", "udevd", "systemd-udevd",
    "networkmanager", "polkitd", "gnome-shell", "xorg", "plasmashell",
}
# Program files under these folders are never moved to quarantine (operating system and installed apps).
SYSTEM_DIRS = ("/usr/", "/bin/", "/sbin/", "/lib", "/opt/", "/system/", "/library/", "/applications/",
               "c:\\windows\\", "c:\\program files")


@dataclass
class Signals:
    trip: dict[str, Any]
    decoys: list[str] = field(default_factory=list)
    changed_count: int = 0
    changed: list[tuple[str, float]] = field(default_factory=list)  # (path, mtime), newest first
    corroborated: bool = False
    reasons: list[str] = field(default_factory=list)


@dataclass
class Action:
    kind: str  # snapshot | stop_program | quarantine_program | isolate | none
    done: bool
    dry_run: bool
    detail: str
    data: dict[str, Any] = field(default_factory=dict)


def is_system_path(exe: str) -> bool:
    """Operating-system and installed-application program files are never moved to quarantine."""
    low = exe.lower()
    return low.startswith(SYSTEM_DIRS) or low.replace("/", "\\").startswith(SYSTEM_DIRS)


def _epoch(iso: str) -> float:
    t = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    return (t if t.tzinfo else t.replace(tzinfo=timezone.utc)).timestamp()


def default_killer(pid: int, name: str | None, not_after: float) -> tuple[bool, str]:
    """Stop one process after checking it is still the one that was seen."""
    import psutil

    try:
        p = psutil.Process(pid)
        if p.status() == psutil.STATUS_ZOMBIE:
            return False, f"process {pid} had already exited"
        if name and p.name() != name:
            return False, f"process {pid} is now {p.name()!r}, not {name!r} (number reused): left alone"
        if p.create_time() > not_after + 1:
            return False, f"process {pid} started after the decoy was touched (number reused): left alone"
        p.terminate()
        try:
            p.wait(timeout=3)
        except psutil.TimeoutExpired:
            p.kill()
            p.wait(timeout=3)
        return True, f"stopped {name or 'process'} (process {pid})"
    except psutil.NoSuchProcess:
        return False, f"process {pid} had already exited"
    except psutil.AccessDenied:
        return False, f"not allowed to stop process {pid} (Sentinel needs administrator rights)"
    except Exception as exc:  # noqa: BLE001
        return False, f"could not stop process {pid}: {exc}"


class ResponseEngine:
    def __init__(self, cfg: Config, db: Database, *, clock: Callable[[], float] = time.time,
                 sleep: Callable[[float], None] = time.sleep, poll: float = 0.25, scan_every: int = 4,
                 killer: Callable[[int, str | None, float], tuple[bool, str]] = default_killer,
                 runner: Callable[[list[str]], tuple[int, str]] | None = None,
                 alert: Callable[[str, list[str]], None] | None = None,
                 platform: str | None = None) -> None:
        self.cfg, self.db, self.clock, self.sleep, self.poll = cfg, db, clock, sleep, poll
        self.scan_every = max(1, scan_every)  # the folder scan is costly: only every Nth poll
        self.killer, self.runner, self.platform = killer, runner, platform
        self.alert = alert or self._send_alert
        self._lock = threading.Lock()
        self._watching: dict[str, Any] | None = None  # the incident being watched for corroboration
        self.threads: list[threading.Thread] = []

    @property
    def r(self):  # noqa: ANN201
        return self.cfg.response

    # ---- entry point (the canary watcher calls this for every recorded, non-suppressed event) ----
    def on_event(self, event: dict[str, Any]) -> None:
        if not self.r.enabled or event.get("suppressed"):
            return
        if event.get("event_type") not in QUALIFYING:
            return  # a read or metadata change is a weak signal on its own: alert only (done elsewhere)
        with self._lock:
            if self._watching is not None:
                return  # already watching this burst; the next assessment sees this event too
            self._watching = event
        t = threading.Thread(target=self._watch, args=(event,), name="response-window", daemon=True)
        self.threads.append(t)
        t.start()

    def _watch(self, trip: dict[str, Any]) -> None:
        try:
            self.watch(trip)
        except Exception:  # noqa: BLE001 - never take the watcher down
            swallowed("response engine")
        finally:
            with self._lock:
                self._watching = None

    def watch(self, trip: dict[str, Any]) -> dict[str, Any] | None:
        """Assess until corroborated or the window closes, then decide. Returns the incident row."""
        t0 = _epoch(trip["occurred_at"])
        end = t0 + float(self.r.window_seconds)
        n = 0
        while True:
            last = self.clock() >= end
            sig = self.assess(trip, self.clock(), scan=last or n % self.scan_every == 0)
            if sig.corroborated or last:
                if not sig.corroborated or sig.changed_count == 0:
                    sig = self.assess(trip, self.clock(), scan=True)  # full picture for the record and snapshot
                return self.respond(sig)
            n += 1
            self.sleep(self.poll)

    # ---- signals ---------------------------------------------------------------------------------
    def roots(self) -> list[str]:
        decoy_dirs = {str(Path(c["path"]).parent) for c in self.db.active_canaries()}
        out = []
        for p in [*self.cfg.realtime.paths, *self.r.watch_paths, *sorted(decoy_dirs)]:
            rp = os.path.realpath(os.path.expanduser(p))
            if os.path.isdir(rp) and not any(rp == o or rp.startswith(o + os.sep) for o in out):
                out = [o for o in out if not o.startswith(rp + os.sep)] + [rp]
        return out

    def changed_files(self, since: float, limit_scan: int = 200_000) -> list[tuple[str, float]]:
        decoys = {os.path.realpath(c["path"]) for c in self.db.active_canaries()}
        skip = os.path.realpath(self.cfg.data_dir)
        posix = os.name == "posix"
        out, seen = [], 0
        for root in self.roots():
            for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
                if os.path.realpath(dirpath).startswith(skip):
                    dirnames[:] = []
                    continue
                for n in filenames:
                    seen += 1
                    if seen > limit_scan:
                        return sorted(out, key=lambda x: -x[1])
                    p = os.path.join(dirpath, n)
                    if os.path.realpath(p) in decoys:
                        continue
                    try:
                        st = os.lstat(p)
                    except OSError:
                        continue
                    t = max(st.st_mtime, st.st_ctime) if posix else st.st_mtime  # rename/chmod bump ctime
                    if t >= since:
                        out.append((p, t))
        return sorted(out, key=lambda x: -x[1])

    def assess(self, trip: dict[str, Any], now: float, scan: bool = True) -> Signals:
        t0 = _epoch(trip["occurred_at"])
        w = float(self.r.window_seconds)
        since = t0 - w
        sig = Signals(trip=trip)
        rows = self.db.query("SELECT * FROM canary_events WHERE suppressed=0 ORDER BY id DESC LIMIT 5000")
        recent = [dict(r) for r in rows if since <= _epoch(r["occurred_at"]) <= min(now, t0 + w)
                  and r["event_type"] in QUALIFYING]
        sig.decoys = sorted({str(r["canary_id"] or r["path"]) for r in recent})
        changed = self.changed_files(since) if scan else []
        sig.changed_count, sig.changed = len(changed), changed
        if len(sig.decoys) >= self.r.min_decoys:
            sig.reasons.append(f"{len(sig.decoys)} decoy files changed within {int(w)} seconds")
        if sig.changed_count >= self.r.mass_change_files:
            sig.reasons.append(f"{sig.changed_count} files changed in the watched folders within {int(w)} seconds")
        sig.corroborated = bool(sig.reasons)
        sig.trip = {**trip, "_events": recent}
        return sig

    # ---- decision --------------------------------------------------------------------------------
    def _cooldown_left(self, now: float) -> float:
        last = self.db.get_setting("response:last_action_epoch")
        left = (float(last) + self.r.cooldown_minutes * 60 - now) if last else 0.0
        return max(0.0, left)

    def suspects(self, sig: Signals) -> tuple[list[dict[str, Any]], list[str]]:
        """Processes identified exactly by decoy events in the window, and notes on the ones left alone."""
        never = SYSTEM_NEVER_KILL | {n.lower() for n in self.r.never_kill} | {
            n.lower() for n in self.cfg.canary.ignore_processes}
        own = {os.getpid(), os.getppid(), 0, 1, 4}
        out, notes, seen = [], [], set()
        for ev in sig.trip.get("_events", []) or [sig.trip]:
            pid, name, method = ev.get("pid"), ev.get("process"), ev.get("attribution") or "none"
            if not pid or pid in seen:
                continue
            seen.add(pid)
            if method not in EXACT:
                notes.append(f"process {pid} ({name or '?'}) not stopped: identified by {method}, not exactly")
            elif pid in own:
                notes.append(f"process {pid} not stopped: it is Sentinel itself or a system process")
            elif (name or "").lower() in never:
                notes.append(f"{name} (process {pid}) not stopped: on the never-stop list")
            else:
                out.append(ev)
        if not seen:
            notes.append("no program was identified, so none can be stopped")
        return out, notes

    def respond(self, sig: Signals) -> dict[str, Any]:
        now = self.clock()
        level, dry = int(self.r.level), bool(self.r.dry_run)
        actions: list[Action] = []
        notes: list[str] = []
        status = "alert only"
        if not sig.corroborated:
            status = "not corroborated"
            notes.append("one decoy changed and nothing else agreed within the window: no automatic action")
        elif level == 1:
            notes.append("level 1: alert only")
        elif (left := self._cooldown_left(now)) > 0:
            status = "cooldown"
            notes.append(f"an automatic action ran recently: no new action for another {int(left // 60) + 1} min")
        else:
            status = "dry run" if dry else "acted"
            actions += self._snapshot(sig, dry)
            if level >= 3:
                sus, why = self.suspects(sig)
                notes += why
                for ev in sus:
                    actions += self._stop(ev, dry)
            if level >= 4:
                actions.append(self._isolate(sig, dry))
            if not dry:
                self.db.set_setting("response:last_action_epoch", str(now))
        row = self._record(sig, level, dry, status, actions, notes)
        self._announce(row, sig, actions, notes)
        return row

    # ---- actions ---------------------------------------------------------------------------------
    def _snapshot(self, sig: Signals, dry: bool) -> list[Action]:
        files = [p for p, _ in sig.changed][: self.r.snapshot_max_files]
        if dry:
            return [Action("snapshot", False, True, f"would copy {len(files)} recently changed file(s) to a snapshot")]
        dest = self.cfg.data_dir / "response" / "incidents" / time.strftime("%Y%m%d-%H%M%S") / "files"
        dest.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(dest.parent, 0o700)
        except OSError:
            pass
        budget = self.r.snapshot_max_mb * 1024 * 1024
        manifest, copied, skipped = [], 0, 0
        for p in files:
            try:
                st = os.lstat(p)
                if not os.path.isfile(p) or os.path.islink(p) or st.st_size > budget:
                    skipped += 1
                    continue
                rel = Path(os.path.splitdrive(os.path.abspath(p))[1].lstrip("\\/"))
                target = dest / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(p, target, follow_symlinks=False)
                budget -= st.st_size
                h = hashlib.sha256(target.read_bytes()).hexdigest()
                manifest.append({"path": p, "size": st.st_size, "sha256": h, "mtime": st.st_mtime})
                copied += 1
            except OSError:
                skipped += 1
        (dest.parent / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
        a = Action("snapshot", True, False, f"copied {copied} recently changed file(s) to {dest.parent}"
                   + (f" ({skipped} skipped)" if skipped else ""), {"folder": str(dest.parent), "copied": copied})
        audit.record(self.db, "response_action", "response", action="snapshot", folder=str(dest.parent),
                     copied=copied, skipped=skipped)
        return [a]

    def _stop(self, ev: dict[str, Any], dry: bool) -> list[Action]:
        pid, name = int(ev["pid"]), ev.get("process")
        what = f"{name or 'program'} (process {pid}, {ev.get('exe') or 'path unknown'})"
        if dry:
            return [Action("stop_program", False, True, f"would stop {what}", {"pid": pid})]
        ok, msg = self.killer(pid, name, _epoch(ev["occurred_at"]))
        audit.record(self.db, "response_action", "response", action="stop_program", pid=pid, process=name,
                     exe=ev.get("exe"), done=ok, result=msg)
        out = [Action("stop_program", ok, False, msg, {"pid": pid})]
        exe = ev.get("exe") or ""
        if ok and exe and not is_system_path(exe) and os.path.isfile(exe):
            out.append(self._quarantine_program(exe))
        return out

    def _quarantine_program(self, exe: str) -> Action:
        try:
            from sentinel.quarantine.vault import QuarantineVault

            item = QuarantineVault(self.cfg, self.db).quarantine(exe, 100, ["stopped after touching a decoy file"])
            audit.record(self.db, "quarantine", "response", path=exe, id=item.id, reason="response engine")
            return Action("quarantine_program", True, False, f"moved the program file {exe} to quarantine "
                          f"(id {item.id})", {"id": item.id})
        except Exception as exc:  # noqa: BLE001 - e.g. no quarantine key: report, carry on
            return Action("quarantine_program", False, False, f"could not quarantine {exe}: {exc}")

    def _isolate(self, sig: Signals, dry: bool) -> Action:
        from sentinel.response import isolation as ISO

        if dry:
            return Action("isolate", False, True, "would cut this computer off the network")
        # Tell people first: once isolated, no alert can leave this computer.
        self.alert("Sentinel is cutting this computer off the network",
                   ["Possible ransomware: decoy files and many other files changed.",
                    *sig.reasons, "Undo: sentinel response restore-network (as administrator)"])
        self._wait_for_delivery(20.0)
        try:
            state = ISO.isolate(self.cfg, self.runner, self.platform)
            audit.record(self.db, "network_isolated", "response", platform=state.get("platform"),
                         applied=state.get("applied"))
            return Action("isolate", True, False, "cut this computer off the network "
                          "(undo: sentinel response restore-network)", {"state": state})
        except Exception as exc:  # noqa: BLE001
            audit.record(self.db, "response_action", "response", action="isolate", done=False, result=str(exc))
            return Action("isolate", False, False, f"could not cut the computer off the network: {exc}")

    def _wait_for_delivery(self, limit: float) -> None:
        end = time.monotonic() + limit
        while time.monotonic() < end:
            n = self.db.query_one("SELECT COUNT(*) n FROM alert_deliveries WHERE status IN ('queued','sending',"
                                  "'in_flight') AND attempts=0")
            if not n or not n["n"]:
                return
            self.sleep(0.5)

    # ---- records and alerts ----------------------------------------------------------------------
    def _record(self, sig: Signals, level: int, dry: bool, status: str, actions: list[Action],
                notes: list[str]) -> dict[str, Any]:
        trip = {k: v for k, v in sig.trip.items() if k != "_events" and k != "cmdline"}
        signals = {"reasons": sig.reasons, "decoys": len(sig.decoys), "changed_files": sig.changed_count,
                   "corroborated": sig.corroborated}
        cur = self.db.execute(
            "INSERT INTO response_incidents(at, epoch, trigger_event_id, level, dry_run, corroborated, status,"
            " signals, actions, notes, trigger) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (utcnow(), self.clock(), trip.get("id"), level, int(dry), int(sig.corroborated), status,
             json.dumps(signals), json.dumps([asdict(a) for a in actions], default=str), json.dumps(notes),
             json.dumps(trip, default=str)))
        audit.record(self.db, "response_incident", "response", incident=cur.lastrowid, level=level, dry_run=dry,
                     status=status, reasons=sig.reasons, decoy=trip.get("path"),
                     actions=[{"kind": a.kind, "done": a.done, "dry_run": a.dry_run, "detail": a.detail}
                              for a in actions], notes=notes)
        return dict(self.db.query_one("SELECT * FROM response_incidents WHERE id=?", (cur.lastrowid,)))

    def _announce(self, row: dict[str, Any], sig: Signals, actions: list[Action], notes: list[str]) -> None:
        if row["status"] == "not corroborated":
            return  # the decoy alert itself already went out
        head = {"dry run": "Automatic response (DRY RUN, nothing was done)", "acted": "Automatic response taken",
                "cooldown": "Automatic response held back (cooldown)", "alert only": "Possible ransomware"}
        lines = [*sig.reasons]
        lines += [(a.detail[:1].upper() + a.detail[1:]) if a.dry_run else ("Done: " if a.done else "FAILED: ") + a.detail
                  for a in actions]
        lines += [f"Note: {n}" for n in notes]
        lines.append("This is a tripwire-based response: it acts after files were already changed and cannot "
                     "undo encryption. Check the computer and your backups.")
        try:
            self.alert(f"{head.get(row['status'], 'Automatic response')} (incident {row['id']})", lines)
        except Exception:  # noqa: BLE001
            swallowed("response alert")

    def _send_alert(self, title: str, lines: list[str]) -> None:
        from sentinel.alerts.engine import AlertEngine, AlertInput

        AlertEngine(self.cfg, self.db).raise_alert(AlertInput("response", title, title, lines, "critical"))


def describe_level(level: int) -> str:
    return LEVELS.get(level, "?")


def platform_can_stop() -> bool:
    return sys.platform.startswith("linux") or sys.platform in ("darwin", "win32")
