"""Phase 3: automatic response when a decoy trips.

Unit tests drive the engine with a fake clock, killer and firewall runner. The end-to-end tests run a
real canary watcher with a synthetic "ransomware" process (it XORs and renames files in a temp folder;
nothing outside the test folder is touched) and several kinds of normal software, and check that only
the ransomware is stopped. No real firewall rule is ever applied: isolation goes through a stand-in
runner, and the Linux ruleset is only syntax-checked with ``nft -c``.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from sentinel import audit, cli, doctor
from sentinel.canary import CanaryWatcher, deploy
from sentinel.config import Config, load_config
from sentinel.response import ResponseEngine
from sentinel.response import engine as E
from sentinel.response import isolation as ISO
from tests.test_attribution import fanotify_ok

LINUX = sys.platform.startswith("linux")
needs_fanotify = pytest.mark.skipif(not fanotify_ok(), reason="exact attribution needs Linux fanotify (root)")


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


class World:
    """An engine wired to fakes: a clock that sleep() advances, a recording killer and runner."""

    def __init__(self, cfg: Config, db, tmp_path: Path, *, level=3, dry=False, platform="linux"):
        cfg.response.enabled, cfg.response.level, cfg.response.dry_run = True, level, dry
        self.share = tmp_path / "share"
        self.share.mkdir(exist_ok=True)
        cfg.realtime.paths = [str(self.share)]
        self.cfg, self.db = cfg, db
        self.decoys = deploy(cfg, db, self.share)
        self.now = time.time()
        self.killed, self.cmds, self.alerts = [], [], []
        self.kill_result = (True, "stopped")
        self.runner_rc = 0
        self.engine = ResponseEngine(cfg, db, clock=lambda: self.now, sleep=self._sleep, poll=1.0,
                                     killer=self._kill, runner=self._run, alert=self._alert, platform=platform)

    def _sleep(self, s):
        self.now += s

    def _kill(self, pid, name, not_after):
        self.killed.append((pid, name))
        return self.kill_result

    def _run(self, cmd):
        self.cmds.append(cmd)
        return (self.runner_rc, "Token : 4242" if cmd[-1] == "-E" else "")

    def _alert(self, title, lines):
        self.alerts.append((title, lines))

    def trip(self, i=0, event="write_closed", pid=4321, process="locker.exe", method="fanotify", ago=0.0,
             exe="/home/u/Downloads/locker.exe", suppressed=0):
        c = self.decoys[i]
        when = iso(datetime.fromtimestamp(self.now - ago, timezone.utc))
        cur = self.db.execute(
            "INSERT INTO canary_events(canary_id, token, path, event_type, occurred_at, pid, process, exe, username,"
            " attribution, suppressed) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (c.id, c.token, c.path, event, when, pid, process, exe, "frontdesk", method, suppressed))
        return dict(self.db.query_one("SELECT * FROM canary_events WHERE id=?", (cur.lastrowid,)))

    def mass_change(self, n=40):
        d = self.share / "Clients"
        d.mkdir(exist_ok=True)
        for k in range(n):
            f = d / f"file{k:03d}.pdf.locked"
            f.write_bytes(os.urandom(64))
            os.utime(f, (self.now, self.now))  # changed "now" on the engine's (fake) clock


# ---- the rules -----------------------------------------------------------------------------------
def test_off_by_default(cfg: Config, db, tmp_path):
    assert Config().response.enabled is False and Config().response.dry_run is True
    deploy(cfg, db, tmp_path / "s")
    assert CanaryWatcher(cfg, db, attribute_processes=False).responder is None


def test_weak_signals_never_start_anything(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path)
    w.mass_change()
    for ev in (w.trip(event="opened"), w.trip(event="read_closed"), w.trip(event="metadata_changed"),
               w.trip(event="copy_detected"), w.trip(event="write_closed", suppressed=1)):
        w.engine.on_event(ev)
    assert w.engine.threads == [] and db.query("SELECT * FROM response_incidents") == []


def test_one_decoy_change_alone_is_not_enough(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path)
    row = w.engine.watch(w.trip())
    assert row["status"] == "not corroborated" and not row["corroborated"]
    assert json.loads(row["actions"]) == [] and w.killed == [] and w.cmds == []
    assert w.now >= time.time() + cfg.response.window_seconds - 2  # it waited out the whole window
    assert w.alerts == []  # the decoy alert itself already went out; nothing extra


def test_decoy_plus_mass_changes_stops_the_program_and_snapshots(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=3)
    w.mass_change(40)
    row = w.engine.watch(w.trip())
    acts = json.loads(row["actions"])
    assert row["status"] == "acted" and row["corroborated"]
    assert w.killed == [(4321, "locker.exe")]
    snap = next(a for a in acts if a["kind"] == "snapshot")
    assert snap["done"] and snap["data"]["copied"] == 40
    manifest = json.loads((Path(snap["data"]["folder"]) / "manifest.json").read_text())
    assert len(manifest) == 40 and all(len(m["sha256"]) == 64 for m in manifest)
    assert not any(Path(m["path"]).name.startswith(("Payroll", "20")) for m in manifest)  # decoys not copied
    assert w.cmds == []  # level 3: no isolation
    title, lines = w.alerts[-1]
    assert "Automatic response taken" in title and any("40 files changed" in l for l in lines)
    assert any("cannot undo encryption" in l for l in lines)
    events = [r["event"] for r in db.query("SELECT event FROM audit_log ORDER BY id")]
    assert {"response_incident", "response_action"} <= set(events)
    assert audit.verify(db).ok


def test_two_decoys_corroborate_each_other(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=3)
    w.trip(1)
    row = w.engine.watch(w.trip(0))
    assert row["status"] == "acted" and "2 decoy files changed" in row["signals"]


def test_later_corroboration_inside_the_window_counts(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=3)
    ev = w.trip()
    orig = w._sleep

    def sleep(s):
        orig(s)
        if w.now - time.time() > 5 and not (w.share / "Clients").exists():
            w.mass_change(30)  # the ransomware gets going a few seconds after the decoy

    w.engine.sleep = sleep
    row = w.engine.watch(ev)
    assert row["status"] == "acted" and w.killed


def test_dry_run_logs_but_does_nothing(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=4, dry=True)
    w.mass_change()
    row = w.engine.watch(w.trip())
    acts = json.loads(row["actions"])
    assert row["status"] == "dry run" and w.killed == [] and w.cmds == []
    assert {a["kind"] for a in acts} == {"snapshot", "stop_program", "isolate"}
    assert all(a["dry_run"] and not a["done"] for a in acts)
    assert not (cfg.data_dir / "response" / "incidents").exists() and ISO.is_isolated(cfg) is None
    assert "DRY RUN" in w.alerts[-1][0] and any(l.startswith("Would stop") for l in w.alerts[-1][1])
    assert db.get_setting("response:last_action_epoch") is None  # a dry run starts no cooldown


def test_guessed_identity_is_never_stopped(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=3)
    w.mass_change()
    row = w.engine.watch(w.trip(method="snapshot-cmdline"))
    assert w.killed == [] and "not exactly" in row["notes"]


@pytest.mark.parametrize("name,extra", [("explorer.exe", []), ("svchost.exe", []), ("Finder", []),
                                        ("systemd", []), ("QuickBooks.exe", ["quickbooks.exe"]),
                                        ("tracker-miner-fs-3", [])])
def test_never_stop_lists(cfg: Config, db, tmp_path, name, extra):
    cfg.response.never_kill = extra
    w = World(cfg, db, tmp_path, level=3)
    w.mass_change()
    row = w.engine.watch(w.trip(process=name))
    assert w.killed == [] and "never-stop list" in row["notes"]


def test_sentinel_itself_and_its_parent_are_never_stopped(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=3)
    w.mass_change()
    w.trip(1, pid=os.getppid(), process="bash")
    w.engine.watch(w.trip(pid=os.getpid(), process="python"))
    assert w.killed == []


def test_unidentified_program_cannot_be_stopped(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=3)
    w.mass_change()
    row = w.engine.watch(w.trip(pid=None, process=None, method="none"))
    assert row["status"] == "acted" and w.killed == [] and "no program was identified" in row["notes"]


def test_cooldown_holds_back_a_second_action(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=3)
    w.mass_change()
    assert w.engine.watch(w.trip())["status"] == "acted"
    w.now += 20  # well inside the 60 s window: exactly 60 s sat on the edge, and NTFS rounding (Windows has no
    row = w.engine.watch(w.trip(pid=9999))  # ctime fallback) put the files a hair outside it on a CI runner
    assert row["status"] == "cooldown" and w.killed == [(4321, "locker.exe")]
    assert "Automatic response held back" in w.alerts[-1][0]
    w.now += cfg.response.cooldown_minutes * 60
    w.mass_change(30)
    assert w.engine.watch(w.trip(pid=7777))["status"] == "acted"


def test_level_one_records_but_never_acts(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=1)
    w.mass_change()
    row = w.engine.watch(w.trip())
    assert row["status"] == "alert only" and json.loads(row["actions"]) == [] and w.killed == []
    assert "Possible ransomware" in w.alerts[-1][0]


def test_level_two_snapshots_but_never_stops(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=2)
    w.mass_change(10)
    w.trip(1)
    row = w.engine.watch(w.trip())
    assert [a["kind"] for a in json.loads(row["actions"])] == ["snapshot"] and w.killed == []


def test_snapshot_limits(cfg: Config, db, tmp_path):
    cfg.response.snapshot_max_files = 7
    w = World(cfg, db, tmp_path, level=2)
    w.mass_change(30)
    row = w.engine.watch(w.trip())
    assert json.loads(row["actions"])[0]["data"]["copied"] == 7


def test_program_file_quarantined_only_outside_system_folders(cfg: Config, db, tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(E.ResponseEngine, "_quarantine_program",
                        lambda self, exe: calls.append(exe) or E.Action("quarantine_program", True, False, exe))
    w = World(cfg, db, tmp_path, level=3)
    w.mass_change()
    evil = tmp_path / "Downloads" / "locker.exe"
    evil.parent.mkdir()
    evil.write_bytes(b"MZ")
    w.engine.watch(w.trip(exe=str(evil)))
    assert calls == [str(evil)]
    assert E.is_system_path("/usr/bin/python3") and E.is_system_path("C:\\Windows\\System32\\x.exe")
    assert E.is_system_path("c:/program files/app/x.exe") and not E.is_system_path(str(evil))


# ---- network isolation (stand-in runner only) ----------------------------------------------------
def test_level_four_isolates_after_alerting_and_restore_undoes_it(cfg: Config, db, tmp_path, capsys, monkeypatch):
    w = World(cfg, db, tmp_path, level=4)
    w.mass_change()
    row = w.engine.watch(w.trip())
    acts = {a["kind"]: a for a in json.loads(row["actions"])}
    assert acts["isolate"]["done"]
    assert w.alerts[0][0] == "Sentinel is cutting this computer off the network"  # told first
    assert w.cmds == [["nft", "-f", str(cfg.data_dir / "response" / "nft-isolate.conf")]]
    assert (cfg.data_dir / "response" / "nft-isolate.conf").read_text() == ISO.NFT_RULESET
    assert ISO.is_isolated(cfg)["platform"] == "linux"
    checks = {c.id: c for c in doctor.check_response(cfg, db, time.time())}
    assert checks["response.isolated"].status == doctor.FAIL
    assert any("NETWORK ISOLATED" in p for p in __import__("sentinel.status", fromlist=["x"]).collect_status(
        cfg, db)["problems"])
    ran = []
    monkeypatch.setattr(ISO, "run", lambda cmd: ran.append(cmd) or (0, ""))
    assert cli.cmd_response_restore(cfg, SimpleNamespace(actor="tech")) == 0
    assert ran == [["nft", "delete", "table", "inet", "gleyde_isolate"]] and ISO.is_isolated(cfg) is None
    assert "Network restored" in capsys.readouterr().out
    assert db.query("SELECT actor FROM audit_log WHERE event='network_restored'")[0]["actor"] == "tech"
    assert audit.verify(db).ok


def test_isolation_failure_rolls_back_and_is_reported(cfg: Config, db, tmp_path):
    w = World(cfg, db, tmp_path, level=4)
    w.runner_rc = 1
    w.mass_change()
    row = w.engine.watch(w.trip())
    iso_act = next(a for a in json.loads(row["actions"]) if a["kind"] == "isolate")
    assert not iso_act["done"] and "administrator" in iso_act["detail"]
    assert w.cmds[-1] == ["nft", "delete", "table", "inet", "gleyde_isolate"]  # rolled back
    assert ISO.is_isolated(cfg) is None and any(l.startswith("FAILED: could not cut") for l in w.alerts[-1][1])


def test_windows_and_mac_plans(cfg: Config, tmp_path):
    cmds = []

    def runner(cmd):
        cmds.append(cmd)
        return 0, "pf enabled\nToken : 1234567890" if cmd[-1] == "-E" else ""

    st = ISO.isolate(cfg, runner, "win32")
    assert all(c[:4] == ["netsh", "advfirewall", "firewall", "add"] for c in cmds) and len(cmds) == 2
    assert any("dir=out" in c for c in cmds) and any("dir=in" in c for c in cmds)
    assert all(c[3] == "delete" for c in st["restore"])
    assert ISO.restore(cfg, lambda c: (1, "No rules match the specified criteria."))["restored"]  # already gone
    cmds.clear()
    st = ISO.isolate(cfg, runner, "darwin")
    assert cmds[0][:3] == ["pfctl", "-a", ISO.PF_ANCHOR] and cmds[1] == ["pfctl", "-E"]
    assert ["pfctl", "-X", "1234567890"] in st["restore"]
    assert (cfg.data_dir / "response" / "pf-isolate.conf").read_text().startswith("block drop all")
    assert not ISO.restore(cfg, lambda c: (1, "permission denied"))["restored"] and ISO.is_isolated(cfg)
    with pytest.raises(ISO.IsolationError):
        ISO.plan(cfg, "sunos5")


@pytest.mark.skipif(not (LINUX and shutil.which("nft")), reason="needs nft")
def test_linux_ruleset_is_valid_nftables(tmp_path):
    f = tmp_path / "r.conf"
    f.write_text(ISO.NFT_RULESET)
    r = subprocess.run(["nft", "-c", "-f", str(f)], capture_output=True, text=True)  # -c: check only, applies nothing
    if r.returncode != 0 and "Operation not permitted" in r.stderr:
        pytest.skip("nft check needs CAP_NET_ADMIN")
    assert r.returncode == 0, r.stderr


def test_restore_when_not_isolated(cfg: Config, db, capsys):
    assert cli.cmd_response_restore(cfg, SimpleNamespace(actor="")) == 0
    assert "not isolated" in capsys.readouterr().out


# ---- config, CLI, doctor -------------------------------------------------------------------------
def test_config_validation(tmp_path):
    p = tmp_path / "s.toml"
    p.write_text('data_dir = "st"\n[response]\nenabled = true\nlevel = 4\ndry_run = false\n')
    r = load_config(p).response
    assert r.enabled and r.level == 4 and not r.dry_run
    for bad in ("level = 5", "level = 0", "window_seconds = 1", "mass_change_files = 1", "min_decoys = 1",
                "cooldown_minutes = 0", "snapshot_max_files = 0"):
        p.write_text(f'data_dir = "st"\n[response]\n{bad}\n')
        with pytest.raises(ValueError, match=r"\[response\]"):
            load_config(p)


def test_status_cli_and_doctor(cfg: Config, db, tmp_path, capsys):
    assert doctor.check_response(cfg, db, time.time())[0].detail.startswith("off")
    w = World(cfg, db, tmp_path, level=3, dry=True)
    w.mass_change()
    w.engine.watch(w.trip())
    cli.cmd_response_status(cfg, SimpleNamespace(last=5, json=False))
    out = capsys.readouterr().out
    assert "level 3" in out and "DRY RUN" in out and "would stop locker.exe" in out
    c = doctor.check_response(cfg, db, time.time())[0]
    assert c.status == doctor.PASS and "DRY RUN" in c.detail


def test_default_killer_checks_identity(tmp_path):
    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    try:
        time.sleep(0.2)
        import psutil

        real = psutil.Process(p.pid).name()
        ok, msg = E.default_killer(p.pid, "notepad.exe", time.time())
        assert not ok and "number reused" in msg and p.poll() is None
        ok, msg = E.default_killer(p.pid, real, time.time() - 3600)  # started after the event: not it
        assert not ok and "started after" in msg and p.poll() is None
        ok, msg = E.default_killer(p.pid, real, time.time())
        assert ok and p.wait(timeout=5) is not None
        ok, msg = E.default_killer(p.pid, real, time.time())
        assert not ok and "already exited" in msg
    finally:
        if p.poll() is None:
            p.kill()


# ---- end to end: a real watcher, synthetic ransomware, normal software ---------------------------
RANSOMWARE = r"""
import os, sys, time
root = sys.argv[1]
done = 0
for dirpath, dirs, files in os.walk(root):
    dirs.sort()
    for n in sorted(files):
        p = os.path.join(dirpath, n)
        if p.endswith(".locked"):
            continue
        with open(p, "r+b") as f:
            data = f.read()
            f.seek(0)
            f.write(bytes(b ^ 0x5A for b in data))
            time.sleep(0.03)
        os.rename(p, p + ".locked")
        done += 1
        print(done, flush=True)
"""


def live_world(cfg: Config, db, tmp_path: Path, level=3, dry=False, files=150, decoys=None):
    share = tmp_path / "office"
    (share / "Clients").mkdir(parents=True)
    old = time.time() - 30 * 86400  # existing office files: last changed a month ago
    for k in range(files):
        f = share / "Clients" / f"invoice_{k:04d}.pdf"
        f.write_bytes(os.urandom(2048))
        os.utime(f, (old, old))
    if decoys:
        cfg.canary.bait_files = decoys
    cfg.realtime.paths = [str(share)]
    cfg.canary.office_type = "accounting"
    cfg.response.enabled, cfg.response.level, cfg.response.dry_run = True, level, dry
    cfg.response.window_seconds = 10
    deploy(cfg, db, share)
    # The engine counts ctime too (renames bump it), which a test cannot backdate: let the files we
    # just made age out of the window, so only what the test program does afterwards counts.
    time.sleep(cfg.response.window_seconds + 1)
    return share


def wait_until(fn, timeout):
    end = time.time() + timeout
    while time.time() < end:
        v = fn()
        if v:
            return v
        time.sleep(0.1)
    return fn()


def run_ransomware(cfg, db, share, timeout=60):
    """Start the watcher, run the synthetic ransomware, return (files it finished, total, incident)."""
    w = CanaryWatcher(cfg, db)
    w.start()
    try:
        time.sleep(0.3)
        proc = subprocess.Popen([sys.executable, "-c", RANSOMWARE, str(share)], stdout=subprocess.PIPE, text=True)
        out, _ = proc.communicate(timeout=timeout)
        row = wait_until(lambda: db.query_one("SELECT * FROM response_incidents"), 35)
    finally:
        w.stop()
    total = len([p for p in share.rglob("*") if p.is_file()])
    done = int((out.split() or ["0"])[-1])
    return proc, done, total, row


# The engine's killer reaps the stopped process itself (it runs in the test's own process, the parent),
# so Popen's exit code is not reliable here: progress is measured by the count the program printed.
@needs_fanotify
@pytest.mark.parametrize("decoys", [None, ["Payroll Master.xlsx"]], ids=["several-decoys", "one-decoy+mass-change"])
def test_simulated_ransomware_is_stopped(cfg: Config, db, tmp_path, decoys):
    share = live_world(cfg, db, tmp_path, level=3, decoys=decoys)
    proc, done, total, row = run_ransomware(cfg, db, share)
    assert done < total, f"the ransomware finished all {total} files: it was not stopped"
    assert row and row["status"] == "acted", row
    acts = json.loads(row["actions"])
    stop = next(a for a in acts if a["kind"] == "stop_program")
    assert stop["done"] and stop["data"]["pid"] == proc.pid, stop
    assert next(a for a in acts if a["kind"] == "snapshot")["done"]
    reasons = json.loads(row["signals"])["reasons"]
    if decoys:  # one decoy only: it must have been the mass change that corroborated
        assert any("files changed" in r for r in reasons), reasons
    assert audit.verify(db).ok
    print(f"stopped after {done} of {total} files ({'; '.join(reasons)})")


@needs_fanotify
def test_simulated_ransomware_in_dry_run_is_logged_not_stopped(cfg: Config, db, tmp_path):
    share = live_world(cfg, db, tmp_path, level=3, dry=True, files=60)
    proc, done, total, row = run_ransomware(cfg, db, share)
    assert done == total  # nothing was stopped
    assert row and row["status"] == "dry run"
    assert any(a["kind"] == "stop_program" and a["dry_run"] and str(proc.pid) in a["detail"]
               for a in json.loads(row["actions"]))


BENIGN = {
    # A backup/sync tool: reads every file (decoys included) and writes copies outside the watched folder.
    "backup": r"""
import os, shutil, sys
src, dst = sys.argv[1], sys.argv[2]
for dirpath, _, files in os.walk(src):
    for n in files:
        p = os.path.join(dirpath, n)
        rel = os.path.relpath(p, src)
        os.makedirs(os.path.join(dst, os.path.dirname(rel)), exist_ok=True)
        with open(p, "rb") as f, open(os.path.join(dst, rel), "wb") as g:
            g.write(f.read())
""",
    # A program writing hundreds of files in the watched folder (an export, an unzip, a sync).
    "bulk_writer": r"""
import os, sys
d = os.path.join(sys.argv[1], "Export")
os.makedirs(d, exist_ok=True)
for k in range(400):
    with open(os.path.join(d, f"page_{k:04d}.txt"), "w") as f:
        f.write("report line\n" * 20)
""",
    # A bulk rename and rewrite of ordinary files (like a photo organiser), never a decoy.
    "renamer": r"""
import os, sys
d = os.path.join(sys.argv[1], "Clients")
for n in sorted(os.listdir(d)):
    p = os.path.join(d, n)
    with open(p, "r+b") as f:
        f.write(b"%PDF")
    os.rename(p, p.replace("invoice_", "2026-invoice_"))
""",
}


@needs_fanotify
@pytest.mark.parametrize("kind", sorted(BENIGN))
def test_normal_software_is_never_stopped(cfg: Config, db, tmp_path, kind):
    share = live_world(cfg, db, tmp_path, level=3, files=120)
    w = CanaryWatcher(cfg, db)
    w.start()
    try:
        time.sleep(0.3)
        proc = subprocess.Popen([sys.executable, "-c", BENIGN[kind], str(share), str(tmp_path / "backup")])
        rc = proc.wait(timeout=60)
        time.sleep(1.5)
    finally:
        w.stop()
    assert rc == 0, f"{kind} was stopped"
    inc = db.query("SELECT * FROM response_incidents")
    assert all(not json.loads(r["actions"]) for r in inc), inc  # nothing was done to anyone
    if kind == "backup":  # it read the decoys: alerts, but reads never start a response
        assert db.query("SELECT 1 FROM canary_events WHERE event_type IN ('opened','read_closed')")
        assert inc == []


@needs_fanotify
def test_someone_editing_one_decoy_is_not_stopped(cfg: Config, db, tmp_path):
    """A person opens "Payroll Master.xlsx" and saves it: one decoy change, nothing else. Alert, no action."""
    share = live_world(cfg, db, tmp_path, level=4, files=20)
    cfg.response.window_seconds = 10
    target = next(p for p in share.iterdir() if p.name.endswith(".xlsx"))
    w = CanaryWatcher(cfg, db)
    w.engine_runner = None
    w.start()
    try:
        time.sleep(0.3)
        editor = subprocess.Popen([sys.executable, "-c",
                                   "import sys,time; f=open(sys.argv[1],'r+b'); f.write(b'PK'); f.flush();"
                                   " time.sleep(14); f.close()", str(target)])
        row = wait_until(lambda: db.query_one("SELECT * FROM response_incidents"), 20)
        alive = editor.poll() is None
        editor.kill()
    finally:
        w.stop()
    assert row and row["status"] == "not corroborated" and json.loads(row["actions"]) == []
    assert alive, "the editor was stopped"
    assert ISO.is_isolated(cfg) is None
