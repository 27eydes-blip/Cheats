"""Phase 2: believable decoys by office type, plausible fake contents, several locations, rich alerts."""

from __future__ import annotations

import importlib
import os
import re
import shutil
import subprocess
import sys
import time
import zipfile
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest

from sentinel import cli
from sentinel.alerts.engine import AlertEngine
from sentinel.alerts.transports import MockTransport
from sentinel.canary import CanaryWatcher, deploy, deploy_many, suggested_locations
from sentinel.canary import profiles as P
from sentinel.canary.baits import build_bait, new_token
from sentinel.canary.describe import computer_name, describe, os_note
from sentinel.config import Config, load_config

LINUX = sys.platform.startswith("linux")
D = importlib.import_module("sentinel.canary.deploy")
YEAR = date.today().year


def all_decoys(tmp_path: Path) -> dict[str, list[Path]]:
    out = {}
    for ot in P.OFFICE_TYPES:
        d = tmp_path / ot
        d.mkdir()
        paths = []
        for n in P.decoy_names(ot):
            _, data = build_bait(n, new_token(), ot)
            (d / n).write_bytes(data)
            paths.append(d / n)
        out[ot] = paths
    return out


# ---- names -------------------------------------------------------------------------------------
def test_each_office_type_has_believable_names():
    names = {ot: P.decoy_names(ot) for ot in P.OFFICE_TYPES}
    assert f"{YEAR} Tax Returns - Client Summary.xlsx" in names["accounting"]
    assert "Patient Billing.xlsx" in names["medical"] and "Patient Billing.xlsx" in names["dental"]
    assert "Payroll Master.xlsx" in names["general"]
    assert "Client Trust Account Ledger.xlsx" in names["legal"]
    for ot, ns in names.items():
        assert len(ns) == len(set(ns)) >= 5, ot
        exts = {Path(n).suffix for n in ns}
        assert exts == {".xlsx", ".docx", ".txt"}, ot  # a mix, like a real folder
        for n in ns:
            assert P.theme_for(n, ot), n
            assert not re.search(r"decoy|canary|bait|sentinel|honey|trap", n, re.I)  # nothing gives it away
    assert P.theme_for("2019 Tax Returns - Client Summary.xlsx") == "tax_returns"  # any year
    assert P.theme_for("Holiday Party.xlsx") is None


def test_placement_spreads_a_different_mix_per_folder():
    plan = P.plan_placement("accounting", ["/a", "/b", "/c", "/a"], per_location=3)
    assert list(plan) == ["/a", "/b", "/c"]  # duplicates dropped
    assert all(len(v) == 3 and len(set(v)) == 3 for v in plan.values())
    assert plan["/a"] != plan["/b"] != plan["/c"]
    assert set().union(*plan.values()) == set(P.decoy_names("accounting"))  # every decoy used somewhere


# ---- contents: plausible, harmless, valid --------------------------------------------------------
FULL_SSN = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
LONG_DIGITS = re.compile(r"\d{9,}")
PHONE = re.compile(r"\(\d{3}\) \d{3}-\d{4}")
EMAIL = re.compile(r"[\w.+-]+@([\w.-]+)")


def visible_text(path: Path) -> str:
    if path.suffix == ".txt":
        return path.read_text()
    with zipfile.ZipFile(path) as zf:
        part = "xl/worksheets/sheet1.xml" if path.suffix == ".xlsx" else "word/document.xml"
        return re.sub(r"<[^>]+>", " ", zf.read(part).decode())


def test_fake_passwords_never_look_like_links():
    from sentinel.canary.profiles import Fake

    f = Fake("many")  # found on a CI runner: a random 12-character password contained "http" (~1 in 100,000)
    for _ in range(400_000):
        pw = f.password().lower()
        assert "http" not in pw and "www" not in pw


def test_contents_are_fake_by_construction(tmp_path):
    for ot, paths in all_decoys(tmp_path).items():
        for p in paths:
            text = visible_text(p)
            token_free = re.sub(r"[0-9a-f]{32}", "", text)
            assert not FULL_SSN.search(token_free), (p, FULL_SSN.search(token_free))
            assert not LONG_DIGITS.search(token_free), (p, LONG_DIGITS.search(token_free))  # no full account numbers
            for ph in PHONE.findall(text):
                assert ph[6:].startswith("555-01"), ph  # the range reserved for fiction
            for dom in EMAIL.findall(text):
                assert dom == "example.com" or dom.endswith(".example"), dom
            assert "http" not in text.lower() and "www." not in text.lower()  # no links
            assert len(text) > 200, p  # real-looking amount of content, not a stub


def test_office_decoys_are_plain_documents_with_no_active_content(tmp_path):
    allowed = {"[Content_Types].xml", "_rels/.rels", "docProps/core.xml", "xl/workbook.xml",
               "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "word/document.xml"}
    for paths in all_decoys(tmp_path).values():
        for p in paths:
            if p.suffix == ".txt":
                continue
            with zipfile.ZipFile(p) as zf:
                assert zf.testzip() is None
                assert set(zf.namelist()) <= allowed, set(zf.namelist()) - allowed  # no macros, embeds, links
                for name in zf.namelist():
                    assert b"TargetMode=\"External\"" not in zf.read(name)
                assert P.HARMLESS_NOTE.encode() in zf.read("docProps/core.xml")  # properties say what it is


def test_decoys_open_in_real_office_libraries(tmp_path):
    openpyxl = pytest.importorskip("openpyxl")
    docx = pytest.importorskip("docx")
    for paths in all_decoys(tmp_path).values():
        for p in paths:
            if p.suffix == ".xlsx":
                ws = openpyxl.load_workbook(p).active
                header = [c.value for c in ws[1]]
                assert ws.max_row >= 9 and all(header), (p, header)
                assert all(len(r) == len(header) for r in ws.iter_rows(values_only=True))
            elif p.suffix == ".docx":
                paras = [x.text for x in docx.Document(str(p)).paragraphs]
                assert sum(1 for t in paras if t.strip()) >= 5, p


@pytest.mark.skipif(not shutil.which("soffice"), reason="LibreOffice not installed")
def test_decoys_open_in_libreoffice(tmp_path):
    """The strictest check available here: LibreOffice must convert every Office decoy."""
    files = [p for ps in all_decoys(tmp_path).values() for p in ps if p.suffix in (".xlsx", ".docx")]
    out = tmp_path / "converted"
    for kind, target in ((".xlsx", "csv"), (".docx", "txt")):
        batch = [str(p) for p in files if p.suffix == kind]
        r = subprocess.run(["soffice", "--headless", f"-env:UserInstallation=file://{tmp_path}/lo",
                            "--convert-to", target, "--outdir", str(out), *batch],
                           capture_output=True, text=True, timeout=240)
        assert r.returncode == 0, r.stderr
    converted = list(out.iterdir())
    assert len(converted) == len({p.name for p in files})  # same names in two folders collapse
    assert all(c.stat().st_size > 100 for c in converted)
    ledger = next(c for c in converted if c.name.startswith("Client Trust Account Ledger"))
    rows = ledger.read_text().splitlines()
    assert rows[0].startswith("Date,") and len(rows) > 20


def test_trust_ledger_is_chronological_and_balances(tmp_path):
    rows = P.sheet("trust_ledger", new_token(), YEAR)[1][1:]
    days = [(r[0][6:], r[0][:5]) for r in rows]
    assert days == sorted(days)
    bal = None
    for r in rows:
        dep = float(r[3].replace(",", "") or 0)
        dis = float(r[4].replace(",", "") or 0)
        now = float(r[5].replace(",", ""))
        if bal is not None:
            assert abs(bal + dep - dis - now) < 0.02
        assert now > 0
        bal = now


def test_no_dates_in_the_future_except_upcoming_court_dates(tmp_path):
    today = date.today()
    for theme in ("tax_returns", "payroll", "patient_billing", "insurance_claims", "trust_ledger", "employees"):
        for r in P.sheet(theme, new_token(), YEAR)[1][1:]:
            for v in r:
                if re.fullmatch(r"\d{2}/\d{2}/\d{4}", v):
                    m, d, y = map(int, v.split("/"))
                    assert date(y, m, d) <= today, (theme, v)


def test_contents_differ_between_installs():
    a = build_bait("Payroll Master.xlsx", new_token(), "general")[1]
    b = build_bait("Payroll Master.xlsx", new_token(), "general")[1]
    assert visible_text_bytes(a) != visible_text_bytes(b)  # no fixed fingerprint an attacker could learn


def visible_text_bytes(data: bytes) -> bytes:
    import io

    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        return zf.read("xl/worksheets/sheet1.xml")


def test_token_is_in_the_raw_bytes_so_copies_are_recognised(tmp_path):
    for ot in P.OFFICE_TYPES:
        for n in P.decoy_names(ot):
            tok = new_token()
            assert tok.encode() in build_bait(n, tok, ot)[1], (ot, n)


# ---- deploying ---------------------------------------------------------------------------------
def test_deploy_uses_the_office_type_and_backdates(cfg: Config, db, tmp_path):
    cfg.canary.office_type = "medical"
    placed = deploy(cfg, db, tmp_path / "share")
    names = {Path(c.path).name for c in placed}
    assert names <= set(P.decoy_names("medical")) and len(names) == 3
    now = time.time()
    for c in placed:
        age_days = (now - os.stat(c.path).st_mtime) / 86400
        assert D.BACKDATE_DAYS[0] - 1 <= age_days <= D.BACKDATE_DAYS[1] + 1  # looks like an old file
        if c.path.endswith(".xlsx"):
            with zipfile.ZipFile(c.path) as zf:
                created = re.search(rb"<dcterms:created[^>]*>(\d{4}-\d{2}-\d{2})", zf.read("docProps/core.xml"))
            assert created and created.group(1).decode() != date.today().isoformat()


def test_explicit_bait_files_still_win(cfg: Config, db, tmp_path):
    cfg.canary.bait_files = ["passwords.xlsx", "wallet_backup.txt"]
    assert sorted(Path(c.path).name for c in deploy(cfg, db, tmp_path / "s")) == ["passwords.xlsx",
                                                                                   "wallet_backup.txt"]


def test_deploy_many_places_in_several_folders_and_is_rerunnable(cfg: Config, db, tmp_path):
    cfg.canary.office_type = "legal"
    dirs = [tmp_path / "main", tmp_path / "Documents", tmp_path / "share"]
    for d in dirs:
        d.mkdir()
    (dirs[2] / P.plan_placement("legal", [str(d) for d in dirs])[str(dirs[2])][0]).write_text("a real file")
    res = deploy_many(cfg, db, [*dirs, tmp_path / "missing"])
    folders = {str(Path(c.path).parent) for c in res.placed}
    assert folders == {str(dirs[0]), str(dirs[1])}
    assert "refusing to overwrite" in res.skipped[str(dirs[2])]
    assert res.skipped[str(tmp_path / "missing")] == "folder not found"
    assert (dirs[2] / P.plan_placement("legal", [str(d) for d in dirs])[str(dirs[2])][0]).read_text() == "a real file"
    mixes = [sorted(Path(c.path).name for c in res.placed if Path(c.path).parent == d) for d in dirs[:2]]
    assert mixes[0] != mixes[1]
    again = deploy_many(cfg, db, dirs[:2])
    assert again.placed == [] and all("already has decoy files" in v for v in again.skipped.values())


def test_deploy_many_skips_folders_it_cannot_write(cfg: Config, db, tmp_path, monkeypatch):
    d = tmp_path / "ro"
    d.mkdir()
    monkeypatch.setattr(D.os, "access", lambda p, mode: False)
    res = deploy_many(cfg, db, [d])
    assert res.placed == [] and res.skipped[str(d)] == "no permission to write there"


def test_suggested_locations_cover_main_documents_and_shared_drives(tmp_path, monkeypatch):
    home = tmp_path / "home"
    (home / "Documents").mkdir(parents=True)
    share = tmp_path / "mnt" / "office"
    share.mkdir(parents=True)
    main = tmp_path / "data"
    main.mkdir()
    monkeypatch.setattr(Path, "home", lambda: home)
    parts = [SimpleNamespace(device="//nas/office", mountpoint=str(share), fstype="cifs", opts="rw"),
             SimpleNamespace(device="/dev/sda1", mountpoint=str(tmp_path), fstype="ext4", opts="rw"),
             SimpleNamespace(device="Z:\\", mountpoint=str(tmp_path / "nope"), fstype="NTFS", opts="rw,remote")]
    import psutil

    monkeypatch.setattr(psutil, "disk_partitions", lambda all=True: parts)
    monkeypatch.setattr(D.sys, "platform", "linux")
    assert D.shared_drives() == [str(share)]
    assert suggested_locations([str(main), str(main)]) == [str(main), str(home / "Documents"), str(share)]
    monkeypatch.setattr(D.sys, "platform", "win32")  # Windows: mapped drives carry "remote"
    win_share = tmp_path / "nope"
    win_share.mkdir()
    assert D.shared_drives() == [str(win_share)]


def test_config_validates_office_type(tmp_path):
    p = tmp_path / "s.toml"
    p.write_text('data_dir = "st"\n[canary]\noffice_type = "dental"\nper_location = 2\n')
    assert load_config(p).canary.office_type == "dental"
    for bad, msg in (('office_type = "bakery"', "office_type"), ("per_location = 9", "per_location"),
                     ('bait_files = ["../x.xlsx"]', "bait_files")):
        p.write_text(f'data_dir = "st"\n[canary]\n{bad}\n')
        with pytest.raises(Exception, match=msg):
            load_config(p)


def test_cli_plan_writes_nothing_and_deploy_places(cfg: Config, db, tmp_path, capsys, monkeypatch):
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir()
    b.mkdir()
    monkeypatch.setattr(cli, "load_config", lambda *x, **k: cfg, raising=False)
    rc = cli.cmd_canary_plan(cfg, SimpleNamespace(directory=[str(a), str(b)], office_type="accounting"))
    out = capsys.readouterr().out
    assert rc == 0 and "Payroll Master.xlsx" in out and "Nothing was written" in out
    assert list(a.iterdir()) == [] and list(b.iterdir()) == []
    rc = cli.cmd_canary_deploy(cfg, SimpleNamespace(directory=[str(a), str(b)], office_type="accounting"))
    out = capsys.readouterr().out
    assert rc == 0 and "6 decoy file(s) (accounting office) in 2 folder(s)" in out
    assert len(list(a.iterdir())) == 3 and len(list(b.iterdir())) == 3


# ---- rich, honest alerts -----------------------------------------------------------------------
EV = {"path": "/srv/office/Payroll Master.xlsx", "event_type": "write_closed", "occurred_at": "2026-03-04T15:06:07+00:00",
      "pid": 4242, "process": "evil.exe", "exe": "/tmp/evil.exe", "username": "frontdesk", "attribution": "fanotify",
      "details": None}


def test_alert_names_decoy_time_computer_program_and_user(cfg: Config):
    cfg.client.machines = ["FRONT-DESK-PC"]
    title, lines = describe(cfg, EV, platform="linux")
    text = "\n".join(lines)
    assert title == "Decoy file written to: Payroll Master.xlsx on FRONT-DESK-PC"
    assert "Decoy: Payroll Master.xlsx" in text and "Where: /srv/office/Payroll Master.xlsx" in text
    assert "15:06:07 UTC" in text and "Computer: FRONT-DESK-PC" in text
    assert "Program: evil.exe (process 4242)" in text and "Program file: /tmp/evil.exe" in text
    assert "User: frontdesk" in text and "How sure: Exact" in text
    assert "can usually name the program" in text


def test_alert_is_honest_when_the_program_is_unknown(cfg: Config):
    ev = {**EV, "pid": None, "process": None, "exe": None, "username": None, "attribution": "none",
          "details": '{"logged_in_users": ["frontdesk"]}', "event_type": "modified"}
    _, win = describe(cfg, ev, platform="win32")
    text = "\n".join(win)
    assert "Program: not identified" in text and "signed in at the time: frontdesk" in text
    assert "only notices when a decoy is changed, renamed or deleted" in text
    assert "does not tell Sentinel which program" in text
    mac = "\n".join(describe(cfg, ev, platform="darwin")[1])
    assert "not which program changed it" in mac and "does not always update" in mac
    for plat in ("linux", "darwin", "win32", "sunos5"):
        assert os_note(plat)


def test_alert_explains_guessed_attribution_and_moves(cfg: Config):
    ev = {**EV, "attribution": "snapshot-cmdline", "event_type": "moved",
          "details": '{"dest_path": "/srv/office/Payroll Master.xlsx.locked"}'}
    title, lines = describe(cfg, ev, platform="linux")
    text = "\n".join(lines)
    assert "renamed or moved" in title and "Moved to: /srv/office/Payroll Master.xlsx.locked" in text
    assert "How sure: A guess" in text


def test_computer_name_falls_back_to_hostname(cfg: Config):
    import socket

    cfg.client.machines = []
    assert computer_name(cfg) == socket.gethostname()


@pytest.mark.skipif(not LINUX, reason="process attribution through inotify/fanotify needs Linux")
def test_real_watcher_end_to_end_alert_names_the_program(cfg: Config, db, tmp_path):
    """A separate process rewrites a new-style decoy; the alert names the decoy, the computer and
    the program, and contains no command line."""
    cfg.canary.office_type = "accounting"
    cfg.client.machines = ["ACCT-PC-2"]
    placed = deploy(cfg, db, tmp_path / "share")
    target = next(c for c in placed if c.path.endswith(".xlsx"))
    eng = AlertEngine(cfg, db, transports={"email": MockTransport(), "sms": MockTransport()})
    eng.check()  # baseline
    w = CanaryWatcher(cfg, db)
    w.start()
    try:
        time.sleep(0.3)
        proc = subprocess.Popen([sys.executable, "-c",
                                 "import sys,time; f=open(sys.argv[1],'r+b'); f.write(b'ENCRYPTED'); f.flush();"
                                 " time.sleep(1.5); f.close()", target.path, "--secret=hunter2"])
        end = time.time() + 8
        while time.time() < end and not db.query("SELECT 1 FROM canary_events WHERE pid=?", (proc.pid,)):
            time.sleep(0.1)
        proc.wait(timeout=10)
    finally:
        w.stop()
    # The watcher raises the alert itself, in the background, as soon as it records the event.
    eng.check()
    end = time.time() + 10
    while time.time() < end:
        raised = db.query("SELECT * FROM alerts WHERE source='canary'")
        mine = [a for a in raised if f"process {proc.pid}" in a["detail"]]
        if mine:
            break
        time.sleep(0.1)
    assert mine, ([a["detail"] for a in raised], db.query("SELECT * FROM canary_events"))
    a = mine[0]
    name = Path(target.path).name
    assert name in a["title"] and "ACCT-PC-2" in a["title"]
    assert "python" in a["detail"].lower() and "Computer: ACCT-PC-2" in a["detail"]
    assert "hunter2" not in a["detail"]
