"""Phase 5: release readiness. Signing pipeline (throwaway keys only), field-soak harness, review package."""

from __future__ import annotations

import base64
import json
import os
import plistlib
import stat
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from sentinel import fieldsoak as FS
from sentinel import update
from sentinel.db import utcnow
from tools import release_readiness as RR
from tools import release_sign as RS
from tools.verify_release import verify_release

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parent
WORKFLOW = REPO / ".github" / "workflows" / "gleyde-sentinel.yml"
PW = "throwaway-test-passphrase"  # pragma: allowlist secret - test-only key made and deleted in tmp_path


def ask(_prompt: str) -> str:
    return PW


@pytest.fixture
def signing(tmp_path):
    keyfile = tmp_path / "k.pem"
    line = RS.generate_key(keyfile, ask=ask)
    keys = tmp_path / "update_keys.txt"
    keys.write_text("# test\n" + line + "\n", encoding="ascii")
    dist = tmp_path / "dist"
    dist.mkdir()
    archives = []
    for tag, ext in (("linux-x86_64", "tar.gz"), ("windows-x86_64", "zip")):
        p = dist / f"gleyde-sentinel-1.2.3-{tag}.{ext}"
        p.write_bytes(os.urandom(2048))
        (dist / (p.name[: -len("." + ext)] + ".sha256")).write_text(f"{RS.sha256_file(p)}  {p.name}\n")
        archives.append(p)
    return {"keyfile": keyfile, "keys": keys, "dist": dist, "archives": archives, "line": line,
            "key": RS.load_key(keyfile, ask=ask), "out": tmp_path / "release"}


# ---- signing pipeline ------------------------------------------------------------------------------------------
def test_generate_key_is_private_encrypted_and_never_overwritten(tmp_path):
    k = tmp_path / "rel.key"
    line = RS.generate_key(k, ask=ask)
    pem = k.read_bytes()
    assert b"ENCRYPTED PRIVATE KEY" in pem
    if os.name == "posix":
        assert stat.S_IMODE(k.stat().st_mode) == 0o600
    assert len(base64.b64decode(line)) == 32
    keys = tmp_path / "keys.txt"
    keys.write_text(line + "\n")
    assert len(update.trusted_keys(keys)) == 1  # the printed line is exactly what the product reads
    with pytest.raises(RS.ReleaseError, match="already exists"):
        RS.generate_key(k, ask=ask)
    with pytest.raises(RS.ReleaseError, match="at least"):
        RS.generate_key(tmp_path / "b.key", ask=lambda _p: "short")
    answers = iter(["long-enough-pass-1", "long-enough-pass-2"])
    with pytest.raises(RS.ReleaseError, match="did not match"):
        RS.generate_key(tmp_path / "c.key", ask=lambda _p: next(answers))
    with pytest.raises(RS.ReleaseError, match="wrong passphrase"):
        RS.load_key(k, ask=lambda _p: "not-the-passphrase")


def test_sign_release_output_is_accepted_by_the_product_and_verifier(signing):
    s = signing
    tags = RS.sign_release(s["key"], s["archives"], "1.2.3", "https://dl.invalid/1.2.3/", s["out"],
                           keys_file=s["keys"])
    assert tags == ["linux-x86_64", "windows-x86_64"]
    body = (s["out"] / "manifest.json").read_bytes()
    sig = (s["out"] / "manifest.json.sig").read_bytes()
    keys = update.trusted_keys(s["keys"])
    for tag in tags:  # the exact check an installed copy runs before updating
        m = update.verify_manifest(body, sig, keys=keys, tag=tag)
        assert m.version == "1.2.3" and m.artifact["url"].startswith("https://dl.invalid/1.2.3/gleyde-sentinel-")
    lines = verify_release(s["out"], s["dist"], keys_file=s["keys"])
    assert any("SHA256SUMS signature OK (2 files)" in x for x in lines)


def test_sign_refuses_a_key_installed_copies_would_reject(signing, tmp_path):
    s = signing
    empty = tmp_path / "empty_keys.txt"
    empty.write_text("# none\n")
    with pytest.raises(RS.ReleaseError, match="not in sentinel/data/update_keys.txt"):
        RS.sign_release(s["key"], s["archives"], "1.2.3", "https://dl.invalid/", s["out"], keys_file=empty)
    assert not s["out"].exists()  # nothing written
    RS.sign_release(s["key"], s["archives"], "1.2.3", "https://dl.invalid/", s["out"], keys_file=empty,
                    allow_unlisted=True)  # staging
    assert (s["out"] / "manifest.json").exists()


def test_sign_checks_ci_checksums_names_and_urls(signing):
    s = signing
    a = s["archives"][0]
    a.write_bytes(a.read_bytes() + b"swapped")  # a corrupted / swapped download
    with pytest.raises(RS.ReleaseError, match="does not match .*CI build"):
        RS.sign_release(s["key"], s["archives"], "1.2.3", "https://dl.invalid/", s["out"], keys_file=s["keys"])
    sums = a.with_name("gleyde-sentinel-1.2.3-linux-x86_64.sha256")
    sums.unlink()
    with pytest.raises(RS.ReleaseError, match="no gleyde-sentinel-1.2.3-linux-x86_64.sha256"):
        RS.sign_release(s["key"], s["archives"], "1.2.3", "https://dl.invalid/", s["out"], keys_file=s["keys"])
    RS.sign_release(s["key"], s["archives"], "1.2.3", "https://dl.invalid/", s["out"], keys_file=s["keys"],
                    require_ci_sums=False)
    with pytest.raises(RS.ReleaseError, match="not a gleyde-sentinel-9.9.9"):
        RS.sign_release(s["key"], s["archives"], "9.9.9", "https://dl.invalid/", s["out"], keys_file=s["keys"])
    with pytest.raises(RS.ReleaseError, match="https"):
        RS.sign_release(s["key"], s["archives"], "1.2.3", "http://dl.invalid/", s["out"], keys_file=s["keys"],
                        require_ci_sums=False)


def test_verify_release_catches_tampering(signing, tmp_path):
    s = signing
    RS.sign_release(s["key"], s["archives"], "1.2.3", "https://dl.invalid/", s["out"], keys_file=s["keys"])
    m = s["out"] / "manifest.json"
    good = m.read_bytes()
    m.write_bytes(good.replace(b"1.2.3", b"1.2.4"))
    with pytest.raises(RS.ReleaseError, match="signature"):
        verify_release(s["out"], s["dist"], keys_file=s["keys"])
    m.write_bytes(good)
    sums = s["out"] / "SHA256SUMS"
    sums.write_bytes(sums.read_bytes() + b"0" * 64 + b"  extra.zip\n")
    with pytest.raises(RS.ReleaseError, match="SHA256SUMS.sig"):
        verify_release(s["out"], s["dist"], keys_file=s["keys"])
    other = tmp_path / "other.key"
    other_line = RS.generate_key(other, ask=ask)
    with pytest.raises(RS.ReleaseError, match="manifest"):
        verify_release(s["out"], s["dist"], pubkey=other_line)


def test_rehearsal_runs_end_to_end_from_the_command_line():
    r = subprocess.run([sys.executable, str(ROOT / "tools" / "release_sign.py"), "rehearse"], capture_output=True,
                       text=True, timeout=120, cwd=str(ROOT.parent))
    assert r.returncode == 0, r.stderr
    assert "tampered archive rejected as expected" in r.stdout
    assert "rehearsal passed" in r.stdout


def _step(text: str, name: str) -> str:
    """The text of one workflow step, from its '- name:' line to the next step."""
    start = text.index(f"- name: {name}\n")
    nxt = text.find("\n      - name: ", start + 1)
    return text[start:nxt if nxt != -1 else len(text)]


def test_workflow_signing_is_wired_but_off_until_keys_exist():
    text = WORKFLOW.read_text()
    # off unless the repository variable is set to exactly "true"
    assert "REQUIRE_SIGNING: ${{ vars.GLEYDE_REQUIRE_SIGNING == 'true' }}" in text
    gate = _step(text, "Require signing (only when GLEYDE_REQUIRE_SIGNING is true)")
    assert "if: env.REQUIRE_SIGNING == 'true'" in gate and "exit 1" in gate
    for name in ("Sign (Windows, Authenticode)", "Notarise (macOS)"):
        assert "HAVE_" in _step(text, name).split("\n")[1], name  # skipped while the secrets are absent
    notarise = _step(text, "Notarise (macOS)")
    assert '"$STATUS" != "Accepted"' in notarise and "exit 1" in notarise  # a rejected notarization fails
    assert "--entitlements packaging/macos/entitlements.plist" in text
    ent = plistlib.loads((ROOT / "packaging" / "macos" / "entitlements.plist").read_bytes())
    assert set(ent) == RR.ENTITLEMENT_KEYS and all(v is True for v in ent.values())
    names = {n for group in (RR.WIN_SECRETS, RR.MAC_SECRETS, RR.NOTARY_SECRETS) for n in group}
    assert all(f"secrets.{n}" in text for n in names)  # readiness checks the names the workflow really uses
    assert "release_sign" not in text and "update-signing.key" not in text  # the release key never touches CI


def test_readiness_reports_missing_and_broken_honestly(tmp_path):
    items = {i.name: i for i in RR.repo_checks()}
    assert items["CI signing steps"].status == "READY"
    assert items["macOS entitlements"].status == "READY"
    assert items["update signing key"].status == ("READY" if update.trusted_keys() else "MISSING")
    wf = tmp_path / "wf.yml"
    wf.write_text("name: x\n")
    bad = tmp_path / "e.plist"
    bad.write_bytes(plistlib.dumps({"com.apple.security.get-task-allow": True}))
    items = {i.name: i for i in RR.repo_checks(workflow=wf, entitlements=bad)}
    assert items["CI signing steps"].status == "BROKEN" and items["macOS entitlements"].status == "BROKEN"
    garbage = tmp_path / "keys.txt"
    garbage.write_text("not-base64!!\n")
    assert {i.name: i for i in RR.repo_checks(keys_file=garbage)}["update signing key"].status == "BROKEN"


def test_readiness_github_checks_use_names_only():
    calls = []

    def fetch(path):
        calls.append(path)
        if "secrets" in path:
            return {"secrets": [{"name": n} for n in RR.WIN_SECRETS + RR.MAC_SECRETS]}
        return {"name": "GLEYDE_REQUIRE_SIGNING", "value": "false"}

    items = {i.name: i for i in RR.github_checks("o/r", fetch=fetch)}
    assert items["Windows code signing"].status == "READY" and items["macOS code signing"].status == "READY"
    assert items["macOS notarization"].status == "MISSING" and "MACOS_NOTARY_APPLE_ID" in items["macOS notarization"].detail
    assert items["require signing"].status == "MISSING"
    assert RR.github_checks("o/r", fetch=lambda _p: None)[0].status == "MISSING"
    assert all(c.startswith("repos/o/r/actions/") for c in calls)


def test_no_private_key_material_is_tracked():
    marker = "PRIVATE" + " KEY-----"  # split so this file does not match itself
    r = subprocess.run(["git", "grep", "-l", marker, "--", "gleyde-sentinel", ".github"], cwd=str(REPO),
                       capture_output=True, text=True)
    assert r.stdout.strip() == "", f"private key text tracked in: {r.stdout}"
    r = subprocess.run(["git", "ls-files", "gleyde-sentinel"], cwd=str(REPO), capture_output=True, text=True)
    assert not [f for f in r.stdout.split() if Path(f).suffix in {".pem", ".key", ".p12", ".pfx"}]


# ---- field soak ------------------------------------------------------------------------------------------------
def _hb(db, name, pid, epoch=None):
    epoch = time.time() if epoch is None else epoch
    db.execute("INSERT INTO heartbeats(name, pid, host, mode, canaries, started_at, updated_at, updated_epoch, "
               "stopped_at) VALUES (?,?,?,?,?,?,?,?,NULL) ON CONFLICT(name) DO UPDATE SET pid=excluded.pid, "
               "updated_epoch=excluded.updated_epoch, stopped_at=NULL",
               (name, pid, "h", "test", 1, utcnow(), utcnow(), epoch))


def _write(cfg, samples, events=(), state=None):
    d = FS.soak_dir(cfg)
    d.mkdir(parents=True, exist_ok=True)
    (d / "state.json").write_text(json.dumps(state or {"active": True, "label": "test PC", "started_epoch":
                                                       samples[0]["epoch"], "started_at": "x", "interval": 300,
                                                       "days": 14, "host": "h"}))
    (d / "samples.jsonl").write_text("".join(json.dumps(s) + "\n" for s in samples))
    (d / "events.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events))


def _sample(t, mono, boot, pids, cpu, rss_mb=80, health="up", data=10 * 2**20):
    procs = {}
    for n in FS.SERVICES:
        if n in pids:
            procs[n] = {"pid": pids[n], "alive": True, "created": boot + 1 + pids[n], "cpu": cpu[n],
                        "rss": rss_mb * 2**20, "handles": 30, "health": health}
        else:
            procs[n] = {"alive": False, "health": "not_deployed"}
    return {"epoch": t, "mono": mono, "boot": boot, "procs": procs, "sys": {"cpu_pct": 5, "mem_pct": 40,
                                                                             "free_mb": 50_000},
            "data_bytes": data, "db_bytes": 1, "counts": {}}


def synthetic_soak(days=15.0, step=300, cpu_per_step=0.6):
    """A 15-day soak: one reboot on day 5, a 2-hour sleep on day 8, one crash test on day 10."""
    t0 = 1_700_000_000.0
    boot = t0 - 3600
    samples, events = [], []
    t, mono = t0, 1000.0
    pids = {"canary-watcher": 100, "scheduler": 200}
    cpu = {"canary-watcher": 0.0, "scheduler": 0.0}
    n = int(days * 86400 / step)
    for i in range(n):
        if i == int(5 * 86400 / step):  # reboot: new boot time, new pids, cpu counters restart
            boot, mono = t - 40, 40.0
            pids = {"canary-watcher": 101, "scheduler": 201}
            cpu = {"canary-watcher": 0.0, "scheduler": 0.0}
            t += 60  # first sample 100 s after boot
        if i == int(8 * 86400 / step):  # asleep for 2 hours: wall clock moves, monotonic does not
            t += 7200
        if i == int(10 * 86400 / step):
            events.append({"epoch": t - 10, "kind": "crash_test", "service": "canary-watcher", "old_pid":
                           pids["canary-watcher"], "new_pid": 102, "recovered_seconds": 7.5, "waited": 240})
            pids = {**pids, "canary-watcher": 102}
            cpu = {**cpu, "canary-watcher": 0.0}
        samples.append(_sample(t, mono, boot, dict(pids), dict(cpu), data=10 * 2**20 + i * 1000))
        t += step
        mono += step
        cpu = {k: v + cpu_per_step for k, v in cpu.items()}
    return samples, events


def test_soak_analysis_counts_reboots_sleeps_crashes_and_resources(cfg, db):
    samples, events = synthetic_soak()
    _write(cfg, samples, events)
    r = FS.analyze(cfg, db)
    assert len(r["reboots"]) == 1 and r["reboots"][0]["first_sample_after_s"] == 100
    assert r["reboots"][0]["services_up_after_s"] == 100
    assert len(r["sleeps"]) == 1 and r["sleeps"][0]["minutes"] == 120
    assert r["gaps"] == []
    assert len(r["crash_tests"]) == 1
    assert r["unexplained_restarts"] == 0
    # 2 processes x 0.6 CPU-s per 300 s = 0.4 % of one core
    assert r["cpu"]["avg_pct"] == pytest.approx(0.4, abs=0.01)
    assert r["memory"]["max_mb"] == pytest.approx(160)
    assert r["services"]["canary-watcher"]["uptime_pct"] == 100.0
    checks = {c["name"]: c["result"] for c in r["checks"]}
    assert checks["Ran long enough"] == "PASS" and checks["Came back after a crash"] == "PASS"
    assert checks["Came back after a reboot"] == "PASS" and checks["False alarms"] == "PASS"
    assert r["verdict"] == "PASS"
    md = FS.report_markdown(r)
    assert "**Verdict: PASS**" in md and "Reboots 1, sleeps 1" in md and "What this does and does not show" in md


def test_soak_fails_on_leak_cpu_short_run_and_unexplained_restarts(cfg, db):
    samples, _ = synthetic_soak(days=3, cpu_per_step=30)  # 20 % of a core: far too busy
    for i, s in enumerate(samples):
        for p in s["procs"].values():
            if p.get("alive"):
                p["rss"] = (80 + i * 0.2) * 2**20  # creeping memory
    samples[-5]["procs"]["scheduler"]["pid"] = 999  # restarted with no reboot and no crash test
    samples[-5]["procs"]["scheduler"]["created"] = 5
    _write(cfg, samples, [])
    r = FS.analyze(cfg, db)
    checks = {c["name"]: c["result"] for c in r["checks"]}
    assert checks["Ran long enough"] == "FAIL"
    assert checks["CPU use (average)"] == "FAIL"
    assert checks["Memory growth (leak check)"] == "FAIL"
    assert checks["No unexplained restarts"] == "FAIL"
    assert checks["Came back after a crash"] == "PENDING"
    assert r["verdict"] == "FAIL"


def test_restart_accounting_is_per_service(cfg, db):
    samples, events = synthetic_soak()  # one crash test, of the canary watcher only
    for s in samples[-3:]:
        s["procs"]["scheduler"]["pid"] = 777  # the scheduler changed too: that one is NOT explained by the test
    _write(cfg, samples, events)
    r = FS.analyze(cfg, db)
    assert r["services"]["canary-watcher"]["unexplained_restarts"] == 0
    assert r["services"]["scheduler"]["unexplained_restarts"] == 1
    assert r["unexplained_restarts"] == 1


def test_soak_sees_downtime_gaps_and_tolerates_a_cut_short_line(cfg, db):
    samples, _ = synthetic_soak(days=1)
    for s in samples[10:20]:
        s["procs"]["canary-watcher"]["health"] = "down"
    samples[50]["epoch"] += 0  # keep order
    gap_at = 100
    for s in samples[gap_at:]:  # machine off / scheduler stalled for 2 h, monotonic kept counting
        s["epoch"] += 7200
        s["mono"] += 7200
    _write(cfg, samples)
    with (FS.soak_dir(cfg) / "samples.jsonl").open("a") as f:
        f.write('{"epoch": 17000')  # power cut mid-write
    r = FS.analyze(cfg, db)
    assert r["services"]["canary-watcher"]["down_samples"] == 10
    assert r["services"]["canary-watcher"]["uptime_pct"] < 99
    assert len(r["gaps"]) == 1 and r["gaps"][0]["minutes"] == 125
    assert {c["name"]: c["result"] for c in r["checks"]}["Services stayed up"] == "FAIL"


def test_soak_false_alarm_labels(cfg, db):
    samples, events = synthetic_soak()
    t0 = samples[0]["epoch"]
    for i, (title, v) in enumerate([("Decoy file changed: a", "real"), ("Website down", "false"),
                                    ("Website down again", "false"), ("Scan flagged x", None)]):
        db.execute("INSERT INTO alerts(dedup_key, source, severity, title, detail, first_at, last_at, first_epoch, "
                   "last_epoch) VALUES (?,?,?,?,?,?,?,?,?)", (f"k{i}", "test", "high", title, "", "t", "t",
                                                              t0 + 86400 * (i + 1), t0 + 86400 * (i + 1)))
    db.execute("INSERT INTO alerts(dedup_key, source, severity, title, detail, first_at, last_at, first_epoch, "
               "last_epoch) VALUES ('n','report','info','Monthly security report is ready','','t','t',?,?)",
               (t0 + 3600, t0 + 3600))  # a notice: never counted as an alarm, never needs a label
    _write(cfg, samples, events)
    ids = [r["id"] for r in db.query("SELECT id FROM alerts ORDER BY id")]
    FS.label(cfg, db, ids[0], "real")
    FS.label(cfg, db, ids[1], "false", "planned website maintenance")
    FS.label(cfg, db, ids[2], "real")
    FS.label(cfg, db, ids[2], "false")  # the last label wins
    with pytest.raises(FS.SoakError, match="no alert"):
        FS.label(cfg, db, 99999, "false")
    with pytest.raises(FS.SoakError, match="verdict"):
        FS.label(cfg, db, ids[0], "maybe")
    r = FS.analyze(cfg, db)
    a = r["alerts"]
    assert (a["total"], a["real"], a["false"], a["unlabelled"], a["notices"]) == (4, 1, 2, 1, 1)
    checks = {c["name"]: c["result"] for c in r["checks"]}
    assert checks["False alarms"] == "PASS"  # 2 in 15 days = 0.93/week
    assert checks["Every alert reviewed"] == "FAIL"
    assert "planned website maintenance" in FS.report_markdown(r)


def test_soak_start_samples_real_processes_and_hook_respects_interval(cfg, db):
    _hb(db, "scheduler", os.getpid())
    st = FS.start(cfg, db, "front desk", interval=60)
    assert st["active"] and st["label"] == "front desk"
    with pytest.raises(FS.SoakError, match="already running"):
        FS.start(cfg, db, "again")
    rows = FS._read(FS.soak_dir(cfg) / "samples.jsonl")
    assert len(rows) == 1
    me = rows[0]["procs"]["scheduler"]
    assert me["alive"] and me["pid"] == os.getpid() and me["rss"] > 0 and me["cpu"] > 0
    assert me["health"] == "up"  # running with no scans scheduled: the product says "not deployed", the soak "up"
    assert rows[0]["procs"]["canary-watcher"] == {"alive": False, "health": "not_deployed"}
    assert rows[0]["data_bytes"] > 0 and rows[0]["boot"] > 0
    assert FS.maybe_sample(cfg, db) is False  # not due yet
    p = FS.soak_dir(cfg) / "samples.jsonl"
    os.utime(p, (time.time() - 120, time.time() - 120))
    assert FS.maybe_sample(cfg, db) is True
    sum(i * i for i in range(300_000))  # burn a little CPU so the delta is visible
    FS.take_sample(cfg, db)
    FS.stop(cfg, db)
    assert FS.maybe_sample(cfg, db) is False  # stopped: the hook does nothing
    r = FS.analyze(cfg, db)
    assert r["samples"] == 4 and r["cpu"]["max_pct"] > 0 and not r["active"]
    events = [e["event"] for e in db.query("SELECT event FROM audit_log")]
    assert events.count("soak_event") >= 2


def test_soak_start_says_when_nothing_will_sample(cfg, db, capsys):
    from types import SimpleNamespace

    from sentinel import cli

    args = SimpleNamespace(action="start", label="pc", days=14, interval=300)
    assert cli.cmd_soak(cfg, args) == cli.EXIT_SOAK_NO_SCHEDULER == 5  # tools/field-soak.* act on this code
    assert "scheduler service is not running" in capsys.readouterr().err
    assert FS.state(cfg)["active"]  # started all the same
    FS.stop(cfg, db)
    _hb(db, "scheduler", os.getpid(), epoch=time.time() - 600)  # stale heartbeat: not running
    assert not FS.scheduler_running(db)
    _hb(db, "scheduler", os.getpid())
    assert FS.scheduler_running(db)
    (FS.soak_dir(cfg) / "state.json").unlink()
    assert cli.cmd_soak(cfg, args) == 0


def test_maybe_sample_never_raises(cfg, db, monkeypatch):
    FS.soak_dir(cfg).mkdir(parents=True)
    (FS.soak_dir(cfg) / "state.json").write_text('{"active": true, "interval": 60}')
    monkeypatch.setattr(FS, "take_sample", lambda *a, **k: 1 / 0)
    assert FS.maybe_sample(cfg, db) is False


def test_crash_test_times_a_real_restart(cfg, db):
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    try:
        _hb(db, "canary-watcher", child.pid)
        replacement = {}

        def kill(pid):  # a real hard kill; a "service manager" brings a new process back shortly after
            os.kill(pid, 9)

            def restart():
                p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
                replacement["p"] = p
                _hb(db, "canary-watcher", p.pid)

            threading.Timer(0.5, restart).start()

        rec = FS.crash_test(cfg, db, "canary-watcher", wait=20, kill=kill, sleep=lambda _s: time.sleep(0.1))
        child.wait(timeout=5)
        assert child.returncode != 0  # it really was killed
        assert rec["recovered_seconds"] is not None and rec["recovered_seconds"] < 10
        assert rec["new_pid"] == replacement["p"].pid
        replacement["p"].kill()
    finally:
        if child.poll() is None:
            child.kill()


def test_crash_test_reports_a_service_that_never_comes_back(cfg, db):
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    try:
        _hb(db, "file-watcher", child.pid)
        clock = iter(range(0, 1000, 5))
        rec = FS.crash_test(cfg, db, "file-watcher", wait=30, kill=lambda pid: os.kill(pid, 9),
                            clock=lambda: float(next(clock)), sleep=lambda _s: None)
        assert rec["recovered_seconds"] is None and rec["new_pid"] is None
        with pytest.raises(FS.SoakError, match="not running"):
            FS.crash_test(cfg, db, "scheduler")
        with pytest.raises(FS.SoakError, match="must be one of"):
            FS.crash_test(cfg, db, "dashboard")
    finally:
        if child.poll() is None:
            child.kill()
        child.wait(timeout=5)


def test_soak_cli(cfg, db, capsys, tmp_path):
    from types import SimpleNamespace

    from sentinel import cli

    samples, events = synthetic_soak()
    _write(cfg, samples, events)
    assert cli.cmd_soak(cfg, SimpleNamespace(action="status")) == 0
    assert "verdict so far PASS" in capsys.readouterr().out
    assert cli.cmd_soak(cfg, SimpleNamespace(action="crash-test", yes=False, service="canary-watcher",
                                             wait=1)) != 0
    assert "--yes" in capsys.readouterr().out
    assert cli.cmd_soak(cfg, SimpleNamespace(action="report", out=str(tmp_path / "rep"))) == 0
    assert capsys.readouterr().out.startswith("PASS")
    md = next((tmp_path / "rep").glob("soak-report-*.md")).read_text()
    assert "| Came back after a reboot | PASS |" in md
    assert json.loads(next((tmp_path / "rep").glob("soak-report-*.json")).read_text())["verdict"] == "PASS"
    assert cli.cmd_soak(cfg, SimpleNamespace(action="note", text=["Windows", "update", "installed"])) == 0
    assert "Windows update installed" in FS.report_markdown(FS.analyze(cfg, db))


def test_scheduler_service_takes_soak_samples():
    src = (ROOT / "sentinel" / "cli.py").read_text()
    daemon = src[src.index("def cmd_schedule_daemon"):src.index("sched.run_forever()")]
    assert "fieldsoak.maybe_sample(cfg, db)" in daemon


# ---- documents -------------------------------------------------------------------------------------------------
REVIEW = REPO / "docs" / "sentinel" / "review"


@pytest.mark.parametrize("name", ["README.md", "ARCHITECTURE.md", "THREAT-MODEL.md", "PRIVILEGES.md",
                                  "KEYS-AND-VAULT.md", "KNOWN-LIMITS.md"])
def test_review_package_exists_and_links_resolve(name):
    p = REVIEW / name
    text = p.read_text()
    assert len(text) > 1500
    import re

    for link in re.findall(r"\]\(([^)#]+?)(?:#[^)]*)?\)", text):
        if link.startswith(("http://", "https://", "mailto:")):
            continue
        assert (p.parent / link).resolve().exists(), f"{name}: broken link {link}"


def test_field_soak_doc_and_scripts():
    doc = (REPO / "docs" / "sentinel" / "FIELD-SOAK.md").read_text()
    for cmd in ("sentinel soak start", "sentinel soak crash-test", "sentinel soak label", "sentinel soak report"):
        assert cmd in doc
    for s in ("field-soak.sh", "field-soak.ps1"):
        assert (ROOT / "tools" / s).exists()
