"""FastAPI dashboard, local only, behind a login. Read-only except for one action:
the rate-limited "Send test alert" button (POST /alerts/test).

Security layers, outermost first:
* bound to 127.0.0.1 only (enforced in config and the CLI)
* Host header must be 127.0.0.1 or localhost (blocks DNS rebinding)
* every page except /login needs a session (argon2-checked password, server-side
  session, HttpOnly + SameSite=Strict cookie)
* every state-changing request (POST/PUT/PATCH/DELETE, on any route) needs a CSRF
  token and, when the browser sends one, a same-origin Origin/Referer
* restrictive security headers (CSP, frame-ancestors none, no-store)
"""

from __future__ import annotations

import json
import re
import secrets
import threading
import time
from pathlib import Path
from typing import Any, Callable

from urllib.parse import quote

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.templating import Jinja2Templates

from sentinel import __version__, audit, keystore
from sentinel.alerts.health import delivery_problems, test_send_status
from sentinel.canary.health import file_watcher_health, scheduler_health, watcher_health
from sentinel.config import Config
from sentinel.dashboard import auth, reports
from sentinel.db import Database
from sentinel.logutil import swallowed

TEMPLATES = Path(__file__).parent / "templates"
PAGE_SIZE = 200  # rows per page on the scan history and quarantine pages
TEST_PER_HOUR = 5  # "Send test alert": at most this many per hour
TEST_MIN_GAP = 60  # ... and one every this many seconds
REPORT_FILE_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,120}\.(pdf|html)$")
# A saved report served from the dashboard: no script, no external loads, download only.
REPORT_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
PUBLIC_PATHS = {"/login"}
SECURITY_HEADERS = {
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                               "form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Cache-Control": "no-store",
}


def _secure(resp: Response) -> Response:
    for k, v in SECURITY_HEADERS.items():
        resp.headers.setdefault(k, v)
    return resp


def _slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "-", text).strip("-").lower() or "report"


def _isolated(cfg: Config) -> dict | None:
    from sentinel.response.isolation import is_isolated

    return is_isolated(cfg)


def create_app(cfg: Config, db: Database | None = None,
               test_transports: Callable[[], dict[str, Any]] | None = None) -> FastAPI:
    """``test_transports``: for tests, the transports the test-alert button uses."""
    db = db or Database(cfg.db_path)
    test_lock = threading.Lock()
    throttle = auth.LoginThrottle(db=db)
    session_ttl = cfg.dashboard.session_hours * 3600

    async def csrf_guard(request: Request) -> None:
        """Global dependency: applies to every route, present and future."""
        if request.method in SAFE_METHODS:
            return
        origin = request.headers.get("origin") or request.headers.get("referer")
        if not auth.origin_allowed(origin):
            raise HTTPException(403, "cross-origin request refused")
        sent = request.headers.get(auth.CSRF_HEADER)
        if sent is None and "form" in request.headers.get("content-type", ""):
            sent = (await request.form()).get(auth.CSRF_FIELD)
        if request.url.path == "/login":
            expected = request.cookies.get(auth.LOGIN_CSRF_COOKIE)
        else:
            sess = getattr(request.state, "session", None)
            expected = sess.csrf if sess else None
        if not auth.tokens_equal(sent if isinstance(sent, str) else None, expected):
            raise HTTPException(403, "missing or invalid CSRF token")
        refused = auth.require_admin(getattr(request.state, "session", None), request.url.path)
        if refused:
            raise HTTPException(403, refused)

    app = FastAPI(title="Gleyde Sentinel", version=__version__, docs_url=None, redoc_url=None,
                  openapi_url=None, dependencies=[Depends(csrf_guard)])
    templates = Jinja2Templates(directory=str(TEMPLATES))

    @app.middleware("http")
    async def guard(request: Request, call_next: Callable[[Request], Any]) -> Response:
        if not auth.host_allowed(request.headers.get("host")):
            return _secure(PlainTextResponse("invalid Host header", status_code=400))
        request.state.session = None
        if request.url.path not in PUBLIC_PATHS:
            sess = auth.get_session(db, request.cookies.get(auth.SESSION_COOKIE))
            if sess is None:
                if request.method in SAFE_METHODS:
                    target = request.url.path + (f"?{request.url.query}" if request.url.query else "")
                    return _secure(RedirectResponse(f"/login?next={quote(target, safe='')}", status_code=303))
                return _secure(PlainTextResponse("login required", status_code=401))
            request.state.session = sess
        return _secure(await call_next(request))

    def page(request: Request, name: str, **ctx: Any) -> HTMLResponse:
        health = watcher_health(cfg, db)
        sess = request.state.session
        return templates.TemplateResponse(request, name, {
            "version": __version__, "health": health, "files_health": file_watcher_health(cfg, db),
            "key_blocked": keystore.blocked_state(db), "sched_health": scheduler_health(cfg, db),
            "alert_problems": delivery_problems(cfg, db),
            "network_isolated": _isolated(cfg),
            "csrf": sess.csrf if sess else "", "client": cfg.client, **ctx})

    # ---- login ---------------------------------------------------------
    def login_page(request: Request, error: str = "", status: int = 200, next_url: str = "/") -> HTMLResponse:
        token = secrets.token_urlsafe(32)
        resp = templates.TemplateResponse(request, "login.html", {
            "version": __version__, "csrf": token, "error": error, "next": auth.safe_next(next_url),
            "has_password": auth.has_password(db)}, status_code=status)
        resp.set_cookie(auth.LOGIN_CSRF_COOKIE, token, httponly=True, samesite="strict", path="/login")
        return resp

    @app.get("/login", response_class=HTMLResponse)
    def login_form(request: Request, next: str = "/") -> HTMLResponse:
        return login_page(request, next_url=next)

    @app.post("/login")
    async def login_submit(request: Request) -> Response:
        form = await request.form()
        next_url = auth.safe_next(str(form.get("next") or "/"))
        user, status, error = auth.attempt_login(db, throttle, form, "dashboard")
        if user is None:
            return login_page(request, error, status, next_url)
        token, _ = auth.create_session(db, session_ttl, user)
        resp = RedirectResponse(next_url, status_code=303)
        resp.set_cookie(auth.SESSION_COOKIE, token, max_age=int(session_ttl), httponly=True,
                        samesite="strict", path="/")
        resp.delete_cookie(auth.LOGIN_CSRF_COOKIE, path="/login")
        return resp

    @app.post("/logout")
    def logout(request: Request) -> Response:
        sess = request.state.session
        auth.delete_session(db, request.cookies.get(auth.SESSION_COOKIE))
        if sess is not None:
            audit.record(db, "logout", sess.username or "?", app="dashboard")
        resp = RedirectResponse("/login", status_code=303)
        resp.delete_cookie(auth.SESSION_COOKIE, path="/")
        return resp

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
            "open_alerts": db.query_one("SELECT COUNT(*) n FROM alerts WHERE severity IN ('critical','high')"
                                        " AND first_epoch > strftime('%s','now') - 86400")["n"],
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

    def paged(table: str, before: int | None, extra: str = "") -> tuple[list[dict[str, Any]], dict[str, Any]]:
        """One page of a history table, newest first (keyset paging on id). Phase 3D: these pages rendered
        every row ever kept, so each request cost more as the vault filled; the soak showed it."""
        where, params = ("WHERE id < ?", (before,)) if before else ("", ())
        rows = db.query(f"SELECT * FROM {table} {where} ORDER BY id DESC LIMIT ?",  # nosec B608 - constant names
                        (*params, PAGE_SIZE + 1))
        more = len(rows) > PAGE_SIZE
        rows = rows[:PAGE_SIZE]
        total = db.query_one(f"SELECT COUNT(*) n FROM {table}")["n"]  # nosec B608 - constant table name
        return rows, {"total": total, "shown": len(rows), "older": rows[-1]["id"] if more and rows else None,
                      "newest": not before, "path": extra}

    @app.get("/scans", response_class=HTMLResponse)
    def scans(request: Request, before: int | None = None) -> HTMLResponse:
        rows, nav = paged("scans", before, "/scans")
        return page(request, "scans.html", scans=rows, nav=nav)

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
    def quarantine(request: Request, before: int | None = None) -> HTMLResponse:
        rows, nav = paged("quarantine", before, "/quarantine")
        for r in rows:
            r["reasons"] = json.loads(r["reasons"])
        return page(request, "quarantine.html", items=rows, nav=nav)

    @app.get("/canary", response_class=HTMLResponse)
    def canary(request: Request, suppressed: bool = False) -> HTMLResponse:
        where = "" if suppressed else "WHERE suppressed=0"
        return page(request, "canary.html", show_suppressed=suppressed,
                    events=db.query(f"SELECT * FROM canary_events {where} ORDER BY id DESC LIMIT 500"),  # nosec B608 - only constant SQL fragments or '?' placeholders are interpolated; values are bound parameters
                    suppressed_count=db.query_one(
                        "SELECT COUNT(*) n FROM canary_events WHERE suppressed=1")["n"],
                    canaries=db.query("SELECT * FROM canaries ORDER BY id"))

    @app.get("/rules", response_class=HTMLResponse)
    def rules(request: Request) -> HTMLResponse:
        from sentinel.ruleset.overview import overview

        return page(request, "rules.html", ov=overview(cfg))

    @app.get("/schedules", response_class=HTMLResponse)
    def schedules(request: Request) -> HTMLResponse:
        from sentinel import schedule as S

        from sentinel import security_report as R

        return page(request, "schedules.html", schedules=S.rows_for_display(db), report=R.schedule_state(cfg, db),
                    overdue={o["name"] for o in S.overdue(cfg, db)},
                    runs=db.query("SELECT * FROM schedule_runs ORDER BY id DESC LIMIT 100"))

    @app.get("/alerts", response_class=HTMLResponse)
    def alerts(request: Request, severity: str = "", test: str = "") -> HTMLResponse:
        from sentinel.alerts.engine import OPEN_SQL

        where, params = ("WHERE severity=?", (severity,)) if severity in ("critical", "high", "medium", "info") \
            else (f"WHERE {OPEN_SQL}", ()) if severity == "open" else ("", ())
        rows = db.query(f"SELECT * FROM alerts {where} ORDER BY id DESC LIMIT 300", params)  # nosec B608 - only constant SQL fragments or '?' placeholders are interpolated; values are bound parameters
        deliveries: dict[int, list[dict[str, Any]]] = {}
        if rows:
            ids = [r["id"] for r in rows]
            for d in db.query(f"SELECT * FROM alert_deliveries WHERE alert_id IN ({','.join('?' * len(ids))})", ids):  # nosec B608 - only constant SQL fragments or '?' placeholders are interpolated; values are bound parameters
                deliveries.setdefault(d["alert_id"], []).append(d)
        from sentinel.alerts.transports import build_transports

        tr = build_transports(cfg)
        from sentinel.config import alert_routes

        now = time.time()
        stats = {}
        for label, since in (("24h", now - 86400), ("7d", now - 7 * 86400), ("all", 0.0)):
            stats[label] = {r["status"]: r["n"] for r in db.query(
                "SELECT status, COUNT(*) n FROM alert_deliveries WHERE epoch>=? GROUP BY status", (since,))}
            stats[label]["alerts"] = db.query_one("SELECT COUNT(*) n FROM alerts WHERE first_epoch>=?", (since,))["n"]
        suppressed = db.query("SELECT channel, COUNT(*) n FROM alert_deliveries WHERE status='rate_limited'"
                              " AND epoch>=? GROUP BY channel ORDER BY channel", (now - 86400,))
        eng_limits = {ch: (cfg.alerts.rate_limit_per_hour.get(ch, "-"),
                           cfg.alerts.critical_rate_limit_per_hour.get(ch, "-")) for ch in ("email", "sms")}
        msg = {"sent": "Test alert sent.", "queued": "Test alert queued: its delivery shows in the table below "
               "within a few seconds (reload).", "limited": f"Test alert not sent: at most {TEST_PER_HOUR} per hour and one "
               f"every {TEST_MIN_GAP} seconds.", "failed": "Test alert could not be delivered: see the table below."
               }.get(test, "")
        n_open = db.query_one(f"SELECT COUNT(*) n FROM alerts WHERE {OPEN_SQL}")["n"]  # nosec B608 - OPEN_SQL is a module constant
        return page(request, "alerts.html", alerts=rows, deliveries=deliveries, severity=severity, n_open=n_open,
                    routes=alert_routes(cfg), enabled=cfg.alerts.enabled, stats=stats, suppressed=suppressed,
                    limits=eng_limits, test_msg=msg, test_ok=test in ("sent", "queued"),
                    summaries=db.query("SELECT * FROM alert_deliveries WHERE kind='summary' ORDER BY id DESC LIMIT 10"),
                    transports={k: (getattr(v, "name", "-"), getattr(v, "real", False)) for k, v in tr.items()},
                    real_tests=test_send_status(cfg, db),
                    digests=db.query("SELECT * FROM alert_deliveries WHERE kind='digest' ORDER BY id DESC LIMIT 10"))

    @app.post("/alerts/{alert_id}/ack")
    def alerts_ack(alert_id: int) -> Response:
        from sentinel.alerts.engine import ack_alerts

        if not db.query_one("SELECT id FROM alerts WHERE id=?", (alert_id,)):
            raise HTTPException(404, "no such alert")
        ack_alerts(db, [alert_id], "dashboard")
        return RedirectResponse(f"/alerts#a{alert_id}", status_code=303)

    @app.post("/alerts/test")
    def alerts_test(request: Request) -> Response:
        """Send one test alert to every configured channel. Rate-limited for everyone (CLI
        included): one every TEST_MIN_GAP seconds, TEST_PER_HOUR per hour."""
        from sentinel.alerts.engine import AlertEngine, AlertInput

        now = time.time()
        with test_lock:
            recent = db.query("SELECT DISTINCT alert_id, MAX(epoch) e FROM alert_deliveries WHERE kind='test'"
                              " AND epoch>=? GROUP BY alert_id", (now - 3600,))
            if len(recent) >= TEST_PER_HOUR or any(now - r["e"] < TEST_MIN_GAP for r in recent):
                return RedirectResponse("/alerts?test=limited", status_code=303)
            eng = AlertEngine(cfg, db, transports=test_transports() if test_transports else None)
            alert, _ = eng.raise_alert(AlertInput("test", f"dashboard:{int(now)}", "Test alert", [
                "Sent from the dashboard's Send test alert button.", "No action needed."], "info"))
            statuses = [eng._deliver(ch, "test", eng._message(ch, alert), alert_id=alert["id"])
                        for ch in sorted(eng.transports)]
        ok = all(st in ("sent", "dry-run", "queued") for st in statuses)
        word = "queued" if ok and "queued" in statuses else "sent" if ok else "failed"
        return RedirectResponse(f"/alerts?test={word}", status_code=303)

    # ---- websites (Phase 3A item 4) ------------------------------------------------------
    @app.get("/websites", response_class=HTMLResponse)
    def websites(request: Request, msg: str = "") -> HTMLResponse:
        from sentinel import webmon as W

        rows = W.sites(db)
        since = time.time() - 30 * 86400
        uptime = {}
        for r in rows:
            u = db.query_one("SELECT COUNT(*) n, SUM(up) u FROM web_checks WHERE website_id=? AND epoch>=?",
                             (r["id"], since))
            uptime[r["id"]] = round(100.0 * (u["u"] or 0) / u["n"], 2) if u["n"] else None
        text = {"added": "Domain added. The first check runs within a minute (or press Check now).",
                "checking": "Checking in the background: reload in a few seconds.",
                "removed": "Domain removed.", "invalid": "Not a valid public domain name.",
                "busy": "A check is already running."}.get(msg, "")
        return page(request, "websites.html", sites=rows, uptime=uptime, msg=text,
                    labels={k: v[0] for k, v in W.HEADERS.items()}, interval=f"{cfg.web.interval_minutes:g}",
                    deep=f"{cfg.web.deep_interval_hours:g}")

    @app.post("/websites/add")
    async def websites_add(request: Request) -> Response:
        from sentinel import webmon as W

        domain = (await request.form()).get("domain")
        try:
            W.add_site(db, str(domain or "")[:300])
        except W.WebError:
            return RedirectResponse("/websites?msg=invalid", status_code=303)
        return RedirectResponse("/websites?msg=added", status_code=303)

    @app.post("/websites/{site_id}/remove")
    def websites_remove(site_id: int) -> Response:
        if not db.execute("UPDATE websites SET active=0 WHERE id=? AND active=1", (site_id,)).rowcount:
            raise HTTPException(404, "no such website")
        return RedirectResponse("/websites?msg=removed", status_code=303)

    @app.post("/websites/{site_id}/check")
    def websites_check(site_id: int) -> Response:
        from sentinel import webmon as W

        site = next((s for s in W.sites(db) if s["id"] == site_id), None)
        if site is None:
            raise HTTPException(404, "no such website")
        if not W._run_lock.acquire(blocking=False):
            return RedirectResponse("/websites?msg=busy", status_code=303)

        def work() -> None:
            try:
                W.check_site(cfg, db, site, deep=True)
            except Exception:  # noqa: BLE001 - the page shows the last state either way
                swallowed("website check from the dashboard")
            finally:
                W._run_lock.release()

        threading.Thread(target=work, name="web-check-now", daemon=True).start()
        return RedirectResponse(f"/websites?msg=checking#w{site_id}", status_code=303)

    @app.get("/reports", response_class=HTMLResponse)
    def monthly_reports(request: Request) -> HTMLResponse:
        from sentinel import monthly as M

        from sentinel import security_report as R

        months = M.available_months(db)
        saved = {m: [f for f in ("html", "pdf") if M.report_path(cfg, m, f).is_file()] for m in months}
        return page(request, "reports.html", months=months, saved=saved, auto=cfg.reports.monthly,
                    reports_dir=str(cfg.reports_dir), files=R.list_reports(cfg), schedule=R.schedule_state(cfg, db))

    @app.get("/reports/file/{name}")
    def report_file(name: str) -> Response:
        """Download a saved report. Only plain names from the reports folder (no paths, no
        dots but the extension); always as an attachment, with a CSP that runs nothing."""
        if not REPORT_FILE_RE.match(name):
            raise HTTPException(404, "no such report")
        base = cfg.reports_dir.resolve()
        path = (base / name).resolve()
        if path.parent != base or not path.is_file() or path.is_symlink() or (base / name).is_symlink():
            raise HTTPException(404, "no such report")
        media = "application/pdf" if name.endswith(".pdf") else "text/html; charset=utf-8"
        return Response(path.read_bytes(), media_type=media, headers={
            "Content-Disposition": f'attachment; filename="{name}"', "Content-Security-Policy": REPORT_CSP})

    @app.get("/export/security/{month}.{fmt}")
    def export_security(month: str, fmt: str) -> Response:
        """The client report for a month, built now (not saved)."""
        from sentinel import monthly as M
        from sentinel import security_report as R

        if not M.MONTH_RE.match(month) or fmt not in ("pdf", "html"):
            raise HTTPException(404, "month must be YYYY-MM, format pdf or html")
        data = R.collect(cfg, db, month)
        html = R.render_html(cfg, data)
        name = R.output_name(month, cfg.client.name or None)
        if fmt == "html":
            return HTMLResponse(html, headers={"Content-Disposition": f'inline; filename="{name}.html"',
                                               "Content-Security-Policy": REPORT_CSP})
        return Response(R.render_pdf(cfg, data, html), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="{name}.pdf"'})

    @app.get("/intel", response_class=HTMLResponse)
    def intel(request: Request) -> HTMLResponse:
        return page(request, "intel.html", reports=db.query("SELECT * FROM intel_reports ORDER BY id DESC"))

    # ---- exports -------------------------------------------------------
    @app.get("/export/scan/{scan_id}.{fmt}")
    def export_scan(scan_id: int, fmt: str) -> Response:
        return export(lambda: reports.build_scan_report(db, scan_id), fmt, f"sentinel-scan-{scan_id}")

    @app.get("/export/monthly/{month}.{fmt}")
    def export_monthly(month: str, fmt: str) -> Response:
        from sentinel import monthly as M

        if not M.MONTH_RE.match(month):
            raise HTTPException(404, "month must be YYYY-MM")
        return export(lambda: M.build_monthly_report(cfg, db, month), fmt, f"sentinel-monthly-{month}")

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
