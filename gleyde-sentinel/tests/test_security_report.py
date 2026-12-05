"""Phase 2B-2 item 2: client-facing monthly security report."""
from __future__ import annotations

import json
import os
import stat
import time
from datetime import datetime, timezone
from pathlib import Path

import pytest

from sentinel import cli
from sentinel import security_report as R
from sentinel.alerts.engine import AlertEngine, AlertInput
from sentinel.alerts.transports import MockTransport
from sentinel.canary import health
from sentinel.config import Config
from sentinel.core import run_scan
from sentinel.db import Database
from sentinel.monthly import bounds
from sentinel.scanner.checks import EICAR

MONTH = "2026-10"
START = datetime(2026, 10, 1, tzinfo=timezone.utc).timestamp()
END = datetime(2026, 11, 1, tzinfo=timezone.utc).timestamp()
HOSTILE = ('<script>alert(1)</script>"\'><img src=x onerror=alert(2)>\u202egnp.exe\n\r\x00'
           '{{7*7}} url(http://evil.invalid/x) ' + "A" * 4000)


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat(timespec="seconds")


def span(db: Database, name: str, a: float, b: float, pid: int = 1) -> None:
    """An unbroken run of heartbeats from a to b (what record_uptime builds, beat by beat)."""
    db.execute("INSERT INTO uptime(name, pid, start_epoch, end_epoch) VALUES (?,?,?,?)", (name, pid, a, b))


def text_of(pdf: bytes) -> str:
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(pdf)
    return "\n".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))


# ---- uptime ---------------------------------------------------------------------------------
def test_uptime_from_heartbeats(db: Database):
    assert health.uptime_between(db, "canary-watcher", START, END, now=END + 10).percent is None  # never ran
    span(db, "canary-watcher", START, START + 10 * 86400, pid=1)  # 10 days up
    span(db, "canary-watcher", START + 15 * 86400, END, pid=2)  # 5 days down, then up (new process)
    u = health.uptime_between(db, "canary-watcher", START, END, now=END + 10)
    assert 83.0 < u.percent < 84.0 and u.outages == 1 and 4.9 * 86400 < u.longest_outage < 5.1 * 86400
    # installed mid-month: the window starts at the first heartbeat, not the 1st
    health.record_uptime(db, "file-watcher", START + 20 * 86400, pid=3)
    health.record_uptime(db, "file-watcher", START + 20 * 86400 + 30, pid=3)
    u = health.uptime_between(db, "file-watcher", START, END, now=START + 20 * 86400 + 40)
    assert u.percent == 100.0 and u.since == START + 20 * 86400


def test_beat_records_uptime(db: Database):
    health.beat(db, 3, "poll", "x", now=1000.0)
    health.beat(db, 3, "poll", "x", now=1030.0)
    health.beat(db, 3, "poll", "x", now=5000.0)  # gap over 5 min: new interval
    rows = db.query("SELECT start_epoch, end_epoch FROM uptime ORDER BY id")
    assert [(r["start_epoch"], r["end_epoch"]) for r in rows] == [(1000.0, 1030.0), (5000.0, 5000.0)]


# ---- empty month ----------------------------------------------------------------------------
def test_empty_month_is_clean_and_honest(cfg: Config, db: Database, tmp_path: Path):
    span(db, "file-watcher", START, END)
    data, paths = R.generate(cfg, db, MONTH, now=END + 86400)
    assert data.headline == "No threats detected"
    assert data.metrics["scans"] == 0 and data.metrics["quarantined"] == 0
    fw = next(u for u in data.uptime if u["name"] == "file-watcher")
    assert fw["percent"] > 99.9
    cw = next(u for u in data.uptime if u["name"] == "canary-watcher")
    assert cw["percent"] is None and cw["text"] == "no data (never ran)"  # not "100%"
    html = paths[1].read_text()
    assert "No threats detected" in html and "SAMPLE DATA" not in html
    # no scans in a finished month is a real finding
    assert data.status == R.NEEDS_ATTENTION and any("No scan ran" in p for p in data.problems)
    assert paths[0].read_bytes().startswith(b"%PDF")
    if os.name == "posix":
        assert all(stat.S_IMODE(p.stat().st_mode) == 0o600 for p in paths)


def test_nothing_ran_says_so(cfg: Config, db: Database):
    data = R.collect(cfg, db, MONTH, now=END + 10)
    assert data.uptime_headline.startswith("no data")
    assert data.status == R.NEEDS_ATTENTION and "nothing was protecting" in data.problems[0]


# ---- normal month ---------------------------------------------------------------------------
@pytest.fixture
def busy(cfg: Config, db: Database, tmp_path: Path) -> str:
    """Real activity this month: a scan that quarantines EICAR, a canary event, alerts."""
    cfg.scanner.workers = 0
    target = tmp_path / "t"
    target.mkdir()
    (target / "eicar.com").write_bytes(EICAR + b"\nPRIVATE-CONTENT-7731")
    (target / "ok.txt").write_text("fine")
    run_scan(cfg, db, target)
    now = datetime.now(timezone.utc)
    db.execute("INSERT INTO canary_events(path, event_type, occurred_at, process, pid, cmdline, username)"
               " VALUES ('/srv/share/salaries.xlsx', 'opened', ?, 'evilproc', 7, 'evilproc --token=s3cr3t', 'eve')",
               (now.isoformat(timespec="seconds"),))
    eng = AlertEngine(cfg, db, transports={"email": MockTransport(), "sms": MockTransport()})
    eng.raise_alert(AlertInput("canary", "x", "Canary opened"))
    span(db, "canary-watcher", time.time() - 3600, time.time(), pid=5)
    return now.strftime("%Y-%m")


def test_normal_month(cfg: Config, db: Database, busy: str):
    data, paths = R.generate(cfg, db, busy, client="Acme Dental")
    m = data.metrics
    assert m["scans"] == 1 and m["files"] == 2 and m["quarantined"] == 1 and m["canary"] == 1
    assert m["alerts"] == 1 and m["alerts_dry_run"] >= 1
    assert data.status == R.NEEDS_ATTENTION and data.client == "Acme Dental"
    assert any("decoy" in p for p in data.problems)
    assert any("evilproc" in a for a in data.actions)
    assert any("quarantined file(s)" in a for a in data.actions)
    assert data.quarantined[0][0].endswith("eicar.com") and len(data.quarantined[0][1]) == 64
    assert ("Threats quarantined", "1", "0", "up 1") in data.trend
    assert paths[0].name == f"security-{busy}-acme-dental.pdf"
    html = paths[1].read_text()
    for secret in ("PRIVATE-CONTENT-7731", "s3cr3t", "EICAR-STANDARD"):
        assert secret not in html and secret not in text_of(paths[0].read_bytes())
    assert "Acme Dental" in html and "Needs attention" in html
    pdf_text = text_of(paths[0].read_bytes())
    assert "Needs attention" in pdf_text and "eicar.com" in pdf_text


def test_protected_when_only_quarantine(cfg: Config, db: Database, busy: str):
    db.execute("UPDATE canary_events SET suppressed=1")
    db.execute("DELETE FROM alert_deliveries")
    data = R.collect(cfg, db, busy)
    assert data.status == R.PROTECTED, data.problems
    assert data.headline == "1 threat(s) quarantined"


# ---- hostile data ---------------------------------------------------------------------------
def test_hostile_filenames(cfg: Config, db: Database, busy: str):
    db.execute("UPDATE quarantine SET original_path=?", (HOSTILE,))
    db.execute("UPDATE canary_events SET path=?, process=?, username=?", (HOSTILE, HOSTILE[:300], "<b>u</b>"))
    data, paths = R.generate(cfg, db, busy, client='<i>Evil "client"</i>')
    html = paths[1].read_text()
    assert "<script>alert(1)" not in html and "<img src=x" not in html and "<b>u</b>" not in html
    assert "&lt;script&gt;" in html
    assert "\u202e" not in html and "\\u202e" in html and "\x00" not in html
    assert "evil.invalid" not in html or "url(http://evil.invalid" in html.replace("&#34;", '"')
    assert "A" * 400 not in html  # shortened, so the layout holds
    assert len(data.quarantined[0][0]) <= R.TEXT_MAX
    assert "<i>Evil" not in html and "&lt;i&gt;Evil" in html
    pdf = paths[0].read_bytes()
    assert pdf.startswith(b"%PDF") and "<script>" in text_of(pdf)  # shown as text, not run


def test_pdf_never_fetches_external_resources(cfg: Config, db: Database):
    if R.pdf_engine() != "weasyprint":
        pytest.skip("WeasyPrint not installed")
    from weasyprint import HTML

    f = R.data_only_fetcher()
    for url in ("http://evil.invalid/x.png", "file:///etc/passwd", "https://evil.invalid/a.css"):
        with pytest.raises(Exception):
            f(url)
    html = ('<link rel=stylesheet href="file:///etc/passwd"><img src="http://evil.invalid/x.png">'
            '<img src="file:///etc/hostname"><p style="background:url(https://evil.invalid/b)">x</p>')
    pdf = HTML(string=html, url_fetcher=f, base_url=None).write_pdf()
    assert pdf.startswith(b"%PDF")


def test_logo(cfg: Config, db: Database, tmp_path: Path):
    png = tmp_path / "logo.png"
    png.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\0" * 32)
    cfg.reports.logo = str(png)
    assert R._logo_data_uri(cfg)[0].startswith("data:image/png;base64,")
    svg = tmp_path / "logo.svg"
    svg.write_text("<svg onload=alert(1)>")
    cfg.reports.logo = str(svg)
    uri, warn = R._logo_data_uri(cfg)
    assert uri is None and "not a PNG" in warn
    html = R.render_html(cfg, R.collect(cfg, db, MONTH, now=END))
    assert "onload" not in html and "not a PNG" in html
    cfg.reports.logo = str(tmp_path / "missing.png")
    assert R._logo_data_uri(cfg)[0] is None


# ---- sample data ----------------------------------------------------------------------------
def test_sample_is_watermarked_and_separate(cfg: Config, db: Database):
    data, paths = R.generate(cfg, db, MONTH, sample=True)
    assert data.sample and all(p.name.startswith("sample-") for p in paths)
    html = paths[1].read_text()
    assert html.count("SAMPLE DATA") >= 3 and 'class="watermark"' in html
    assert "SAMPLE DATA" in text_of(paths[0].read_bytes())
    assert db.query_one("SELECT COUNT(*) n FROM scans")["n"] == 0  # nothing written to the database


# ---- CLI ------------------------------------------------------------------------------------
def test_cli_generate(cfg: Config, tmp_path: Path, capsys):
    c = tmp_path / "s.toml"
    c.write_text(f'data_dir = "{Path(cfg.data_dir).as_posix()}"\n')
    out = tmp_path / "out"
    assert cli.main(["--config", str(c), "report", "generate", "--month", MONTH, "--client", "Bob's Bakery",
                     "--out", str(out)]) == 0
    assert (out / f"security-{MONTH}-bob-s-bakery.pdf").is_file()
    assert "Bob's Bakery" in capsys.readouterr().out
    assert cli.main(["--config", str(c), "report", "generate", "--month", "2026-13"]) == 1
    assert cli.main(["--config", str(c), "report", "generate", "--month", MONTH, "--sample", "--format",
                     "html"]) == 0
    assert (cfg.reports_dir / f"sample-security-{MONTH}.html").is_file()


# ---- schedule + email -----------------------------------------------------------------------
def test_schedule_emails_pdf_once(cfg: Config, db: Database, busy: str):
    cfg.reports.email_monthly = True
    cfg.alerts.email_to = ["ops@example.invalid"]
    mock = MockTransport()
    nxt = datetime.fromisoformat(bounds(busy)[1]).timestamp() + 3600
    res = R.maybe_monthly(cfg, db, now=nxt, transports={"email": mock, "sms": MockTransport()})
    assert res["status"] == "dry-run" and res["month"] == busy
    msg = mock.sent[0]
    assert msg.to == ["ops@example.invalid"] and busy in msg.subject
    att = msg.attachments[0]
    assert att.mime == "application/pdf" and att.data.startswith(b"%PDF") and att.filename.endswith(".pdf")
    assert "PRIVATE-CONTENT" not in msg.body
    d = db.query_one("SELECT * FROM alert_deliveries WHERE kind='report'")
    assert d["status"] == "dry-run" and d["bucket"] is None
    assert R.maybe_monthly(cfg, db, now=nxt + 600, transports={"email": mock}) is None  # once
    assert len(mock.sent) == 1
    assert db.query_one("SELECT COUNT(*) n FROM alerts WHERE source='report'")["n"] == 1


def test_schedule_retries_then_alerts(cfg: Config, db: Database, busy: str):
    cfg.reports.email_monthly = True
    cfg.alerts.email_to = ["ops@example.invalid"]
    bad = MockTransport(fail="SMTP down")
    t = datetime.fromisoformat(bounds(busy)[1]).timestamp() + 3600
    assert R.maybe_monthly(cfg, db, now=t, transports={"email": bad})["status"] == "failed"
    assert R.maybe_monthly(cfg, db, now=t + 60, transports={"email": bad}) is None  # waits 6 h
    assert R.maybe_monthly(cfg, db, now=t + R.RETRY_SECONDS + 1, transports={"email": bad})["attempts"] == 2
    res = R.maybe_monthly(cfg, db, now=t + 2 * R.RETRY_SECONDS + 2, transports={"email": bad})
    assert res["attempts"] == 3
    assert R.maybe_monthly(cfg, db, now=t + 9 * R.RETRY_SECONDS, transports={"email": bad}) is None  # gave up
    al = db.query_one("SELECT * FROM alerts WHERE dedup_key LIKE 'report:email-%'")
    assert al and al["severity"] == "medium"


def test_schedule_skips_months_before_install(cfg: Config, db: Database):
    res = R.maybe_monthly(cfg, db, now=END + 3600)
    assert res["status"] == "skipped"
    assert not list(cfg.reports_dir.glob("security-*"))


def test_schedule_without_email_just_writes(cfg: Config, db: Database, busy: str):
    t = datetime.fromisoformat(bounds(busy)[1]).timestamp() + 60
    res = R.maybe_monthly(cfg, db, now=t)
    assert res["status"] == "written" and len(res["files"]) == 2
    assert not db.query("SELECT * FROM alert_deliveries WHERE kind='report'")


def test_cli_schedule(cfg: Config, db: Database, tmp_path: Path, capsys):
    c = tmp_path / "s.toml"
    c.write_text(f'data_dir = "{Path(cfg.data_dir).as_posix()}"\n[reports]\nemail_monthly = true\nemail_to = ["a@example.invalid"]\n')
    assert cli.main(["--config", str(c), "report", "schedule"]) == 0
    out = capsys.readouterr().out
    assert "email the PDF:  on, 1 recipient(s)" in out and "last run:       never" in out
    assert cli.main(["--config", str(c), "report", "schedule", "--run-now", "--month", MONTH, "--force"]) == 0
    out = capsys.readouterr().out
    assert f"{MONTH}: dry-run" in out
    outbox = [json.loads(x) for x in (cfg.data_dir / "alerts" / "outbox.jsonl").read_text().splitlines()]
    att = outbox[-1]["attachments"][0]
    assert set(att) == {"filename", "mime", "bytes", "sha256"}  # the outbox never holds the PDF bytes
    assert cli.main(["--config", str(c), "report", "schedule"]) == 0
    assert f"last run:       {MONTH}: dry-run" in capsys.readouterr().out


# ---- ReportLab fallback (the default on Windows), tested on every platform -----------------
@pytest.fixture
def reportlab_only(monkeypatch):
    monkeypatch.setenv(R.ENV_PDF_ENGINE, "reportlab")
    assert R.pdf_engine() == "reportlab"


def test_reportlab_fallback_normal(cfg: Config, db: Database, busy: str, reportlab_only):
    data, paths = R.generate(cfg, db, busy, client="Acme Dental", formats=("pdf",))
    text = text_of(paths[0].read_bytes())
    assert paths[0].read_bytes().startswith(b"%PDF")
    assert "Needs attention" in text and "Acme Dental" in text and "eicar.com" in text
    assert "PRIVATE-CONTENT-7731" not in text and "s3cr3t" not in text


def test_reportlab_fallback_empty_and_sample(cfg: Config, db: Database, reportlab_only):
    _, paths = R.generate(cfg, db, MONTH, formats=("pdf",), now=END + 10)
    assert "No threats detected" in text_of(paths[0].read_bytes())
    _, paths = R.generate(cfg, db, MONTH, formats=("pdf",), sample=True)
    assert text_of(paths[0].read_bytes()).count("SAMPLE DATA") >= 2  # title + watermark


def test_reportlab_fallback_hostile(cfg: Config, db: Database, busy: str, reportlab_only):
    db.execute("UPDATE quarantine SET original_path=?", (HOSTILE,))
    _, paths = R.generate(cfg, db, busy, client='<i>Evil "client"</i>', formats=("pdf",))
    assert paths[0].read_bytes().startswith(b"%PDF")
    assert "<script>" in text_of(paths[0].read_bytes())  # shown as text


def test_engine_choice(monkeypatch):
    monkeypatch.setenv(R.ENV_PDF_ENGINE, "reportlab")
    assert R.pdf_engine() == "reportlab"
    monkeypatch.setenv(R.ENV_PDF_ENGINE, "auto")
    monkeypatch.setattr(R.os, "name", "nt")
    assert R.pdf_engine() == "reportlab"  # Windows: no Pango, no attempt


def test_weasyprint_failure_falls_back(cfg: Config, db: Database, monkeypatch):
    if R.pdf_engine() != "weasyprint":
        pytest.skip("WeasyPrint cannot load here (no Pango): the fallback is the default and tested above")
    import weasyprint

    def boom(*a, **k):
        raise OSError("cannot load library 'pango-1.0-0'")

    monkeypatch.setattr(weasyprint, "HTML", boom)
    _, paths = R.generate(cfg, db, MONTH, formats=("pdf",), now=END)
    assert "Monthly Security Report" in text_of(paths[0].read_bytes())
