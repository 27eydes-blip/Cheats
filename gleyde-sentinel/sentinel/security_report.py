"""Client-facing monthly security report (Phase 2B-2 item 2).

``sentinel report generate --month YYYY-MM [--client NAME]`` writes
``<data_dir>/reports/security-YYYY-MM[-client].{html,pdf}`` (0600): a short,
plain-English report for the client. ``sentinel report monthly`` (Phase 2B) is
still there for the detailed technical audit.

Every number comes from the local database. Nothing is estimated: if the watcher
never sent a heartbeat, uptime says "no data", not 100%. A month with no
findings gets a clean "No threats detected" report with the real numbers.

The PDF is rendered with WeasyPrint from the same HTML (ReportLab fallback if
WeasyPrint cannot be imported). WeasyPrint is given a URL fetcher that refuses
everything except inline ``data:`` URIs, so nothing in a report can make it load
a file or a URL. Every value goes through Jinja autoescaping and ``safe_text``
(control and bidi characters made visible, very long values shortened), so a
hostile file name can neither inject markup nor break the layout.

Reports carry paths, hashes, scores, counts and process names. Never file
contents, never command lines, never credentials.

``maybe_monthly`` (scheduler daemon, every tick) writes last month's report on
the 1st and, with ``[reports] email_monthly = true``, emails the PDF through the
alert email transport (dry-run unless real email is configured).
"""

from __future__ import annotations

import base64
import os
import random
import re
import socket
import time
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from jinja2 import Environment, FileSystemLoader, select_autoescape

from sentinel import __version__
from sentinel.config import Config
from sentinel.db import Database, utcnow
from sentinel.monthly import MONTH_RE, ReportError, bounds, month_of, previous_month
from sentinel.logutil import swallowed

TEMPLATES = Path(__file__).parent / "dashboard" / "templates"
LIST_MAX = 25  # rows per table in the client report
TEXT_MAX = 160  # characters per value before it is shortened in the middle
LOGO_MAX = 512 * 1024
# Not "Protected": the report can only say that nothing Sentinel checks needs attention, not that the office is safe.
PROTECTED = "No issues found"
NEEDS_ATTENTION = "Needs attention"
WATCHERS = (("canary-watcher", "Canary watcher"), ("file-watcher", "Real-time file watcher"),
            ("scheduler", "Scan scheduler"))
_INVISIBLE = re.compile("[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]")


def safe_text(value: Any, limit: int = TEXT_MAX) -> str:
    """A value as display text: control, bidi and zero-width characters shown as \\uXXXX,
    shortened in the middle past ``limit``. HTML escaping is Jinja's job (autoescape)."""
    s = "" if value is None else str(value)
    out = []
    for ch in s:
        if _INVISIBLE.match(ch) or unicodedata.category(ch) in ("Cc", "Cs", "Co", "Cf", "Zl", "Zp"):
            out.append(f"\\u{ord(ch):04x}")
        else:
            out.append(ch)
    s = "".join(out)
    if len(s) > limit:
        keep = (limit - 1) // 2
        s = s[:keep] + "\u2026" + s[-keep:]
    return s


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "client"


# ---- data -----------------------------------------------------------------------------------
@dataclass
class ReportData:
    month: str
    client: str
    host: str
    period: str
    generated_at: str = field(default_factory=utcnow)
    version: str = __version__
    sample: bool = False
    partial: bool = False  # the month is not over yet
    status: str = PROTECTED
    headline: str = ""
    summary: str = ""
    metrics: dict[str, Any] = field(default_factory=dict)
    previous: dict[str, Any] = field(default_factory=dict)
    trend: list[tuple[str, Any, Any, str]] = field(default_factory=list)  # label, now, before, change
    uptime: list[dict[str, Any]] = field(default_factory=list)
    uptime_headline: str = "no data"
    websites: list[dict[str, Any]] = field(default_factory=list)  # Phase 3A: website / email-domain monitor
    ruleset: str = ""
    quarantined: list[list[str]] = field(default_factory=list)
    canary: list[list[str]] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)  # why "Needs attention"
    actions: list[str] = field(default_factory=list)
    # Phase 4: ranked plain-English "Here's what to fix" list and supporting records (not a compliance claim)
    fixes: list[dict[str, Any]] = field(default_factory=list)
    records: list[dict[str, Any]] = field(default_factory=list)
    records_note: str = ""
    machines: list[str] = field(default_factory=list)
    plan: str = ""
    brand: str = "Gleyde Technologies"


def _epoch(iso: str) -> float:
    return datetime.fromisoformat(iso).timestamp()


def _counts(db: Database, month: str) -> dict[str, int]:
    a, b = bounds(month)

    def one(sql: str, *extra: Any) -> int:
        return int(db.query_one(sql, (*extra, a, b))["n"] or 0)

    return {
        "scans": one("SELECT COUNT(*) n FROM scans WHERE started_at>=? AND started_at<?"),
        # unique files: one file scanned every night is one file, not thirty
        "files": one("SELECT COUNT(DISTINCT r.path) n FROM scan_results r JOIN scans s ON s.id=r.scan_id"
                     " WHERE s.started_at>=? AND s.started_at<?"),
        "file_checks": one("SELECT COALESCE(SUM(files_scanned),0) n FROM scans WHERE started_at>=? AND started_at<?"),
        "quarantined": one("SELECT COUNT(*) n FROM quarantine WHERE quarantined_at>=? AND quarantined_at<?"),
        "canary": one("SELECT COUNT(*) n FROM canary_events WHERE suppressed=0 AND occurred_at>=? AND occurred_at<?"),
        "alerts": one("SELECT COUNT(*) n FROM alerts WHERE first_at>=? AND first_at<?"),
        "alerts_sent": one("SELECT COUNT(*) n FROM alert_deliveries WHERE status='sent' AND at>=? AND at<?"),
        "alerts_dry_run": one("SELECT COUNT(*) n FROM alert_deliveries WHERE status='dry-run' AND at>=? AND at<?"),
        "alerts_failed": one("SELECT COUNT(*) n FROM alert_deliveries WHERE status='failed' AND at>=? AND at<?"),
        "alerts_suppressed": one("SELECT COUNT(*) n FROM alert_deliveries WHERE status='rate_limited'"
                                 " AND at>=? AND at<?"),
        "runs": one("SELECT COUNT(*) n FROM schedule_runs WHERE started_at>=? AND started_at<?"),
        "runs_bad": one("SELECT COUNT(*) n FROM schedule_runs WHERE status IN ('failed','missed')"
                        " AND started_at>=? AND started_at<?"),
    }


def _flagged_not_quarantined(cfg: Config, db: Database, month: str) -> int:
    a, b = bounds(month)
    return int(db.query_one(
        "SELECT COUNT(DISTINCT r.sha256) n FROM scan_results r JOIN scans s ON s.id=r.scan_id"
        " WHERE r.score>=? AND s.started_at>=? AND s.started_at<?"
        " AND r.sha256 NOT IN (SELECT sha256 FROM quarantine WHERE sha256 IS NOT NULL)",
        (cfg.quarantine.threshold, a, b))["n"] or 0)


def _ruleset(cfg: Config) -> str:
    try:
        from sentinel.ruleset.overview import overview

        act = overview(cfg)["active"]
        if act:
            return f"{act['version']} ({act['rules']} community rules) + starter rules"
        return "starter rules only (no community ruleset promoted)"
    except Exception as exc:  # noqa: BLE001 - a broken ruleset dir must not stop the report
        return f"unreadable ({type(exc).__name__})"


def _change(now: int, before: int, lower_is_better: bool = False) -> str:
    d = now - before
    if d == 0:
        return "no change"
    word = "up" if d > 0 else "down"
    return f"{word} {abs(d):,}"


def _fmt(n: Any) -> str:
    return f"{n:,}" if isinstance(n, int) else str(n)


def _month_name(month: str) -> str:
    return datetime.strptime(month, "%Y-%m").strftime("%B %Y")


def collect(cfg: Config, db: Database, month: str, client: str | None = None, now: float | None = None) -> ReportData:
    """Everything the report says, from the database. No estimates."""
    from sentinel import keystore
    from sentinel.canary.health import scheduler_health, uptime_between, watcher_health

    now = time.time() if now is None else now
    a, b = bounds(month)
    prof = cfg.client
    client_name = client or prof.name or socket.gethostname()
    d = ReportData(month, safe_text(client_name, 80), safe_text(socket.gethostname(), 80),
                   f"{a[:10]} to {b[:10]} (UTC)", brand=safe_text(cfg.reports.brand_name, 80))
    d.machines = [safe_text(m, 80) for m in prof.machines]
    d.plan = safe_text(prof.plan, 40)
    d.partial = now < _epoch(b)
    cur, prev = _counts(db, month), _counts(db, previous_month(month))
    cur["flagged_open"] = _flagged_not_quarantined(cfg, db, month)
    d.metrics, d.previous = cur, prev

    # uptime from the heartbeat history
    canaries = db.query_one("SELECT COUNT(*) n FROM canaries WHERE active=1")["n"]
    for name, label in WATCHERS:
        u = uptime_between(db, name, _epoch(a), _epoch(b), now=now)
        d.uptime.append({"name": name, "label": label, "percent": u.percent, "text": u.text,
                         "outages": u.outages, "longest_min": round(u.longest_outage / 60),
                         "since": datetime.fromtimestamp(u.since, timezone.utc).isoformat(timespec="minutes")
                         if u.since else None,
                         "partial_window": bool(u.since and u.since > _epoch(a) + 60)})
    main = next((u for u in d.uptime if u["name"] == ("canary-watcher" if canaries else "file-watcher")), d.uptime[0])
    if main["percent"] is None:
        main = next((u for u in d.uptime if u["percent"] is not None), main)
    d.uptime_headline = (f"{main['text']} ({main['label'].lower()})" if main["percent"] is not None
                         else "no data: no watcher ran this month")
    d.ruleset = safe_text(_ruleset(cfg), 120)
    from sentinel.webmon import month_summary

    for w in month_summary(db, _epoch(a), min(_epoch(b), now)):
        d.websites.append({**w, "domain": safe_text(w["domain"], 120),
                           "email_verdict": safe_text(w["email_verdict"] or "", 300),
                           "headers_missing": [safe_text(h, 40) for h in w["headers_missing"]]})

    rows = db.query("SELECT original_path, sha256, score, quarantined_at, status FROM quarantine"
                    " WHERE quarantined_at>=? AND quarantined_at<? ORDER BY score DESC, id LIMIT ?", (a, b, LIST_MAX))
    d.quarantined = [[safe_text(r["original_path"]), safe_text(r["sha256"], 64), str(r["score"]),
                      safe_text(r["quarantined_at"][:16].replace("T", " ")), safe_text(r["status"], 20)] for r in rows]
    ev = db.query("SELECT occurred_at, event_type, path, process, username FROM canary_events"
                  " WHERE suppressed=0 AND occurred_at>=? AND occurred_at<? ORDER BY id LIMIT ?", (a, b, LIST_MAX))
    d.canary = [[safe_text(e["occurred_at"][:16].replace("T", " ")), safe_text(e["event_type"], 20),
                 safe_text(e["path"]), safe_text(e["process"] or "unknown", 60), safe_text(e["username"] or "unknown",
                                                                                         40)] for e in ev]

    labels = [("scans", "Scans run"), ("files", "Unique files checked"), ("quarantined", "Threats quarantined"),
              ("canary", "Canary (decoy file) events"), ("alerts", "Alerts raised"),
              ("alerts_sent", "Alert messages sent")]
    d.trend = [(lab, _fmt(cur[k]), _fmt(prev[k]), _change(cur[k], prev[k])) for k, lab in labels]

    # ---- findings -> status and actions (only from real data) ----
    p, act = d.problems, d.actions
    if cur["canary"]:
        p.append(f"{cur['canary']} decoy file event(s): something opened or changed a file nobody should touch.")
        procs = sorted({r[3] for r in d.canary})[:5]
        act.append("Find out who or what touched the decoy files (process: " + ", ".join(procs) + ") and check that "
                   "account and machine. Treat it as a possible intrusion until explained.")
    if cur["flagged_open"]:
        p.append(f"{cur['flagged_open']} high-risk file(s) were found but are not in quarantine.")
        act.append("Review the high-risk files on the dashboard (Scans page) and quarantine or allowlist each one.")
    if cur["runs_bad"]:
        p.append(f"{cur['runs_bad']} scheduled scan(s) failed or were missed.")
        act.append("Check the Schedules page: fix the failing target or make sure the scheduler service is running.")
    if not cur["scans"] and all(u["percent"] is None for u in d.uptime):
        p.append("Sentinel recorded no scans and no running watcher in this period: nothing was protecting "
                 "this machine that Sentinel can show.")
        act.append("Start the watchers as a service (sentinel service install) and add a scheduled scan.")
    elif not cur["scans"] and not d.partial:
        p.append("No scan ran this month.")
        act.append("Set up a scheduled scan: sentinel schedule add --name weekly --every 7d <folder>.")
    target = cfg.reports.uptime_target
    for u in d.uptime:
        if u["percent"] is not None and u["percent"] < target and (u["name"] != "canary-watcher" or canaries):
            p.append(f"{u['label']} was running {u['percent']:.1f}% of the time (target {target:g}%), "
                     f"{u['outages']} outage(s), longest about {u['longest_min']} min.")
            act.append(f"Make the {u['label'].lower()} start with the machine: sentinel service install"
                       + (" --scheduler" if u["name"] == "scheduler" else "") + ".")
    if canaries and d.uptime[0]["percent"] is None:
        p.append("Decoy files are deployed but the canary watcher never ran this month.")
        act.append("Start the canary watcher as a service: sentinel service install.")
    blocked = keystore.blocked_state(db)
    if blocked:
        p.append("Quarantine is blocked right now: the encryption key is not available.")
        act.append("Restore the quarantine key (see docs/SHIELD_OPERATIONS.md, 'Quarantine key').")
    if cur["alerts_failed"]:
        p.append(f"{cur['alerts_failed']} alert message(s) could not be delivered.")
        act.append("Run sentinel alerts test and check the email/SMS settings and credentials.")
    try:
        if watcher_health(cfg, db, now).down:
            act.append("The canary watcher is down right now: restart it (sentinel service status).")
        if scheduler_health(cfg, db, now).down:
            act.append("The scan scheduler is down right now: restart it (sentinel service status).")
    except Exception:  # noqa: BLE001
        swallowed("report health actions")
    for w in d.websites:
        if w["uptime"] is not None and w["uptime"] < cfg.reports.uptime_target:
            p.append(f"Website {w['domain']} was up {w['uptime']}% of the checks (target {cfg.reports.uptime_target:g}%).")
            act.append(f"Ask the host of {w['domain']} about the outages.")
        if w["cert_valid"] is False or (w["cert_days"] is not None and w["cert_days"] <= 14):
            p.append(f"Website {w['domain']}: the certificate is invalid or expires within 14 days.")
            act.append(f"Renew the certificate of {w['domain']} (or check that automatic renewal works).")
        if w["email_grade"] == "poor":
            p.append(f"Email for {w['domain']} is not protected against forgery (no SPF, no DMARC).")
        if w["email_grade"] in ("poor", "partial"):
            act.append(f"Ask your email provider to set up SPF, DKIM and an enforcing DMARC policy for {w['domain']}.")
        if w["https_redirect"] is False:
            act.append(f"Make http://{w['domain']}/ redirect to https:// (ask the web host).")
    # advice that is not a problem
    if cur["quarantined"]:
        act.append(f"Look over the {cur['quarantined']} quarantined file(s) on the Quarantine page. They are "
                   "encrypted and harmless where they are; restore one only if you are sure it is safe.")
    if not cur["alerts_sent"] and cur["alerts_dry_run"]:
        act.append("Alerts are in dry-run mode (written to a local file, not sent). Configure email or SMS "
                   "so you hear about problems as they happen.")
    if cur["alerts_suppressed"]:
        act.append(f"{cur['alerts_suppressed']} alert message(s) were held back by the hourly rate limit and went "
                   "to the daily digest. If that keeps happening, look at what is causing so many alerts.")

    d.status = NEEDS_ATTENTION if p else PROTECTED
    nothing = not (cur["quarantined"] or cur["canary"] or cur["flagged_open"])
    d.headline = "No threats detected" if nothing else (
        f"{cur['quarantined']} threat(s) quarantined" + (f", {cur['canary']} decoy event(s)" if cur["canary"] else ""))
    when = _month_name(month) + (" (so far)" if d.partial else "")
    parts = [f"In {when}, Gleyde Sentinel ran {_fmt(cur['scans'])} scan(s) covering {_fmt(cur['files'])} "
             "different file(s)."]
    if nothing:
        parts.append("It found no threats and no decoy file was touched.")
    else:
        if cur["quarantined"]:
            parts.append(f"It found and locked away {cur['quarantined']} harmful or suspicious file(s).")
        if cur["canary"]:
            parts.append(f"A decoy file was touched {cur['canary']} time(s), which needs looking into.")
        if cur["flagged_open"]:
            parts.append(f"{cur['flagged_open']} high-risk file(s) are still waiting for a decision.")
    parts.append(f"Watcher uptime: {d.uptime_headline}.")
    parts.append("Status: no issues found in what Sentinel checks; nothing needs your attention." if not p
                 else f"Status: needs attention ({len(p)} item(s) below).")
    d.summary = " ".join(parts)
    if not act:
        act.append("Nothing to do. Keep the machine on and Sentinel running.")
    from sentinel import fixlist, records

    d.fixes = [{k: safe_text(v, 400) if isinstance(v, str) else v for k, v in f.items()}
               for f in fixlist.as_dicts(fixlist.build(cfg, db, d, now))]
    d.records = [{k: safe_text(v, 200) for k, v in r.items()} for r in records.as_dicts(records.collect(cfg, db, month))]
    d.records_note = records.DISCLAIMER
    return d


# ---- sample data ------------------------------------------------------------------------------
def sample_data(cfg: Config, month: str, client: str | None = None) -> ReportData:
    """Made-up numbers for previews. Every page is watermarked SAMPLE DATA."""
    bounds(month)
    rnd = random.Random(month)  # nosec B311 - seeded RNG for sample report data
    d = ReportData(month, safe_text(client or "Example Dental Practice", 80), "example-host",
                   f"{bounds(month)[0][:10]} to {bounds(month)[1][:10]} (UTC)", sample=True,
                   brand=safe_text(cfg.reports.brand_name, 80), machines=["front-desk-pc", "office-mac"],
                   plan="Business")
    cur = {"scans": 62, "files": 6_140 + rnd.randint(0, 99), "file_checks": 184_220, "quarantined": 2, "canary": 0, "alerts": 4,
           "alerts_sent": 3, "alerts_dry_run": 0, "alerts_failed": 0, "alerts_suppressed": 0, "runs": 62,
           "runs_bad": 1, "flagged_open": 0}
    prev = dict(cur, scans=60, files=6_101, file_checks=179_004, quarantined=0, alerts=1, alerts_sent=1, runs_bad=0)
    d.metrics, d.previous = cur, prev
    d.trend = [(lab, _fmt(cur[k]), _fmt(prev[k]), _change(cur[k], prev[k])) for k, lab in
               [("scans", "Scans run"), ("files", "Unique files checked"), ("quarantined", "Threats quarantined"),
                ("canary", "Canary (decoy file) events"), ("alerts", "Alerts raised"),
                ("alerts_sent", "Alert messages sent")]]
    d.uptime = [{"name": n, "label": lab, "percent": pct, "text": f"{pct:.1f}%", "outages": o, "longest_min": m,
                 "since": None, "partial_window": False}
                for (n, lab), pct, o, m in zip(WATCHERS, (99.7, 99.9, 98.4), (1, 0, 2), (22, 0, 190))]
    d.uptime_headline = "99.7% (canary watcher)"
    d.ruleset = "2026.11.30 (1,412 community rules) + starter rules"
    d.websites = [{"domain": "example-dental.com", "checks": 2880, "uptime": 99.93, "avg_ms": 412, "cert_days": 61,
                   "cert_valid": True, "https_redirect": True, "headers_missing": ["Content-Security-Policy",
                                                                                  "Permissions-Policy"],
                   "email_grade": "partial", "email_verdict": "Partly protected: DMARC policy is 'none': forged "
                   "email is reported, not stopped."}]
    d.quarantined = [[r"C:\Users\reception\Downloads\invoice_2291.pdf.exe", "9f" * 32, "95", f"{month}-09 14:02",
                      "quarantined"],
                     ["/Users/office/Downloads/eicar_test.com", "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aab"
                      "f651fd0f", "100", f"{month}-21 09:47", "quarantined"]]
    d.problems = ["1 scheduled scan(s) failed or were missed."]
    d.actions = ["Check the Schedules page: fix the failing target or make sure the scheduler service is running.",
                 "Look over the 2 quarantined file(s) on the Quarantine page."]
    from sentinel import fixlist, records

    d.fixes = [fixlist.FixItem(2, "runs", "1 scheduled scan failed or was missed", "Scans that do not run cannot find "
                               "anything.", "Leave the computer on overnight, or ask your IT contact to move the "
                               "scan to office hours.", "Dashboard, Schedules page").as_dict(),
               fixlist.FixItem(3, "quarantine", "Look over 2 locked-away files", "They are encrypted and harmless "
                               "where they are.", "Nothing urgent.", "Dashboard, Quarantine page").as_dict(),
               fixlist.FixItem(3, "backups", "Check that your office files are backed up", "Sentinel cannot see "
                               "your backups.", "Ask your IT contact when your files were last backed up.").as_dict()]
    d.records = [records.Record("Access", "Dashboard sign-ins", "14 successful, 1 failed", "Audit log").as_dict(),
                 records.Record("Alerts", "Security alerts raised", "4 (0 critical)", "Alerts page").as_dict(),
                 records.Record("Backups", "Encrypted backups of Sentinel's own records", "4 made", "Audit log").as_dict(),
                 records.Record("Audit log", "Integrity check of the whole log", "intact (1,204 entries checked)",
                                "sentinel audit verify").as_dict()]
    d.records_note = records.DISCLAIMER
    d.status = NEEDS_ATTENTION
    d.headline = "2 threat(s) quarantined"
    d.summary = (f"SAMPLE DATA. In {_month_name(month)}, Gleyde Sentinel ran 62 scans and checked "
                 f"{_fmt(cur['files'])} different files. It found and locked away 2 harmful files. Watcher uptime: 99.7%. "
                 "Status: needs attention (1 item below).")
    return d


# ---- rendering --------------------------------------------------------------------------------
def _logo_data_uri(cfg: Config) -> tuple[str | None, str]:
    """(data URI or None, warning). Only PNG or JPEG files, checked by their first bytes."""
    path = cfg.reports.logo
    if not path:
        return None, ""
    p = Path(path).expanduser()
    try:
        if p.stat().st_size > LOGO_MAX:
            return None, f"logo over {LOGO_MAX // 1024} KB, not used"
        data = p.read_bytes()
    except OSError as exc:
        return None, f"logo not readable ({type(exc).__name__}), not used"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        mime = "image/png"
    elif data.startswith(b"\xff\xd8\xff"):
        mime = "image/jpeg"
    else:
        return None, "logo is not a PNG or JPEG, not used"
    return f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}", ""


def render_html(cfg: Config, data: ReportData) -> str:
    env = Environment(loader=FileSystemLoader(str(TEMPLATES)), autoescape=select_autoescape(["html"]))
    logo, warning = _logo_data_uri(cfg)
    return env.get_template("security_report.html").render(d=data, logo=logo, logo_warning=warning,
                                                           month_name=_month_name(data.month))


def data_only_fetcher() -> Any:
    """A WeasyPrint URL fetcher that loads inline data: URIs and refuses everything else
    (http, https, file, ftp...), so nothing in a report can make the renderer reach out."""
    try:
        from weasyprint.urls import URLFetcher  # WeasyPrint >= 66

        return URLFetcher(allowed_protocols={"data"}, allow_redirects=False, timeout=1)
    except ImportError:
        from weasyprint import default_url_fetcher  # older WeasyPrint

        def fetch(url: str, *args: Any, **kwargs: Any) -> Any:
            if not url.startswith("data:"):
                raise ValueError(f"external resources are not allowed in reports: {url[:40]}")
            return default_url_fetcher(url, *args, **kwargs)

        return fetch


ENV_PDF_ENGINE = "GLEYDE_PDF_ENGINE"  # auto (default) | weasyprint | reportlab


def pdf_engine() -> str:
    """WeasyPrint when it can load its system libraries (Pango), else ReportLab. On Windows,
    where Pango is almost never installed, ReportLab unless GLEYDE_PDF_ENGINE=weasyprint."""
    choice = os.environ.get(ENV_PDF_ENGINE, "auto").strip().lower()
    if choice == "reportlab" or (choice != "weasyprint" and os.name == "nt"):
        return "reportlab"
    try:
        import weasyprint  # noqa: F401

        return "weasyprint"
    except Exception:  # noqa: BLE001 - missing pango/cairo libraries raise OSError
        return "reportlab"


def render_pdf(cfg: Config, data: ReportData, html: str | None = None) -> bytes:
    html = html if html is not None else render_html(cfg, data)
    if pdf_engine() == "weasyprint":
        import logging

        try:
            from weasyprint import HTML

            logging.getLogger("weasyprint").setLevel(logging.ERROR)
            logging.getLogger("fontTools").setLevel(logging.ERROR)
            return HTML(string=html, url_fetcher=data_only_fetcher(), base_url=None).write_pdf()
        except Exception:  # noqa: BLE001 - a broken Pango/font setup must not cost the client their report  # nosec B110 - WeasyPrint failure falls back to ReportLab below
            pass
    return _reportlab_pdf(data)


def _reportlab_pdf(data: ReportData) -> bytes:
    """Fallback when WeasyPrint's system libraries are missing: same facts, plainer layout."""
    from sentinel.dashboard.reports import Report, Section
    from sentinel.dashboard.reports import render_pdf as rl

    rep = Report(("SAMPLE DATA: " if data.sample else "") + f"Monthly Security Report {data.month}",
                 f"{data.client}: {data.period}")
    rep.summary = [("Status", data.status), ("Headline", data.headline), ("Summary", data.summary),
                   ("Watcher uptime", data.uptime_headline), ("Ruleset", data.ruleset)]
    rep.sections = [
        Section("Compared with last month", ["Measure", "This month", "Last month", "Change"],
                [list(t) for t in data.trend]),
        Section("Watcher uptime", ["Component", "Uptime", "Outages"],
                [[u["label"], u["text"], u["outages"]] for u in data.uptime]),
        Section("Threats quarantined", ["Path", "SHA-256", "Score", "When", "Status"], data.quarantined,
                note="" if data.quarantined else "None."),
        Section("Decoy file events", ["When", "Event", "Decoy file", "Process", "User"], data.canary,
                note="" if data.canary else "None."),
        Section("Websites and email domains", ["Domain", "Uptime", "Avg response", "Certificate", "Missing headers",
                                                "Email protection"],
                [[w["domain"], "-" if w["uptime"] is None else f"{w['uptime']}%",
                  "-" if w["avg_ms"] is None else f"{w['avg_ms']} ms",
                  "-" if w["cert_days"] is None else ("invalid" if w["cert_valid"] is False
                                                      else f"{w['cert_days']} days left"),
                  ", ".join(w["headers_missing"]) or "none", w["email_verdict"] or "-"] for w in data.websites],
                note="" if data.websites else "No websites monitored."),
        Section("Here's what to fix", ["#", "When", "What", "Why", "What to do"],
                [[i + 1, f["label"], f["title"], f["why"], f["do"]] for i, f in enumerate(data.fixes)],
                note="" if data.fixes else "Nothing to fix this month."),
        Section("Supporting records", ["Area", "Record", "This month", "Where it is kept"],
                [[r["area"], r["record"], r["this_month"], r["where"]] for r in data.records],
                note=data.records_note),
        Section("Technical actions (for your IT contact)", ["#", "Action"],
                [[i + 1, x] for i, x in enumerate(data.actions)]),
    ]
    return rl(rep, watermark="SAMPLE DATA" if data.sample else "")


def output_name(month: str, client: str | None) -> str:
    return f"security-{month}" + (f"-{slug(client)}" if client else "")


def _write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as fh:
        fh.write(data)
    os.replace(tmp, path)


def generate(cfg: Config, db: Database, month: str, client: str | None = None, out_dir: Path | None = None,
             formats: tuple[str, ...] = ("pdf", "html"), sample: bool = False,
             now: float | None = None) -> tuple[ReportData, list[Path]]:
    if not MONTH_RE.match(month or ""):
        raise ReportError(f"month must be YYYY-MM, got {month!r}")
    data = sample_data(cfg, month, client) if sample else collect(cfg, db, month, client, now)
    cfg.ensure_dirs()
    out = Path(out_dir) if out_dir else cfg.reports_dir
    name = ("sample-" if sample else "") + output_name(month, client or cfg.client.name or None)
    html = render_html(cfg, data)
    paths = []
    for fmt in formats:
        if fmt not in ("html", "pdf"):
            raise ReportError(f"unknown format {fmt!r}: html or pdf")
        path = out / f"{name}.{fmt}"
        _write(path, html.encode("utf-8") if fmt == "html" else render_pdf(cfg, data, html))
        paths.append(path)
    return data, paths


def list_reports(cfg: Config) -> list[dict[str, Any]]:
    """Saved report files (client reports, technical audits, samples), newest first."""
    d = cfg.reports_dir
    if not d.is_dir():
        return []
    rows = []
    for p in d.iterdir():
        if p.is_file() and p.suffix in (".pdf", ".html") and re.match(r"^[a-z0-9-]+\.(pdf|html)$", p.name):
            st = p.stat()
            rows.append({"name": p.name, "bytes": st.st_size, "mtime": st.st_mtime,
                         "modified": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat(timespec="minutes"),
                         "kind": "sample" if p.name.startswith("sample-") else
                         "client report" if p.name.startswith("security-") else "technical audit"})
    rows.sort(key=lambda r: (-r["mtime"], r["name"]))
    return rows


# ---- schedule: generate on the 1st and email the PDF ------------------------------------------
SENT_KEY = "security_report_sent"
ATTEMPTS_MAX = 3
RETRY_SECONDS = 6 * 3600


def _had_data_before(db: Database, end_iso: str, end_epoch: float) -> bool:
    """Was Sentinel installed before this month ended? (Otherwise there is nothing to report.)"""
    q = db.query_one(
        "SELECT (SELECT COUNT(*) FROM scans WHERE started_at<?) + (SELECT COUNT(*) FROM canaries)"
        " + (SELECT COUNT(*) FROM uptime WHERE start_epoch<?) + (SELECT COUNT(*) FROM schedules) n",
        (end_iso, end_epoch))
    return bool(q["n"])


def recipients(cfg: Config) -> list[str]:
    return list(cfg.reports.email_to or cfg.client.email_to or cfg.alerts.email_to)


def schedule_state(cfg: Config, db: Database, now: float | None = None) -> dict[str, Any]:
    import json

    now = time.time() if now is None else now
    cur = month_of(now)
    y, m = (int(x) for x in cur.split("-"))
    nxt = f"{y + (m == 12)}-{1 if m == 12 else m + 1:02d}-01"
    last = json.loads(db.get_setting(SENT_KEY) or "{}")
    return {"enabled": cfg.reports.monthly, "email": cfg.reports.email_monthly, "recipients": recipients(cfg),
            "next_run": nxt, "next_month": previous_month(nxt[:7]), "last": last}


def maybe_monthly(cfg: Config, db: Database, now: float | None = None, transports: dict[str, Any] | None = None,
                  force: bool = False, month: str | None = None) -> dict[str, Any] | None:
    """Scheduler hook (every tick). Once a month: write last month's report and, if configured,
    email the PDF. A failed email is retried every 6 hours, 3 attempts at most, then an alert
    says so. Returns what it did, or None if there was nothing to do."""
    import json

    from sentinel.alerts.engine import AlertEngine, AlertInput
    from sentinel.alerts.transports import Attachment, Message

    if not cfg.reports.monthly and not force:
        return None
    now = time.time() if now is None else now
    month = month or previous_month(month_of(now))
    state = json.loads(db.get_setting(SENT_KEY) or "{}")
    if state.get("month") == month and not force:
        done = state.get("status") in ("sent", "dry-run", "queued", "written", "skipped")
        if done or state.get("attempts", 0) >= ATTEMPTS_MAX or now - state.get("epoch", 0) < RETRY_SECONDS:
            return None
    a, b = bounds(month)
    if not force and not _had_data_before(db, b, _epoch(b)):
        state = {"month": month, "status": "skipped", "at": utcnow(), "epoch": now,
                 "message": "Sentinel was not set up before this month ended"}
        db.set_setting(SENT_KEY, json.dumps(state))
        return state
    client = cfg.client.name or None
    data, paths = generate(cfg, db, month, client, now=now)
    pdf = next(p for p in paths if p.suffix == ".pdf")
    attempts = state.get("attempts", 0) + 1 if state.get("month") == month else 1
    state = {"month": month, "status": "written", "at": utcnow(), "epoch": now, "attempts": attempts,
             "files": [p.name for p in paths], "report_status": data.status}
    eng = AlertEngine(cfg, db, transports=transports)
    if cfg.reports.email_monthly:
        to = recipients(cfg)
        label = data.client
        body = (f"{data.brand}: monthly security report for {label}, {_month_name(month)}.\n\n"
                f"Status: {data.status}. {data.headline}.\n\n{data.summary}\n\n"
                "The full report is attached (PDF). It lists file paths and hashes only, never file contents.\n")
        msg = Message("email", f"[{label}] Monthly security report {month}: {data.status}"[:200], body,
                      attachments=[Attachment(pdf.name, "application/pdf", pdf.read_bytes())])
        status = eng._deliver("email", "report", msg, to=to) if to else "failed"
        state.update(status=status, recipients=len(to))
        if not to:
            state["message"] = "no recipients: set [reports] email_to, [client] email_to or [alerts] email_to"
        if status == "failed" and attempts >= ATTEMPTS_MAX:
            eng.raise_alert(AlertInput("report", f"email-{month}", f"Monthly report for {month} could not be emailed",
                                       [f"{attempts} attempts failed; the report is at {pdf}",
                                        "Check: sentinel alerts test"], severity="medium"))
    db.set_setting(SENT_KEY, json.dumps(state))
    eng.raise_alert(AlertInput("report", month, f"Monthly security report for {month} is ready ({data.status})",
                               [f"File: {p}" for p in paths]))
    return state
