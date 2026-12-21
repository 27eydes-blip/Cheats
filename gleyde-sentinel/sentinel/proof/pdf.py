"""The Proof Report PDF: made only from the signed payload, so it can never say more than the JSON.

The full report hash is in the PDF's metadata (Subject: ``gleyde-proof:sha256:<hash>``) and in a QR code; a short
verification code is printed for a person to compare with the JSON or with the code emailed at anchoring time.
"""

from __future__ import annotations

from html import escape
from pathlib import Path
from typing import Any

from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from sentinel.proof import model as M

COUNT_LABELS = [("scans", "Scans run"), ("files_scanned", "Files scanned"), ("quarantines", "Files quarantined"),
                ("decoy_events", "Decoy-file events"), ("response_incidents", "Automatic-response incidents"),
                ("response_actions", "Automatic-response actions (taken or logged)"),
                ("alerts_critical", "Critical alerts"), ("alerts_high", "High alerts"),
                ("alerts_medium", "Medium alerts"), ("alerts_info", "Information notices")]


def _p(text: str, style: Any) -> Paragraph:
    return Paragraph(escape(str(text)), style)


def _event_line(e: dict[str, Any]) -> str:
    t = e.get("type")
    if t == "decoy":
        who = "program identified" if e.get("program_identified") else "program not identified"
        return f"{e['at']}: a decoy file was {e.get('what')} ({who})"
    if t == "response":
        acts = ", ".join(e.get("actions") or []) or "no action"
        mode = "dry run, nothing done" if e.get("dry_run") else "live"
        return f"{e['at']}: automatic response, level {e.get('level')} ({mode}): {e.get('status')}; {acts}"
    if t == "quarantine":
        return f"{e['at']}: a file was quarantined (risk score {e.get('score')})"
    if t == "alert":
        return f"{e['at']}: {e.get('severity')} alert from {e.get('source')}"
    return f"{e.get('at')}: {t}"


def _qr(data: str, size: float = 1.3 * inch) -> Drawing:
    w = QrCodeWidget(data)
    x0, y0, x1, y1 = w.getBounds()
    d = Drawing(size, size, transform=[size / (x1 - x0), 0, 0, size / (y1 - y0), 0, 0])
    d.add(w)
    return d


def _table(rows: list[list[Any]], widths: list[float]) -> Table:
    t = Table(rows, colWidths=widths, hAlign="LEFT")
    t.setStyle(TableStyle([("FONT", (0, 0), (-1, -1), "Helvetica", 9), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
                           ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eef1f5")),
                           ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 9)]))
    return t


def _machine_section(p: dict[str, Any], ss: Any, story: list[Any]) -> None:
    s = p["summary"]
    body, small = ss["BodyText"], ss["small"]
    month = p["period"]["month"] + (" (partial: month still in progress)" if p["period"]["partial"] else "")
    story.append(_p(f"{p['machine']['label']}: {month}", ss["Heading2"]))
    story.append(_p(f"Gleyde Sentinel recorded {s['days_monitored']} of {s['days_expected']} expected days as "
                    f"monitored ({s['coverage_pct']}%). Expected days: {s['monitored_days']} (UTC days).", body))
    if s["gaps"]:
        story.append(_p("Gaps", ss["Heading3"]))
        story.append(_table([["Date", "What the records show"]] + [[g["date"], _p(g["reason"], small)]
                                                                   for g in s["gaps"]], [1.1 * inch, 5.4 * inch]))
    story.append(_p("What was recorded", ss["Heading3"]))
    story.append(_table([["", "Count"]] + [[lab, str(s["counts"][k])] for k, lab in COUNT_LABELS],
                        [4.5 * inch, 1.0 * inch]))
    if s["events"]:
        story.append(_p("Events", ss["Heading3"]))
        for e in s["events"][:60]:
            story.append(_p("- " + _event_line(e), small))
        if len(s["events"]) > 60:
            story.append(_p(f"... and {len(s['events']) - 60} more (all are in the JSON file)", small))
    st = s.get("state_at_end") or {}
    if st:
        c = st.get("config") or {}
        r = c.get("response") or {}
        story.append(_p("Settings at the last daily check", ss["Heading3"]))
        rows = [["Setting", "Value"],
                ["Sentinel version / system", f"{st.get('version')} / {st.get('platform')}"],
                ["Services", ", ".join(f"{k.replace('_', ' ')}: {v}" for k, v in (st.get("services") or {}).items())
                 or "not recorded"],
                ["Health check (pass / warn / fail)", "/".join(str((st.get("doctor") or {}).get(x, "-"))
                                                              for x in ("pass", "warn", "fail"))],
                ["Real alert delivery", ", ".join(f"{k}: {v}" for k, v in (st.get("real_send") or {}).items())
                 or "no real channel set up"],
                ["Code-signed build / signed updates", f"{(st.get('signing') or {}).get('code_signed')} / "
                 f"{'yes' if (st.get('signing') or {}).get('update_key') else 'no'}"],
                ["Automatic response", "off" if not r.get("enabled") else
                 f"level {r.get('level')}, {'dry run' if r.get('dry_run') else 'live'}"],
                ["Auto-quarantine / watched folders / decoys", f"{'on' if c.get('auto_quarantine') else 'off'} / "
                 f"{c.get('realtime_folders')} / {c.get('decoys')}"]]
        story.append(_table([[a, _p(b, small) if isinstance(b, str) else b] for a, b in rows],
                            [2.6 * inch, 3.9 * inch]))
    a = s["audit"]
    story.append(_p("Audit log", ss["Heading3"]))
    def head(x: dict[str, Any] | None) -> str:
        if not x or not x.get("head_hash"):
            return "empty (no audit entries yet)"
        return f"entry {x.get('head_id')}, {x['head_hash'][:32]}..."

    story.append(_p(f"Audit-log head at the first record: {head(a['start'])}; at the last record: {head(a['end'])}. "
                    + ("Integrity check failed on: " + ", ".join(a["failed_days"]) + "." if a["failed_days"] else
                       "The daily integrity check passed every day it ran."), small))
    story.append(_p(f"Record chain: start {p['chain']['start_hash'][:16]}..., end {p['chain']['end_hash'][:16]}..., "
                    f"{s['records']} records.", small))


def render(doc: dict[str, Any], out: Path) -> Path:
    p, h = doc["payload"], doc["report_hash"]
    ss = getSampleStyleSheet()
    ss.add(ParagraphStyle("small", parent=ss["BodyText"], fontSize=8.5, leading=11))
    ss.add(ParagraphStyle("status", parent=ss["Heading2"], textColor=colors.HexColor(
        "#1d6b3a" if p["summary"]["status"] == "Monitored as expected" else "#9a3b00")))
    who = p["machine"]["label"] if p["kind"] == "machine" else f"{p['summary']['machines']} machines"
    story: list[Any] = [
        _p("Gleyde Sentinel Proof Report", ss["Title"]),
        _p(f"Supporting records for {p['period']['month']}: {who}" + (" (INTERNAL: contains names and paths, do not "
                                                                       "share)" if p["edition"] == "internal" else ""),
           ss["Heading3"]),
        _p(f"Status: {p['summary']['status']}", ss["status"]),
    ]
    reasons = p["summary"]["reasons"]
    story.append(_p("Why: " + ("; ".join(reasons) + "." if reasons else
                               "every expected day was monitored, every check passed, and alert delivery to a person "
                               "has been confirmed."), ss["BodyText"]))
    story.append(_p("In plain English: this report lists what Gleyde Sentinel recorded about how this computer was "
                    "watched during the month, including the days it was not. It is a record, not a guarantee and not "
                    "a compliance certificate. The 'Limits of this report' section says what it cannot show.",
                    ss["BodyText"]))
    story.append(_p(f"Verification code: {M.short_code(h)} (how to check it is on the last page).",
                    ss["BodyText"]))
    story.append(Spacer(1, 6))
    if p["kind"] == "bundle":
        s = p["summary"]
        story.append(_p(f"Across {s['machines']} machines: {s['days_monitored']} of {s['days_expected']} expected "
                        f"machine-days monitored ({s['coverage_pct']}%).", ss["BodyText"]))
        story.append(_table([["Machine", "Coverage", "Status"]] + [
            [m["payload"]["machine"]["label"], f"{m['payload']['summary']['coverage_pct']}%",
             m["payload"]["summary"]["status"]] for m in p["machines"]], [2.6 * inch, 1.2 * inch, 2.7 * inch]))
        for m in p["machines"]:
            _machine_section(m["payload"], ss, story)
    else:
        _machine_section(p, ss, story)
    story.append(_p("Limits of this report", ss["Heading2"]))
    for line in p["limits"]:
        story.append(_p("- " + line, ss["small"]))
    if p["edition"] == "internal":
        story.append(_p("Internal details", ss["Heading2"]))
        d = p.get("internal") or {}
        story.append(_p(f"Computer name: {d.get('hostname')}", ss["small"]))
        for e in (d.get("decoy_events") or [])[:100]:
            story.append(_p(f"- {e['occurred_at']} decoy {e['event_type']}: {e['path']} (program: "
                            f"{e.get('process') or 'unknown'})", ss["small"]))
        for q in (d.get("quarantines") or [])[:100]:
            story.append(_p(f"- {q['quarantined_at']} quarantined {q['original_path']} ({q['status']})", ss["small"]))
        for a in (d.get("alerts") or [])[:100]:
            story.append(_p(f"- {a['first_at']} [{a['severity']}] {a['title']}", ss["small"]))
    ver = _table([[_p(f"Verification code: {M.short_code(h)}", ss["Heading3"]), _qr(f"gleyde-proof:sha256:{h}")],
                  [_p(f"Full hash (SHA-256): {h}. Signed with Ed25519 key {doc['signature']['key_fp']}. "
                      "To check it on any computer, offline: sentinel proof verify <this report>.json "
                      "(add --trust <key> with the key fingerprint Gleyde gave you). The code must match the one "
                      "in the JSON file and in Gleyde's monthly email.", ss["small"]), ""]],
                 [4.9 * inch, 1.6 * inch])
    ver.setStyle(TableStyle([("SPAN", (1, 0), (1, 1)), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(KeepTogether([_p("Checking this report", ss["Heading2"]), ver]))
    SimpleDocTemplate(str(out), pagesize=letter, title=f"Gleyde Sentinel Proof Report {p['period']['month']}",
                      author="Gleyde Sentinel", subject=f"gleyde-proof:sha256:{h}",
                      leftMargin=0.8 * inch, rightMargin=0.8 * inch, topMargin=0.7 * inch,
                      bottomMargin=0.7 * inch).build(story)
    return out
