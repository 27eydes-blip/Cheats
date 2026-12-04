"""Read-only FastAPI dashboard. Binds to localhost by default; no data leaves the machine."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Callable

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, Response
from fastapi.templating import Jinja2Templates

from sentinel import __version__
from sentinel.canary.health import watcher_health
from sentinel.config import Config
from sentinel.dashboard import reports
from sentinel.db import Database

TEMPLATES = Path(__file__).parent / "templates"


def _slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "-", text).strip("-").lower() or "report"


def create_app(cfg: Config, db: Database | None = None) -> FastAPI:
    db = db or Database(cfg.db_path)
    app = FastAPI(title="Gleyde Sentinel", version=__version__, docs_url=None, redoc_url=None,
                  openapi_url=None)
    templates = Jinja2Templates(directory=str(TEMPLATES))

    def page(request: Request, name: str, **ctx: Any) -> HTMLResponse:
        health = watcher_health(cfg, db)
        return templates.TemplateResponse(request, name, {"version": __version__, "health": health, **ctx})

    def export(builder: Callable[[], reports.Report], fmt: str, filename: str) -> Response:
        try:
            rep = builder()
        except reports.ReportNotFound as exc:
            raise HTTPException(404, str(exc)) from exc
        if fmt == "html":
            return HTMLResponse(reports.render_html(rep), headers={
                "Content-Disposition": f'inline; filename="{filename}.html"'})
        if fmt == "pdf":
            return Response(reports.render_pdf(rep), media_type="application/pdf", headers={
                "Content-Disposition": f'attachment; filename="{filename}.pdf"'})
        raise HTTPException(404, "format must be html or pdf")

    @app.get("/", response_class=HTMLResponse)
    def overview(request: Request) -> HTMLResponse:
        stats = {
            "scans": db.query_one("SELECT COUNT(*) n FROM scans")["n"],
            "files": db.query_one("SELECT COALESCE(SUM(files_scanned),0) n FROM scans")["n"],
            "quarantined": db.query_one("SELECT COUNT(*) n FROM quarantine WHERE status='quarantined'")["n"],
            "alerts": db.query_one("SELECT COUNT(*) n FROM canary_events WHERE suppressed=0")["n"],
            "canaries": db.query_one("SELECT COUNT(*) n FROM canaries WHERE active=1")["n"],
        }
        # Latest result per path, highest score first.
        top = db.query(
            "SELECT r.* FROM scan_results r JOIN (SELECT path, MAX(id) AS id FROM scan_results GROUP BY path)"
            " latest ON latest.id = r.id WHERE r.score > 0 ORDER BY r.score DESC, r.id DESC LIMIT 10")
        for r in top:
            r["reasons"] = json.loads(r["reasons"])
        return page(request, "index.html", stats=stats, top=top,
                    scans=db.query("SELECT * FROM scans ORDER BY id DESC LIMIT 5"),
                    alerts=db.query("SELECT * FROM canary_events WHERE suppressed=0 ORDER BY id DESC LIMIT 5"))

    @app.get("/scans", response_class=HTMLResponse)
    def scans(request: Request) -> HTMLResponse:
        return page(request, "scans.html", scans=db.query("SELECT * FROM scans ORDER BY id DESC"))

    @app.get("/scans/{scan_id}", response_class=HTMLResponse)
    def scan_detail(request: Request, scan_id: int, all: bool = False) -> HTMLResponse:
        scan = db.query_one("SELECT * FROM scans WHERE id=?", (scan_id,))
        if not scan:
            raise HTTPException(404, "scan not found")
        results = [r for r in db.iter_results(scan_id) if all or r["score"] > 0]
        quarantined = db.query("SELECT * FROM quarantine WHERE scan_id=?", (scan_id,))
        return page(request, "scan_detail.html", scan=scan, results=results, show_all=all,
                    quarantined={q["original_path"]: q for q in quarantined})

    @app.get("/quarantine", response_class=HTMLResponse)
    def quarantine(request: Request) -> HTMLResponse:
        rows = db.query("SELECT * FROM quarantine ORDER BY id DESC")
        for r in rows:
            r["reasons"] = json.loads(r["reasons"])
        return page(request, "quarantine.html", items=rows)

    @app.get("/canary", response_class=HTMLResponse)
    def canary(request: Request, suppressed: bool = False) -> HTMLResponse:
        where = "" if suppressed else "WHERE suppressed=0"
        return page(request, "canary.html", show_suppressed=suppressed,
                    events=db.query(f"SELECT * FROM canary_events {where} ORDER BY id DESC LIMIT 500"),
                    suppressed_count=db.query_one(
                        "SELECT COUNT(*) n FROM canary_events WHERE suppressed=1")["n"],
                    canaries=db.query("SELECT * FROM canaries ORDER BY id"))

    @app.get("/intel", response_class=HTMLResponse)
    def intel(request: Request) -> HTMLResponse:
        return page(request, "intel.html", reports=db.query("SELECT * FROM intel_reports ORDER BY id DESC"))

    # ---- exports -------------------------------------------------------
    @app.get("/export/scan/{scan_id}.{fmt}")
    def export_scan(scan_id: int, fmt: str) -> Response:
        return export(lambda: reports.build_scan_report(db, scan_id), fmt, f"sentinel-scan-{scan_id}")

    @app.get("/export/quarantine.{fmt}")
    def export_quarantine(fmt: str) -> Response:
        return export(lambda: reports.build_quarantine_report(db), fmt, "sentinel-quarantine")

    @app.get("/export/canary.{fmt}")
    def export_canary(fmt: str) -> Response:
        return export(lambda: reports.build_canary_report(db), fmt, "sentinel-canary-alerts")

    @app.get("/export/intel/{report_id}.{fmt}")
    def export_intel(report_id: int, fmt: str) -> Response:
        row = db.query_one("SELECT sha256 FROM intel_reports WHERE id=?", (report_id,))
        name = f"sentinel-intel-{_slug(row['sha256'][:16]) if row else report_id}"
        return export(lambda: reports.build_intel_report(db, report_id), fmt, name)

    return app
