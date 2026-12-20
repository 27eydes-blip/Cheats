"""Phase 4: the monthly report's ranked "Here's what to fix" list and its supporting-records section."""

from __future__ import annotations

import re
import time
from datetime import datetime, timezone

import pytest

from sentinel import audit, fixlist, records
from sentinel import security_report as R
from sentinel.config import Config
from sentinel.db import Database
from sentinel.monthly import bounds

NOW = datetime.now(timezone.utc)
MONTH = NOW.strftime("%Y-%m")
# Words an office manager should not have to know. Commands and settings go in for_it only.
JARGON = re.compile(r"(?-i:sentinel [a-z])|--|\[|\]|fanotify|sha-?256|\bpid\b|toml|daemon|\bcli\b|stdout|sudo|config\b|"
                    r"canar(y|ies)|allowlist|dry-run|heartbeat", re.I)


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat(timespec="seconds")


def working_month(cfg, db, tmp_path):
    """A normal month: one scan ran, and the watchers were up since the start of the month."""
    from sentinel.core import run_scan

    d = tmp_path / "docs"
    d.mkdir(exist_ok=True)
    (d / "letter.txt").write_text("hello")
    run_scan(cfg, db, d)
    a = datetime.fromisoformat(bounds(MONTH)[0]).timestamp()
    for name in ("canary-watcher", "file-watcher", "scheduler"):
        db.execute("INSERT INTO uptime(name, pid, start_epoch, end_epoch) VALUES (?,?,?,?)", (name, 1, a, time.time()))


def fixes(cfg, db):
    return R.collect(cfg, db, MONTH).fixes


def test_quiet_month_has_only_low_priority_items(cfg: Config, db: Database, tmp_path):
    working_month(cfg, db, tmp_path)
    out = fixes(cfg, db)
    ranks = [f["rank"] for f in out]
    assert ranks == sorted(ranks)
    keys = {f["key"] for f in out}
    assert "backups" in keys and "response_off" in keys and "anchor" in keys
    assert all(f["rank"] >= fixlist.THIS_MONTH for f in out)
    assert not any(f["rank"] == fixlist.FIX_TODAY for f in out)


def seed_bad_month(cfg: Config, db: Database, tmp_path):
    from sentinel.canary import deploy
    from sentinel.response import isolation as ISO

    now = time.time()
    c = deploy(cfg, db, tmp_path / "share")[0]
    db.execute("INSERT INTO canary_events(canary_id, token, path, event_type, occurred_at, process, suppressed)"
               " VALUES (?,?,?,?,?,?,0)", (c.id, c.token, c.path, "write_closed", iso(now - 60), "locker.exe"))
    db.execute("INSERT INTO response_incidents(at, epoch, level, dry_run, corroborated, status, signals, actions,"
               " notes) VALUES (?,?,3,0,1,'acted','{}','[]','[]')", (iso(now - 50), now - 50))
    db.execute("INSERT INTO response_incidents(at, epoch, level, dry_run, corroborated, status, signals, actions,"
               " notes) VALUES (?,?,3,1,1,'dry run','{}','[]','[]')", (iso(now - 40), now - 40))
    db.execute("INSERT INTO alerts(dedup_key, source, title, detail, severity, first_at, last_at, first_epoch,"
               " last_epoch) VALUES ('k','canary','t','d','critical',?,?,?,?)",
               (iso(now - 60), iso(now - 60), now - 60, now - 60))
    aid = db.query_one("SELECT id FROM alerts")["id"]
    db.execute("INSERT INTO alert_deliveries(alert_id, channel, kind, status, at, epoch, attempts, error)"
               " VALUES (?, 'email', 'alert', 'failed', ?, ?, 4, 'connection refused')", (aid, iso(now - 30), now - 30))
    working_month(cfg, db, tmp_path)
    ISO.isolate(cfg, lambda cmd: (0, ""), "linux")


def test_bad_month_ranks_the_urgent_things_first(cfg: Config, db: Database, tmp_path):
    seed_bad_month(cfg, db, tmp_path)
    out = fixes(cfg, db)
    keys = [f["key"] for f in out]
    assert keys[:4] == ["isolated", "ransomware", "decoy", "alerts_failing"], keys
    assert all(f["rank"] == fixlist.FIX_TODAY for f in out[:4]) and out[0]["label"] == "Fix today"
    assert "dry_run_hits" in keys and keys.index("dry_run_hits") > keys.index("alerts_failing")
    assert [f["rank"] for f in out] == sorted(f["rank"] for f in out)
    decoy = next(f for f in out if f["key"] == "decoy")
    assert "Payroll" in decoy["do"] or '"' in decoy["do"]  # names the decoy the staff should be asked about


def test_items_are_plain_english(cfg: Config, db: Database, tmp_path):
    seed_bad_month(cfg, db, tmp_path)
    cfg.reports.uptime_target = 99.0
    for f in fixes(cfg, db):
        for part in ("title", "why", "do"):
            assert not JARGON.search(f[part]), (f["key"], part, f[part])
            sentences = [s for s in re.split(r"[.!?]\s", f[part]) if s.strip()]
            assert all(len(s.split()) <= 32 for s in sentences), (f["key"], part)  # short sentences
        assert f["title"] and f["why"] and f["do"]


def test_supporting_records_count_what_happened(cfg: Config, db: Database):
    for ev in ("login", "login", "login_failed", "backup_create", "user_add", "config_changed"):
        audit.record(db, ev, "test", note="x")
    rows = {(r.area, r.record): r.this_month for r in records.collect(cfg, db, MONTH)}
    assert rows[("Access", "Dashboard sign-ins")] == "2 successful, 1 failed"
    assert rows[("Access", "Dashboard user accounts added, removed or changed")].startswith("1")
    assert rows[("Backups", "Encrypted backups of Sentinel's own records")].startswith("1 made")
    assert rows[("Backups", "Backups of the office's own files")] == "not tracked by Sentinel"
    assert rows[("Audit log", "Tamper-evident log entries written")] == "6"
    assert rows[("Audit log", "Integrity check of the whole log (at report time)")].startswith("intact")
    assert rows[("Audit log", "Changes to Sentinel's settings")].startswith("1")
    assert {a for a, _ in rows} == {"Access", "Alerts", "Backups", "Audit log", "Malware protection"}


def test_tampered_log_shows_in_records_and_fix_list(cfg: Config, db: Database, tmp_path):
    working_month(cfg, db, tmp_path)
    for _ in range(3):
        audit.record(db, "login", "test")
    db.execute("UPDATE audit_log SET actor='someone-else' WHERE id=2")
    rows = {r.record: r.this_month for r in records.collect(cfg, db, MONTH)}
    assert rows["Integrity check of the whole log (at report time)"].startswith("PROBLEMS FOUND")
    out = fixes(cfg, db)
    assert out[0]["key"] == "audit" and out[0]["rank"] == fixlist.FIX_TODAY


def test_records_only_count_this_month(cfg: Config, db: Database):
    audit.record(db, "login", "test")
    a, _ = bounds(MONTH)
    db.execute("UPDATE audit_log SET ts='2001-01-01T00:00:00+00:00'")  # breaks the chain too; that is fine here
    rows = {r.record: r.this_month for r in records.collect(cfg, db, MONTH)}
    assert rows["Dashboard sign-ins"] == "0 successful, 0 failed"


NO_CLAIM = re.compile(r"(?<!not )(?<!not make this office )\bHIPAA[- ]compliant\b|\bcompliant with HIPAA|"
                      r"\bHIPAA certified|\bmeets HIPAA", re.I)


def test_report_shows_both_sections_and_never_claims_compliance(cfg: Config, db: Database, tmp_path):
    seed_bad_month(cfg, db, tmp_path)
    data, paths = R.generate(cfg, db, MONTH)
    html = next(p for p in paths if p.suffix == ".html").read_text()
    assert "Here&#39;s what to fix" in html or "Here's what to fix" in html
    assert "Supporting records" in html and "not proof of compliance" in html
    assert "does not make this office HIPAA compliant" in html
    assert not NO_CLAIM.search(html)
    assert html.index("This computer is cut off") < html.index("Something touched a decoy file")
    assert "For IT:" in html  # technical detail kept apart
    pdf = next(p for p in paths if p.suffix == ".pdf").read_bytes()
    assert pdf.startswith(b"%PDF")
    from tests.test_security_report import text_of

    text = text_of(pdf)
    flat = re.sub(r"\s+", "", text).lower()  # headings are spaced-out capitals in the PDF text
    assert "here'swhattofix" in flat and "supportingrecords" in flat and "notproofofcompliance" in flat
    assert "fixtodaythiscomputeriscutoff" in flat  # the most urgent item comes first
    assert not NO_CLAIM.search(text)


def test_reportlab_fallback_has_both_sections(cfg: Config, db: Database, tmp_path):
    seed_bad_month(cfg, db, tmp_path)
    pdf = R._reportlab_pdf(R.collect(cfg, db, MONTH))
    from tests.test_security_report import text_of

    flat = re.sub(r"\s+", "", text_of(pdf)).lower()
    assert "what" in flat and "tofix" in flat and "supportingrecords" in flat and "notproofofcompliance" in flat


def test_sample_report_has_the_new_sections(cfg: Config, db: Database):
    data, paths = R.generate(cfg, db, MONTH, sample=True)
    html = next(p for p in paths if p.suffix == ".html").read_text()
    assert data.fixes and data.records and "Supporting records" in html and "SAMPLE DATA" in html


def test_hostile_text_is_escaped_in_the_fix_list(cfg: Config, db: Database, tmp_path):
    from sentinel.canary import deploy

    c = deploy(cfg, db, tmp_path / "s")[0]
    evil = str(tmp_path / "s" / "<script>alert(1)</script>.xlsx")
    db.execute("INSERT INTO canary_events(canary_id, token, path, event_type, occurred_at, suppressed)"
               " VALUES (?,?,?,?,?,0)", (c.id, c.token, evil, "opened", iso(time.time())))
    html = R.render_html(cfg, R.collect(cfg, db, MONTH))
    assert "<script>alert(1)</script>" not in html and "&lt;script&gt;" in html
