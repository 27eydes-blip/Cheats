"""Audit reports: one data model, rendered as standalone HTML or PDF."""

from __future__ import annotations

import io
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape  # nosec B406 - escape() is used to escape output, nothing is parsed

from jinja2 import Environment, FileSystemLoader, select_autoescape

from sentinel import __version__
from sentinel.db import Database, utcnow

TEMPLATES = Path(__file__).parent / "templates"
GOLD = "#d4af37"


@dataclass
class Section:
    title: str
    columns: list[str]
    rows: list[list[Any]]
    note: str = ""


@dataclass
class Report:
    title: str
    subtitle: str
    summary: list[tuple[str, Any]] = field(default_factory=list)
    sections: list[Section] = field(default_factory=list)
    generated_at: str = field(default_factory=utcnow)
    version: str = __version__


class ReportNotFound(Exception):
    pass


def _reasons(raw: str | list[str]) -> str:
    items = json.loads(raw) if isinstance(raw, str) else raw
    return "; ".join(items) if items else "-"


# ---- builders ------------------------------------------------------------
def build_scan_report(db: Database, scan_id: int, include_clean: bool = False) -> Report:
    scan = db.query_one("SELECT * FROM scans WHERE id=?", (scan_id,))
    if not scan:
        raise ReportNotFound(f"scan {scan_id}")
    results = list(db.iter_results(scan_id))
    shown = results if include_clean else [r for r in results if r["score"] > 0]
    q = db.query("SELECT * FROM quarantine WHERE scan_id=? ORDER BY id", (scan_id,))
    rep = Report(
        f"Scan Report #{scan_id}", scan["target"],
        summary=[
            ("Started", scan["started_at"]), ("Finished", scan["finished_at"] or "-"),
            ("Files scanned", scan["files_scanned"]), ("Files flagged", scan["files_flagged"]),
            ("Files quarantined", scan["files_quarantined"]), ("Read errors", scan["errors"]),
        ],
    )
    rep.sections.append(Section(
        "Flagged files" if not include_clean else "All files",
        ["Score", "Path", "SHA-256", "Reasons"],
        [[r["score"], r["path"], r["sha256"], "; ".join(r["reasons"]) or "-"] for r in shown],
        note="" if shown else "No suspicious files found.",
    ))
    matches = [(r["path"], m) for r in results for m in r.get("matches") or []]
    rep.sections.append(Section(
        "YARA rule matches", ["Path", "Rule", "Tier", "Source", "Points", "Why"],
        [[p, m.get("rule"), (m.get("tier") or "-").upper(), m.get("source"), m.get("points"), m.get("reason")]
         for p, m in matches],
        note="" if matches else "No YARA rule matched.",
    ))
    rep.sections.append(Section(
        "Quarantine actions", ["ID", "Path", "Score", "Status", "When"],
        [[x["id"], x["original_path"], x["score"], x["status"], x["quarantined_at"]] for x in q],
        note="" if q else "No files were quarantined by this scan.",
    ))
    return rep


def build_quarantine_report(db: Database) -> Report:
    rows = db.query("SELECT * FROM quarantine ORDER BY id DESC")
    active = sum(1 for r in rows if r["status"] == "quarantined")
    return Report(
        "Quarantine Report", "Encrypted vault inventory",
        summary=[("Currently quarantined", active), ("Restored", len(rows) - active)],
        sections=[Section(
            "Items", ["ID", "Status", "Score", "Original path", "SHA-256", "Quarantined", "Restored", "Reasons"],
            [[r["id"], r["status"], r["score"], r["original_path"], r["sha256"], r["quarantined_at"],
              r["restored_at"] or "-", _reasons(r["reasons"])] for r in rows],
            note="" if rows else "The vault is empty.",
        )],
    )


def build_canary_report(db: Database) -> Report:
    canaries = db.query("SELECT * FROM canaries ORDER BY id")
    events = db.query("SELECT * FROM canary_events ORDER BY occurred_at DESC, id DESC")
    alerts = [e for e in events if not e["suppressed"]]
    ignored = [e for e in events if e["suppressed"]]
    cols = ["Time", "Event", "Path", "PID", "Process", "Executable", "User", "Attribution"]

    def row(e: dict[str, Any]) -> list[Any]:
        return [e["occurred_at"], e["event_type"], e["path"], e["pid"] or "?", e["process"] or "unknown",
                e["exe"] or "-", e["username"] or "unknown", e["attribution"] or "-"]

    return Report(
        "Canary Alert Report", "Bait file access log",
        summary=[("Active canaries", sum(c["active"] for c in canaries)), ("Alerts", len(alerts)),
                 ("Ignored (indexers/backups)", len(ignored))],
        sections=[
            Section("Alerts", cols, [row(e) for e in alerts],
                    note="" if alerts else "No canary has been touched."),
            Section("Ignored accesses (ignore list)", cols, [row(e) for e in ignored],
                    note="" if ignored else "None."),
            Section("Deployed canaries", ["ID", "Path", "Kind", "Deployed", "Token"],
                    [[c["id"], c["path"], c["kind"], c["created_at"], c["token"]] for c in canaries]),
        ],
    )


def build_intel_report(db: Database, report_id: int) -> Report:
    row = db.query_one("SELECT * FROM intel_reports WHERE id=?", (report_id,))
    if not row:
        raise ReportNotFound(f"intel report {report_id}")
    try:
        data = json.loads(Path(row["report_path"]).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    detections = "-" if row["malicious"] is None else f"{row['malicious']} / {row['total']}"
    summary: list[tuple[str, Any]] = [
        ("SHA-256", row["sha256"]), ("Provider", row["provider"]), ("Verdict", row["verdict"]),
        ("Detections", detections), ("File uploaded", "yes" if row["uploaded"] else "no (hash only)"),
        ("Looked up", row["created_at"]),
    ]
    if data.get("mock"):
        summary.append(("Note", "MOCK result: no API key configured"))
    if data.get("permalink"):
        summary.append(("Link", data["permalink"]))
    if data.get("message"):
        summary.append(("Message", data["message"]))
    return Report(f"Sample Intel Report #{report_id}", row["sha256"], summary=summary)


# ---- renderers -----------------------------------------------------------
_env = Environment(loader=FileSystemLoader(str(TEMPLATES)), autoescape=select_autoescape(["html"]))


def render_html(report: Report) -> str:
    return _env.get_template("report_export.html").render(report=report)


def render_pdf(report: Report, watermark: str = "") -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=12 * mm, rightMargin=12 * mm,
                            topMargin=12 * mm, bottomMargin=12 * mm, title=report.title,
                            author="Gleyde Sentinel")
    styles = getSampleStyleSheet()
    gold = colors.HexColor(GOLD)
    dark = colors.HexColor("#14171f")
    h1 = ParagraphStyle("h1", parent=styles["Title"], textColor=dark, alignment=0, fontSize=18)
    h2 = ParagraphStyle("h2", parent=styles["Heading2"], textColor=colors.HexColor("#8a6d12"))
    cell = ParagraphStyle("cell", parent=styles["BodyText"], fontSize=7, leading=8.5, wordWrap="CJK")
    head = ParagraphStyle("head", parent=cell, textColor=colors.white, fontName="Helvetica-Bold")
    small = ParagraphStyle("small", parent=styles["BodyText"], fontSize=8, textColor=colors.grey)

    def p(v: Any, style: ParagraphStyle = cell) -> Paragraph:
        return Paragraph(escape("" if v is None else str(v)), style)

    story: list[Any] = [
        Paragraph("GLEYDE TECHNOLOGIES &middot; SENTINEL", ParagraphStyle("brand", parent=small, textColor=gold)),
        Paragraph(escape(report.title), h1),
        p(report.subtitle, styles["BodyText"]),
        p(f"Generated {report.generated_at} by Gleyde Sentinel v{report.version}", small),
        Spacer(1, 6),
    ]
    width = doc.width
    if report.summary:
        t = Table([[p(k, head), p(v)] for k, v in report.summary], colWidths=[45 * mm, width - 45 * mm])
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (0, -1), dark), ("GRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ]))
        story += [t, Spacer(1, 8)]
    for sec in report.sections:
        story.append(Paragraph(escape(sec.title), h2))
        if sec.note:
            story.append(p(sec.note, small))
        if sec.rows:
            data = [[p(c, head) for c in sec.columns]] + [[p(v) for v in r] for r in sec.rows]
            t = Table(data, colWidths=[width / len(sec.columns)] * len(sec.columns), repeatRows=1)
            t.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), dark), ("LINEBELOW", (0, 0), (-1, 0), 1.2, gold),
                ("GRID", (0, 1), (-1, -1), 0.25, colors.lightgrey), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f6f3e8")]),
            ]))
            story.append(t)
        story.append(Spacer(1, 8))
    def stamp(canvas: Any, _doc: Any) -> None:  # e.g. SAMPLE DATA, on every page
        canvas.saveState()
        canvas.setFont("Helvetica-Bold", 72)
        canvas.setFillColor(colors.Color(0.83, 0.69, 0.22, alpha=0.18))
        w, h = landscape(A4)
        canvas.translate(w / 2, h / 2)
        canvas.rotate(30)
        canvas.drawCentredString(0, 0, watermark)
        canvas.restoreState()

    if watermark:
        doc.build(story, onFirstPage=stamp, onLaterPages=stamp)
    else:
        doc.build(story)
    return buf.getvalue()
