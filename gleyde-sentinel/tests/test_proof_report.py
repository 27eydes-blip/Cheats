"""Proof Report: daily coverage records, the monthly report, offline verification, tampering, gaps, privacy."""

from __future__ import annotations

import base64
import copy
import json
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from sentinel import keystore
from sentinel.db import Database
from sentinel.proof import chain as C
from sentinel.proof import keys as K
from sentinel.proof import model as M
from sentinel.proof import report as R
from sentinel.proof import verify as V
from tests.test_security_report import text_of

NOV = datetime(2026, 11, 1, tzinfo=timezone.utc).timestamp()
DAY = 86400
GEN_NOW = datetime(2026, 12, 5, 12, tzinfo=timezone.utc).timestamp()
UP = {"decoy_watcher": "up", "file_watcher": "off", "scheduler": "up"}
SECRETS = ("Jane Doe", "drsmith", "DRSMITH-PC", "/home/", "Patients", "chart.xlsx", "evil.exe", "C:\\\\Users",
           "Payroll Master")


def iso(t: float) -> str:
    return datetime.fromtimestamp(t, timezone.utc).isoformat(timespec="seconds")


@pytest.fixture(autouse=True)
def key_folder(monkeypatch, tmp_path):
    """Each test gets its own admin-only key folder; no icacls / root needed on CI runners."""
    monkeypatch.setattr(keystore, "is_privileged", lambda: True)
    monkeypatch.setattr(keystore, "_secure_folder", lambda folder: folder.mkdir(parents=True, exist_ok=True))
    monkeypatch.setattr(keystore, "service_key_path", lambda: tmp_path / "keys" / "quarantine.key")
    C.code_signed.cache_clear()
    return tmp_path / "keys"


@pytest.fixture
def confirmed(monkeypatch):
    from sentinel.alerts import health

    monkeypatch.setattr(health, "test_send_status", lambda cfg, db: {"email": {"state": "confirmed"}})


def seed_events(db: Database, t: float, day: int) -> None:
    """A realistic month: a scan every day, some alerts, a decoy trip, a quarantine, a dry-run response."""
    db.execute("INSERT INTO scans(target, started_at, finished_at, files_scanned) VALUES (?,?,?,?)",
               ("/home/drsmith/Patients", iso(t - 3600), iso(t - 3500), 1000 + day))
    if day % 7 == 3:
        db.execute("INSERT INTO alerts(dedup_key, source, severity, title, detail, first_at, last_at, first_epoch, "
                   "last_epoch) VALUES (?,?,?,?,?,?,?,?,?)", (f"k{day}", "web", "high", "Website down: drsmith.example",
                                                              "", iso(t - 1800), iso(t - 1800), t - 1800, t - 1800))
    if day == 5:
        db.execute("INSERT INTO canaries(token, path, kind, created_at) VALUES (?,?,?,?)",
                   (f"tok{t}", f"/home/drsmith/Patients/Jane Doe chart{'' if t >= NOV else ' (Oct)'}.xlsx", "xlsx",
                    iso(t - DAY)))
        cid = db.query_one("SELECT MAX(id) i FROM canaries")["i"]
        db.execute("INSERT INTO canary_events(canary_id, token, path, event_type, occurred_at, pid, process, exe, "
                   f"attribution, cmdline) VALUES ({cid},'tok',?,?,?,?,?,?,?,?)",
                   ("/home/drsmith/Patients/Jane Doe chart.xlsx", "modified", iso(t - 900), 42, "evil.exe",
                    "C:\\Users\\drsmith\\evil.exe", "fanotify", "evil.exe --encrypt"))
        db.execute("INSERT INTO alerts(dedup_key, source, severity, title, detail, first_at, last_at, first_epoch, "
                   "last_epoch) VALUES (?,?,?,?,?,?,?,?,?)", ("d5", "canary", "critical",
                                                              "Decoy file changed: Jane Doe chart.xlsx on DRSMITH-PC",
                                                              "/home/drsmith", iso(t - 899), iso(t - 899), t - 899, t - 899))
        db.execute("INSERT INTO response_incidents(at, epoch, level, dry_run, corroborated, status, actions, notes) "
                   "VALUES (?,?,?,?,?,?,?,?)", (iso(t - 880), t - 880, 3, 1, 1, "dry run",
                                                json.dumps([{"kind": "stop_program", "detail": "would stop evil.exe"}]),
                                                json.dumps(["/home/drsmith/Patients"])))
    if day == 12:
        db.execute("INSERT INTO quarantine(sha256, original_path, vault_name, size, score, reasons, original_mode, "
                   "original_mtime, original_atime, quarantined_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                   ("ab" * 32, "/home/drsmith/Downloads/invoice.pdf.exe", "v1", 10, 95, "[]", 0o644, 0, 0, iso(t - 600)))


def simulate(cfg, db, month_start=NOV, days=30, skip=(), down=(), services=UP, events=True, before_each=None):
    if K.load() is None:
        K.generate()
    for d in range(days):
        t = month_start + d * DAY + 10 * 3600
        if before_each:
            before_each(d, t)
        if events:
            seed_events(db, t, d)
        if d in skip:
            continue
        svc = dict(services)
        if d in down:
            svc["decoy_watcher"] = "down"
        C.record_daily(cfg, db, now=t, services=lambda svc=svc: svc,
                       doctor_counts=lambda: {"pass": 25, "warn": 1, "fail": 0})


def build(cfg, db, month="2026-11", **kw):
    return R.build(cfg, db, month, now=GEN_NOW, **kw)


def resign(doc, key=None):
    """What someone holding a key would do after editing: re-hash and re-sign."""
    key = key or K.load()
    return R._sign(doc["payload"], key)


# ---- 30 days, verified ---------------------------------------------------------------------------------------
def test_thirty_days_generate_and_verify(cfg, db, confirmed, tmp_path, capsys):
    simulate(cfg, db)
    doc = build(cfg, db)
    s = doc["payload"]["summary"]
    assert (s["days_in_period"], s["days_expected"], s["days_monitored"], s["coverage_pct"]) == (30, 30, 30, "100.0")
    assert s["gaps"] == []
    assert s["counts"]["scans"] == 30 and s["counts"]["files_scanned"] == sum(1000 + d for d in range(30))
    assert s["counts"]["decoy_events"] == 1 and s["counts"]["alerts_critical"] == 1
    assert s["counts"]["alerts_high"] == 4 and s["counts"]["quarantines"] == 1
    assert s["counts"]["response_incidents"] == 1 and s["counts"]["response_actions"] == 1
    assert s["status"] == "Needs attention"  # a decoy trip and a response happened: said, not hidden
    assert any("decoy-file event" in r for r in s["reasons"])
    assert s["audit"]["start"]["head_id"] < s["audit"]["end"]["head_id"] and not s["audit"]["failed_days"]
    res = V.verify(doc)
    assert res.ok and res.verdict == "PASS (signer not pinned)", res.problems
    pinned = V.verify(doc, {K.fingerprint(K.load())})
    assert pinned.verdict == "PASS"
    # files: JSON + PDF, the PDF carries the same hash and says the status and the code
    js, pdf = R.write(doc, tmp_path / "out")
    assert V.pdf_hash(pdf) == doc["report_hash"]
    text = " ".join(text_of(pdf).split())
    assert "Status: Needs attention" in text and M.short_code(doc["report_hash"]) in text
    assert "Limits of this report" in text and "Supporting records" in text
    # the command line, with no config file at all (as on a client's computer)
    from sentinel import cli

    assert cli.main(["proof", "verify", str(js), "--trust", K.fingerprint(K.load())]) == 0
    assert capsys.readouterr().out.startswith("PASS: machine report, 2026-11")
    assert cli.main(["proof", "verify", str(pdf)]) == 0


def test_a_quiet_fully_monitored_month_says_so(cfg, db, confirmed):
    simulate(cfg, db, events=False)
    doc = build(cfg, db)
    s = doc["payload"]["summary"]
    assert s["status"] == "Monitored as expected" and s["reasons"] == []
    assert V.verify(doc).ok


# ---- tampering -----------------------------------------------------------------------------------------------
@pytest.fixture
def good(cfg, db, confirmed):
    simulate(cfg, db)
    return build(cfg, db)


def test_tamper_edit_a_number(good, tmp_path):
    bad = copy.deepcopy(good)
    bad["payload"]["summary"]["counts"]["alerts_high"] = 0
    r = V.verify(bad)
    assert not r.ok and "edited after it was signed" in r.problems[0]
    bad["report_hash"] = M.sha256_hex(M.canon(bad["payload"]))  # re-hashed, old signature kept
    r = V.verify(bad)
    assert not r.ok and any("signature is not valid" in p for p in r.problems)
    r = V.verify(resign(bad))  # even re-signed with the machine's own key, the records give it away
    assert not r.ok and any("'counts.alerts_high' says 0 but the signed daily records give 4" in p for p in r.problems)
    lim = copy.deepcopy(good)
    lim["payload"]["limits"] = [x for x in lim["payload"]["limits"] if "not code-signed" not in x and "not checked" not in x]
    r = V.verify(resign(lim))
    assert not r.ok and any("Limits of this report" in p for p in r.problems)


def test_tamper_delete_a_record(good, cfg, db):
    bad = copy.deepcopy(good)
    del bad["payload"]["chain"]["entries"][10]
    r = V.verify(resign(bad))
    assert not r.ok and any("missing after record 10" in p for p in r.problems)
    # deleted from the machine's own database: the next report shows it and does not verify
    db.execute("DELETE FROM proof_chain WHERE seq=12")
    doc = build(cfg, db)
    assert any("record chain is broken" in x for x in doc["payload"]["summary"]["reasons"])
    assert not V.verify(doc).ok


def test_deleted_audit_log_entry_becomes_a_gap(cfg, db, confirmed):
    def cut(d, t):
        if d == 20:
            row = db.query_one("SELECT MIN(id) i FROM audit_log")
            db.execute("DELETE FROM audit_log WHERE id=?", (row["i"] + 3,))

    simulate(cfg, db, before_each=cut)
    doc = build(cfg, db)
    s = doc["payload"]["summary"]
    assert s["days_monitored"] == 20 and s["coverage_pct"] == "66.7"
    assert all(g["reason"] == "the audit log failed its integrity check" for g in s["gaps"])
    assert s["gaps"][0]["date"] == "2026-11-21" and s["audit"]["failed_days"][0] == "2026-11-21"
    assert any("audit log failed" in r for r in s["reasons"])
    assert V.verify(doc).ok  # an honest report of a tampered log verifies: the tampering is IN it


def test_tamper_swap_in_a_different_log(good, cfg, tmp_path, monkeypatch, confirmed):
    monkeypatch.setattr(keystore, "service_key_path", lambda: tmp_path / "keys-b" / "quarantine.key")
    db2 = Database(tmp_path / "b.db")
    simulate(cfg, db2)
    other = build(cfg, db2)
    db2.close()
    bad = copy.deepcopy(good)
    bad["payload"]["chain"] = other["payload"]["chain"]
    bad["payload"]["keys"] = other["payload"]["keys"]
    r = V.verify(bad)
    assert not r.ok
    r = V.verify(resign(bad, K.load()))  # re-signed with the other machine's key: still not this machine's log
    assert not r.ok and any("belongs to a different machine" in p for p in r.problems)


def test_tamper_change_a_signature(good):
    bad = copy.deepcopy(good)
    sig = bytearray(base64.b64decode(bad["signature"]["sig"]))
    sig[5] ^= 1
    bad["signature"]["sig"] = base64.b64encode(bytes(sig)).decode()
    r = V.verify(bad)
    assert not r.ok and any("signature is not valid" in p for p in r.problems)
    bad = copy.deepcopy(good)
    e = bad["payload"]["chain"]["entries"][3]
    s = bytearray(base64.b64decode(e["sig"]))
    s[0] ^= 1
    e["sig"] = base64.b64encode(bytes(s)).decode()
    r = V.verify(resign(bad))
    assert not r.ok and any("record 4: its signature is not valid" in p for p in r.problems)
    bad = copy.deepcopy(good)
    bad["payload"]["chain"]["entries"][3]["body"]["services"]["decoy_watcher"] = "down"
    r = V.verify(resign(bad))
    assert not r.ok and any("record 4: its contents were changed" in p for p in r.problems)


def test_untrusted_signer_and_previous_month_continuity(cfg, db, confirmed):
    simulate(cfg, db, month_start=NOV - 31 * DAY, days=31)  # October
    simulate(cfg, db)  # November
    octo, nov = build(cfg, db, "2026-10"), build(cfg, db)
    r = V.verify(nov, previous=octo)
    assert r.ok and any("continues exactly from the 2026-10 report" in n for n in r.notes)
    r = V.verify(nov, trusted={"0000-0000-0000-0000"})
    assert not r.ok and any("not one of the keys you said to trust" in p for p in r.problems)
    fake_prev = copy.deepcopy(octo)
    fake_prev["payload"]["chain"]["end_hash"] = "1" * 64
    assert not V.verify(nov, previous=fake_prev).ok


# ---- gaps ----------------------------------------------------------------------------------------------------
def test_three_days_offline_show_as_a_gap(cfg, db, confirmed):
    simulate(cfg, db, skip=(9, 10, 11), down=(20,), events=False)
    doc = build(cfg, db)
    s = doc["payload"]["summary"]
    assert (s["days_monitored"], s["days_expected"], s["coverage_pct"]) == (26, 30, "86.7")
    assert [g["date"] for g in s["gaps"]] == ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-21"]
    assert s["gaps"][0]["reason"].startswith("no record")
    assert s["gaps"][3]["reason"] == "service down at the daily check: decoy watcher"
    assert s["status"] == "Needs attention" and "4 of 30 expected day(s)" in s["reasons"][0]
    assert any("Coverage was 86.7%" in x for x in doc["payload"]["limits"])
    assert V.verify(doc).ok


def test_service_start_without_daily_check_is_a_gap(cfg, db, confirmed):
    simulate(cfg, db, skip=(14,), events=False)
    C.on_service(db, "service_start", "canary-watcher", now=NOV + 14 * DAY + 3600)  # appended later in seq order
    doc = build(cfg, db)
    gaps = doc["payload"]["summary"]["gaps"]
    assert [g["date"] for g in gaps] == ["2026-11-15"]
    assert "daily check did not" in gaps[0]["reason"]
    assert V.verify(doc).ok


def test_weekdays_only(cfg, db, confirmed):
    cfg.proof.monitored_days = "weekdays"
    weekends = [d for d in range(30) if datetime.fromtimestamp(NOV + d * DAY, timezone.utc).weekday() >= 5]
    simulate(cfg, db, skip=weekends, events=False)
    s = build(cfg, db)["payload"]["summary"]
    assert s["days_expected"] == 30 - len(weekends) and s["coverage_pct"] == "100.0" and s["gaps"] == []


# ---- privacy -------------------------------------------------------------------------------------------------
def test_shareable_edition_has_no_names_or_paths(cfg, db, confirmed, tmp_path, monkeypatch):
    import socket

    monkeypatch.setattr(socket, "gethostname", lambda: "DRSMITH-PC")
    simulate(cfg, db)
    doc = build(cfg, db)
    js, pdf = R.write(doc, tmp_path / "share")
    for text in (js.read_text(), " ".join(text_of(pdf).split()), pdf.read_bytes().decode("latin-1")):
        for s in SECRETS:
            assert s.lower() not in text.lower(), s
    # the internal edition has them (and says it is internal)
    idoc = build(cfg, db, edition="internal")
    ijs, ipdf = R.write(idoc, tmp_path / "internal")
    raw = ijs.read_text()
    assert "Jane Doe chart.xlsx" in raw and "DRSMITH-PC" in raw and "evil.exe" in raw
    assert "INTERNAL" in " ".join(text_of(ipdf).split())
    assert V.verify(idoc).ok and any("internal edition" in n for n in V.verify(idoc).notes)
    with pytest.raises(R.ProofError, match="shareable editions only"):
        R.bundle(cfg, [idoc])


# ---- limits follow the facts ---------------------------------------------------------------------------------
def test_limits_change_when_conditions_change(cfg, db, confirmed, monkeypatch, tmp_path):
    simulate(cfg, db, events=False)
    before = build(cfg, db)["payload"]["limits"]
    assert any("not checked (it runs from source)" in x for x in before)
    assert any("Signed automatic updates are not set up" in x for x in before)
    assert any("not been reviewed by an independent security firm" in x for x in before)
    assert any("Automatic response was off" in x for x in before)
    assert not any("No real alert delivered" in x for x in before)  # confirmed in this test

    from sentinel import update

    monkeypatch.setattr(C, "code_signed", lambda: "signed")
    monkeypatch.setattr(update, "trusted_keys", lambda *a: ["k"])
    cfg.response.enabled, cfg.response.level, cfg.response.dry_run = True, 3, False
    cfg.proof.independent_review = "Example Security Ltd, 2027-01"
    C.record_daily(cfg, db, now=NOV + 30 * DAY + 3600 * 10, services=lambda: UP,
                   doctor_counts=lambda: {"pass": 25, "warn": 0, "fail": 0})  # December 1
    after = R.build(cfg, db, "2026-12", now=NOV + 33 * DAY)["payload"]["limits"]
    assert any("was code-signed when last checked" in x for x in after)
    assert not any("Signed automatic updates are not set up" in x for x in after)
    assert any("Example Security Ltd, 2027-01" in x and "as stated by the operator" in x for x in after)
    assert any("live at level 3" in x and "tripwire, not a blocker" in x for x in after)
    assert after != before


def test_limits_name_windows_and_mac_attribution():
    base = {"state_at_end": {"platform": "windows", "config": {}, "signing": {}}, "gaps": []}
    assert any("not reads" in x for x in M.limits(base, {}))
    base["state_at_end"]["platform"] = "macos"
    assert any("macOS" in x for x in M.limits(base, {}))
    assert any("not confirmed" in x or "No real alert" in x for x in M.limits(base, {}))


def test_no_compliance_claims_anywhere(good, tmp_path):
    js, pdf = R.write(good, tmp_path)
    text = " ".join(text_of(pdf).split()).lower()
    for word in ("hipaa", "soc 2"):
        for sentence in text.split("."):
            if word in sentence:
                assert "not" in sentence, sentence  # only ever mentioned to say it is NOT that
    assert "compliant" not in text and "certified" not in text


# ---- keys ----------------------------------------------------------------------------------------------------
def test_key_rotation_mid_month_verifies(cfg, db, confirmed):
    def rotate(d, t):
        if d == 15:
            K.rotate(db, now=t - 60)

    simulate(cfg, db, before_each=rotate, events=False)
    doc = build(cfg, db)
    assert len(doc["payload"]["keys"]) == 2 and doc["payload"]["summary"]["key_rotations"]
    assert any("signing key was changed" in x for x in doc["payload"]["limits"])
    assert V.verify(doc).ok
    old = [k for k in doc["payload"]["keys"] if k != doc["signature"]["key_fp"]][0]
    bad = copy.deepcopy(doc)
    for e in bad["payload"]["chain"]["entries"]:
        if e["body"]["kind"] == "key_rotation":
            e["body"]["new_key_fp"] = old  # pretend the old key stayed in force
    assert not V.verify(resign(bad)).ok


def test_key_handling(cfg, db, tmp_path, key_folder):
    k = K.generate()
    with pytest.raises(K.ProofKeyError, match="already exists"):
        K.generate()
    if os.name == "posix":
        assert (K.key_path().stat().st_mode & 0o777) == 0o600
    out = K.backup(tmp_path / "bk.pem", "long-backup-passphrase")  # pragma: allowlist secret - test only
    assert b"ENCRYPTED PRIVATE KEY" in out.read_bytes()
    with pytest.raises(K.ProofKeyError, match="at least"):
        K.backup(tmp_path / "bk2.pem", "short")
    with pytest.raises(K.ProofKeyError, match="wrong passphrase"):
        K.restore(out, "not-the-passphrase")
    K.key_path().unlink()
    assert K.fingerprint(K.restore(out, "long-backup-passphrase")) == K.fingerprint(k)  # pragma: allowlist secret
    assert K.fingerprint(K.load()) == K.fingerprint(k)
    assert K.key_path().parent != Path(cfg.data_dir) and Path(cfg.data_dir) not in K.key_path().parents
    if os.name == "posix":
        os.chmod(K.key_path(), 0o644)  # exposed: no longer trusted to sign
        with pytest.raises(K.ProofKeyError, match="readable only by root"):
            K.load()
        e = C.append(db, {"kind": "daily"})
        assert e["sig"] is None
        from sentinel import doctor

        checks = {c.id: c for c in doctor.check_proof(cfg, db, e["body"]["epoch"])}
        assert checks["proof.key"].status == "FAIL"


def test_report_key_is_never_in_a_backup(cfg, db, tmp_path):
    from sentinel import backup

    K.generate()
    simulate(cfg, db, days=2, events=False)
    out = tmp_path / "b.gsb"
    backup.create(cfg, db, out, "backup-passphrase-123")  # pragma: allowlist secret - test only
    contents = backup.open_backup(out, "backup-passphrase-123")  # pragma: allowlist secret - test only
    names = list(getattr(contents, "files", {}) or {})
    assert names and not any("report" in n and "key" in n for n in names)
    pem = K.key_path().read_bytes()
    assert all(pem not in b for b in contents.files.values())


def test_unsigned_records_are_disclosed(cfg, db, confirmed):
    for d in range(3):  # no key yet: hash-chained but unsigned
        C.record_daily(cfg, db, now=NOV + d * DAY + 36000, services=lambda: UP,
                       doctor_counts=lambda: {"pass": 1, "warn": 0, "fail": 0})
    simulate(cfg, db, month_start=NOV + 3 * DAY, days=27, events=False)
    doc = build(cfg, db)
    assert doc["payload"]["summary"]["unsigned_records"] == 3
    assert any("3 daily record(s) were not signed" in x for x in doc["payload"]["limits"])
    r = V.verify(doc)
    assert r.ok and any("3 daily record(s) are not signed" in n for n in r.notes)


# ---- hooks ---------------------------------------------------------------------------------------------------
def test_daily_hook_once_a_day_and_service_records(cfg, db, monkeypatch):
    from sentinel.canary import health

    monkeypatch.setattr(C, "daily_body", lambda cfg, db, now, **kw: {"kind": "daily", "services": UP,
                                                                      "audit": {"ok": True}})
    t = NOV + 10 * DAY + 3600
    assert C.maybe_daily(cfg, db, t) is True
    assert C.maybe_daily(cfg, db, t + 3600) is False
    assert C.maybe_daily(cfg, db, t + DAY) is True
    health.mark_started(db, "scheduler")
    health.mark_stopped(db, "scheduler")
    kinds = [e["body"]["kind"] for e in C.entries(db)]
    assert kinds == ["daily", "daily", "service_start", "service_stop"]
    assert C.entries(db)[2]["body"]["service"] == "scheduler"
    ev = [r["detail"] for r in db.query("SELECT detail FROM audit_log WHERE event='coverage_record'")]
    assert len(ev) == 4  # each record is also in the tamper-evident audit log
    monkeypatch.setattr(C, "record_daily", lambda *a, **k: 1 / 0)
    assert C.maybe_daily(cfg, db, t + 5 * DAY) is False  # never raises into the scheduler


def test_real_daily_body_has_no_paths(cfg, db, confirmed):
    seed_events(db, NOV + 5 * DAY + 36000, 5)
    e = C.record_daily(cfg, db, now=NOV + 5 * DAY + 36000)  # the real health checks, services and audit check
    b = e["body"]
    assert set(b["services"]) == set(M.SERVICES) and set(b["doctor"]) == {"pass", "warn", "fail"}
    assert b["audit"]["ok"] is True and b["counts"]["decoy_events"] == 1
    raw = json.dumps(b)
    for s in SECRETS:
        assert s.lower() not in raw.lower(), s


def test_scheduler_writes_the_daily_record():
    src = (Path(__file__).resolve().parents[1] / "sentinel" / "cli.py").read_text()
    daemon = src[src.index("def cmd_schedule_daemon"):src.index("sched.run_forever()")]
    assert "proof_chain.maybe_daily(cfg, db)" in daemon


# ---- bundle and anchor ---------------------------------------------------------------------------------------
def test_bundle_of_machines(cfg, db, confirmed, tmp_path, monkeypatch):
    cfg.proof.machine_label = "Front desk"
    simulate(cfg, db, events=False)
    a = build(cfg, db)
    monkeypatch.setattr(keystore, "service_key_path", lambda: tmp_path / "keys-b" / "quarantine.key")
    db2 = Database(tmp_path / "b.db")
    cfg.proof.machine_label = "Billing PC"
    simulate(cfg, db2, skip=(3,), events=False)
    b = build(cfg, db2)
    db2.close()
    doc = R.bundle(cfg, [a, b], now=GEN_NOW)
    s = doc["payload"]["summary"]
    assert s["machines"] == 2 and (s["days_monitored"], s["days_expected"]) == (59, 60) and s["coverage_pct"] == "98.3"
    assert s["status"] == "Needs attention" and s["reasons"] == ["Billing PC: needs attention (see its section)"]
    assert V.verify(doc).ok
    js, pdf = R.write(doc, tmp_path / "bundle")
    text = " ".join(text_of(pdf).split())
    assert "Front desk" in text and "Billing PC" in text and "2 machines" in text
    from sentinel import cli

    assert cli.main(["proof", "verify", str(js)]) == 0
    bad = copy.deepcopy(doc)
    bad["payload"]["machines"][1]["payload"]["summary"]["days_monitored"] = 30
    assert not V.verify(resign(bad)).ok
    with pytest.raises(R.ProofError, match="twice"):
        R.bundle(cfg, [a, a])
    tampered = copy.deepcopy(a)
    tampered["payload"]["summary"]["coverage_pct"] = "99.9"
    with pytest.raises(R.ProofError, match="did not verify"):
        R.bundle(cfg, [tampered, b])


def test_anchor_email_is_dry_run_and_timestamp_request_is_valid(good, cfg, db, tmp_path):
    cfg.alerts.email_to = ["owner@example.com"]
    res = R.anchor(cfg, db, good, tmp_path)
    assert res["emailed"] and res["transport"] == "dry-run"  # conftest forces dry run: nothing really sent
    outbox = (cfg.data_dir / "alerts" / "outbox.jsonl").read_text()
    assert M.short_code(good["report_hash"]) in outbox and good["report_hash"] in outbox
    tsq = Path(res["tsq"]).read_bytes()
    assert bytes.fromhex(good["report_hash"]) in tsq
    if shutil.which("openssl"):
        r = subprocess.run(["openssl", "ts", "-query", "-in", res["tsq"], "-text"], capture_output=True, text=True)
        assert r.returncode == 0 and "sha256" in r.stdout.lower(), r.stderr
        assert good["report_hash"][:2] in r.stdout.replace(":", "").replace(" ", "").lower()


def test_generate_and_verify_through_the_cli(cfg, db, confirmed, tmp_path, capsys, monkeypatch):
    from sentinel import cli

    simulate(cfg, db, events=False)
    monkeypatch.setattr(R.time, "time", lambda: GEN_NOW)
    assert cli.cmd_proof(cfg, SimpleNamespace(action="generate", month="2026-11", internal=False,
                                              out=str(tmp_path / "o"))) == 0
    out = capsys.readouterr().out
    assert out.startswith("Monitored as expected: 30/30 days (100.0%)")
    js = next((tmp_path / "o").glob("*.json"))
    assert cli.cmd_proof(None, SimpleNamespace(action="verify", report=str(js), trust=[], previous="",
                                               json=True)) == 0
    assert json.loads(capsys.readouterr().out)["ok"] is True
    doc = json.loads(js.read_text())
    doc["payload"]["summary"]["counts"]["scans"] = 999
    js.write_text(json.dumps(doc))
    assert cli.cmd_proof(None, SimpleNamespace(action="verify", report=str(js), trust=[], previous="",
                                               json=False)) == 1
    assert capsys.readouterr().out.startswith("FAIL")
    assert cli.cmd_proof(cfg, SimpleNamespace(action="generate", month="2027-05", internal=False, out="")) == 1


def test_verifier_runs_standalone():
    """The verifier must not need the rest of Sentinel (database, config, keystore)."""
    code = ("import sys, json; sys.modules['sentinel.db'] = None; sys.modules['sentinel.config'] = None; "
            "from sentinel.proof import verify; print('ok')")
    r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True,
                       cwd=str(Path(__file__).resolve().parents[1]))
    assert r.stdout.strip() == "ok", r.stderr


def test_lost_key_is_replaced_openly(cfg, db, confirmed):
    def lose(d, t):
        if d == 15:
            K.key_path().unlink()  # the key is gone (disk swap, mistake); the old key cannot sign a hand-over
            K.generate(db, now=t - 60)

    simulate(cfg, db, before_each=lose, events=False)
    doc = build(cfg, db)
    s = doc["payload"]["summary"]
    assert s["key_replacements"] and s["status"] == "Needs attention"
    assert any("replaced without the old key on 2026-11-16" in x for x in s["reasons"])
    assert any("without the old key (lost or removed)" in x for x in doc["payload"]["limits"])
    r = V.verify(doc)
    assert r.ok and any("replaced without the old key" in n for n in r.notes), r.problems
    # an ordinary record cannot switch keys silently
    bad = copy.deepcopy(doc)
    for e in bad["payload"]["chain"]["entries"]:
        if e["body"]["kind"] == "key_replaced":
            e["body"]["kind"] = "daily"
    assert not V.verify(resign(bad)).ok
