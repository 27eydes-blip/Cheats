"""`sentinel fleet-server`: receives signed check-ins and shows the Fleet page (Phase 3B item 4).

Security, outermost first:
* listens on 127.0.0.1 unless TLS is configured (config check); a reverse proxy's public name goes
  in [fleet_server] allowed_hosts. Every other Host header is refused (DNS rebinding).
* POST /api/checkin: no cookies, no session. Authenticated only by the HMAC over the raw body,
  with the client's secret from $GLEYDE_FLEET_SECRET_<CLIENT_ID>. Body size limited before it is
  read in full. The client id is checked BEFORE the body is parsed. The timestamp must be within
  max_skew_seconds and the nonce new (replay). The payload is rebuilt from a whitelist before it
  is stored.
* Everything else: the dashboard's login (argon2 password, server-side sessions, HttpOnly +
  SameSite=Strict cookie), CSRF token and same-origin check on every state-changing request,
  and the same security headers. Templates autoescape every value.

Machines that stop checking in turn red after stale_minutes, and a "fleet_stale" alert goes
through the normal alert engine (dedup, routing, rate limits, dry-run unless configured).
"""

from __future__ import annotations

import hmac
import json
import math
import os
import secrets
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Callable

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.templating import Jinja2Templates

from sentinel import __version__, audit
from sentinel import fleet as F
from sentinel.config import Config
from sentinel.dashboard import auth
from sentinel.dashboard.app import SAFE_METHODS, SECURITY_HEADERS, TEMPLATES
from sentinel.db import Database
from sentinel.logutil import swallowed

CHECKIN_PATH = "/api/checkin"
PUBLIC_PATHS = {"/login", CHECKIN_PATH}
STALE_SWEEP_SECONDS = 60

SCHEMA = """
CREATE TABLE IF NOT EXISTS fleet_machines (
    client_id TEXT NOT NULL,
    machine TEXT NOT NULL,
    last_seen_epoch REAL NOT NULL,
    sent_epoch REAL NOT NULL,
    payload TEXT NOT NULL,
    stale_alerted INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (client_id, machine)
);
CREATE TABLE IF NOT EXISTS fleet_audit_heads (
    client_id TEXT NOT NULL,
    machine TEXT NOT NULL,
    head_id INTEGER NOT NULL,
    head TEXT,
    entries INTEGER NOT NULL,
    epoch REAL NOT NULL,
    PRIMARY KEY (client_id, machine)
);
CREATE TABLE IF NOT EXISTS fleet_nonces (
    client_id TEXT NOT NULL,
    nonce TEXT NOT NULL,
    epoch REAL NOT NULL,
    PRIMARY KEY (client_id, nonce)
);
"""


class Refused(Exception):
    def __init__(self, status: int, reason: str) -> None:
        super().__init__(reason)
        self.status = status
        self.reason = reason


def fleet_db(cfg: Config) -> Database:
    cfg.ensure_dirs()
    db = Database(cfg.data_dir / "fleet.db")
    for stmt in SCHEMA.strip().split(";"):
        if stmt.strip():
            db.execute(stmt)
    return db


def env_secret(cid: str) -> str | None:
    s = os.environ.get(F.server_secret_env(cid))
    return s if s and len(s) >= F.MIN_SECRET_LEN else None


# ---- verification ----------------------------------------------------------------------------
def verify(db: Database, headers: dict[str, str], body: bytes, now: float, max_skew: int,
           secret_for: Callable[[str], str | None] = env_secret) -> tuple[str, str, float, dict[str, Any]]:
    """(client_id, machine, sent epoch, sanitised payload), or raise Refused. Order matters: nothing
    in the body is trusted, or even parsed, until the signature over the raw bytes checks out."""
    cid = headers.get(F.CLIENT_HEADER.lower(), "")
    if not F.CLIENT_ID_RE.fullmatch(cid):
        raise Refused(401, "bad or missing client id")
    secret = secret_for(cid)
    sent = headers.get(F.SIG_HEADER.lower(), "")
    # Unknown client and bad signature give the same answer: no client-id enumeration.
    if secret is None or not hmac.compare_digest(sent.encode(), F.signature(secret, body).encode()):
        raise Refused(401, "signature check failed")
    try:
        msg = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise Refused(400, "body is not JSON") from None
    if not isinstance(msg, dict) or msg.get("v") != F.PROTOCOL or msg.get("client_id") != cid:
        raise Refused(400, "wrong protocol version or client id")
    ts = msg.get("ts")
    if isinstance(ts, int) and not isinstance(ts, bool) and abs(ts) > 1e12:
        ts = None  # an int too large for a float would raise OverflowError below
    if (isinstance(ts, bool) or not isinstance(ts, (int, float)) or not math.isfinite(ts)
            or abs(now - ts) > max_skew):  # NaN would pass a plain abs() > comparison
        raise Refused(401, f"timestamp outside the {max_skew}s window (check the machine's clock)")
    nonce = msg.get("nonce")
    if not isinstance(nonce, str) or not F.NONCE_RE.fullmatch(nonce):
        raise Refused(400, "bad nonce")
    machine = F.safe_name(msg.get("machine"))
    if not machine:
        raise Refused(400, "missing machine name")
    db.execute("DELETE FROM fleet_nonces WHERE epoch < ?", (now - 2 * max_skew,))
    try:
        db.execute("INSERT INTO fleet_nonces(client_id, nonce, epoch) VALUES (?,?,?)", (cid, nonce, now))
    except sqlite3.IntegrityError:
        raise Refused(409, "replayed message (nonce already seen)") from None
    return cid, machine, float(ts), F.sanitize_payload(msg.get("payload"))


def store(db: Database, cid: str, machine: str, sent: float, payload: dict[str, Any], now: float) -> bool:
    """Save the latest check-in. Returns True when a machine that was reported stale is back."""
    row = db.query_one("SELECT stale_alerted FROM fleet_machines WHERE client_id=? AND machine=?", (cid, machine))
    db.execute("INSERT INTO fleet_machines(client_id, machine, last_seen_epoch, sent_epoch, payload, stale_alerted) "
               "VALUES (?,?,?,?,?,0) ON CONFLICT(client_id, machine) DO UPDATE SET last_seen_epoch=excluded."
               "last_seen_epoch, sent_epoch=excluded.sent_epoch, payload=excluded.payload, stale_alerted=0",
               (cid, machine, now, sent, json.dumps(payload, sort_keys=True)))
    return bool(row and row["stale_alerted"])


def check_audit_head(db: Database, cid: str, machine: str, audit: dict[str, Any],
                     now: float) -> list[tuple[str, str, list[str], str]]:
    """Compare the machine's audit chain head with the one stored at its last check-in (Phase 3D).
    Returns problems as (kind, title, detail, severity); stores the new head either way, so one rewrite
    raises one alert, not one per check-in. A head that went backwards, the same entry number with different
    content, or a newer head whose chain no longer contains the stored head: the local chain was rewritten,
    rolled back or replaced (the HMAC key on the machine lets an attacker with admin rights re-sign it; the
    copy held here, off the machine, is what they cannot rewrite)."""
    head_id, head = int(audit.get("head_id") or 0), audit.get("head")
    prev = db.query_one("SELECT head_id, head, entries FROM fleet_audit_heads WHERE client_id=? AND machine=?",
                        (cid, machine))
    out: list[tuple[str, str, list[str], str]] = []
    who = f"{cid} / {machine}"
    if not audit.get("ok") and head_id:
        out.append(("broken", f"{who}: its audit log does not verify on the machine",
                    ["The machine itself reports a broken audit chain (sentinel audit verify shows where)."], "high"))
    if prev is not None and prev["head_id"]:
        p_id, p_head = int(prev["head_id"]), prev["head"]
        if head_id < p_id:
            out.append(("backwards", f"{who}: audit log went BACKWARDS (#{p_id} -> #{head_id})",
                        [f"Last check-in: {p_id} entries, head {p_head}. Now: {head_id}, head {head}.",
                         "Entries were deleted or an older copy of the database was put back. "
                         "If the machine was reinstalled on purpose, acknowledge this alert."], "critical"))
        elif head_id == p_id and head != p_head:
            out.append(("rewritten", f"{who}: audit log REWRITTEN (entry #{head_id} changed)",
                        [f"Entry #{head_id} had head {p_head}; it now has {head}.",
                         "The same entry number with different content: the log was rewritten."], "critical"))
        elif head_id > p_id:
            mark = next((m for m in audit.get("marks") or [] if m.get("id") == p_id), None)
            if mark is None:
                out.append(("unreconciled", f"{who}: audit log cannot be reconciled with #{p_id}",
                            [f"The check-in does not carry the chain's hash at entry #{p_id} (stored here).",
                             "The log may have been replaced, or the machine's check-in record was reset."],
                            "critical"))
            elif mark.get("head") != p_head:
                out.append(("rewritten", f"{who}: audit log REWRITTEN before entry #{p_id}",
                            [f"Entry #{p_id} had head {p_head} at an earlier check-in; the machine's chain now "
                             f"has {mark.get('head')} there.", "History before that point was changed and "
                             "re-signed on the machine."], "critical"))
    db.execute("INSERT INTO fleet_audit_heads(client_id, machine, head_id, head, entries, epoch) VALUES "
               "(?,?,?,?,?,?) ON CONFLICT(client_id, machine) DO UPDATE SET head_id=excluded.head_id, "
               "head=excluded.head, entries=excluded.entries, epoch=excluded.epoch",
               (cid, machine, head_id, head, int(audit.get("entries") or 0), now))
    return out


def machines(db: Database, now: float, stale_minutes: float) -> list[dict[str, Any]]:
    out = []
    for r in db.query("SELECT * FROM fleet_machines ORDER BY client_id, machine"):
        p = json.loads(r["payload"])
        age = now - r["last_seen_epoch"]
        out.append({"client_id": r["client_id"], "machine": r["machine"], "last_seen_epoch": r["last_seen_epoch"],
                    "age_seconds": age, "stale": age > stale_minutes * 60, "payload": p})
    return out


def check_stale(cfg: Config, db: Database, engine: Any, now: float | None = None) -> list[str]:
    """Raise one alert per machine per silence (cleared by its next check-in). Returns who went stale."""
    from sentinel.alerts.engine import AlertInput

    now = time.time() if now is None else now
    window = cfg.fleet_server.stale_minutes * 60
    newly = []
    for r in db.query("SELECT client_id, machine, last_seen_epoch FROM fleet_machines "
                          "WHERE stale_alerted=0 AND last_seen_epoch < ?", (now - window,)):
        mins = int((now - r["last_seen_epoch"]) // 60)
        engine.raise_alert(AlertInput(
            source="fleet_stale", key=f"{r['client_id']}/{r['machine']}",
            title=f"{r['client_id']} / {r['machine']}: no check-in for {mins} minutes",
            detail=[f"Last check-in: {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime(r['last_seen_epoch']))}",
                    f"Machines turn red after {cfg.fleet_server.stale_minutes:g} minutes without a check-in.",
                    "The PC may be off, offline, or Sentinel's scheduler service may have stopped."]))
        db.execute("UPDATE fleet_machines SET stale_alerted=1 WHERE client_id=? AND machine=?",
                   (r["client_id"], r["machine"]))
        newly.append(f"{r['client_id']}/{r['machine']}")
    return newly


# ---- the app ---------------------------------------------------------------------------------
def _secure(resp: Response) -> Response:
    for k, v in SECURITY_HEADERS.items():
        resp.headers.setdefault(k, v)
    return resp


def host_allowed(cfg: Config, host_header: str | None) -> bool:
    if auth.host_allowed(host_header):
        return True
    if not host_header:
        return False
    name, _, port = host_header.strip().lower().partition(":")
    return (not port or port.isdigit()) and name in {h.lower() for h in cfg.fleet_server.allowed_hosts}


LOOPBACK_NAMES = {"127.0.0.1", "localhost", "::1", "[::1]"}


def _behind_tls(request: Request) -> bool:
    """HTTPS here, or reached by a non-loopback name: that is the TLS reverse proxy the docs require (uvicorn
    runs without proxy headers, so the scheme alone always says http there). Cookies are then Secure and HSTS
    is sent (security review, finding 10). Plain http stays usable on the machine itself only."""
    if request.url.scheme == "https":
        return True
    host = (request.headers.get("host") or "").strip().lower()
    name = host.split("]")[0] + "]" if host.startswith("[") else host.rsplit(":", 1)[0]
    return name not in LOOPBACK_NAMES


def create_fleet_app(cfg: Config, db: Database | None = None, engine: Any = None,
                     clock: Callable[[], float] = time.time,
                     secret_for: Callable[[str], str | None] = env_secret) -> FastAPI:
    db = db or fleet_db(cfg)
    fs = cfg.fleet_server
    throttle = auth.LoginThrottle(db=db)
    templates = Jinja2Templates(directory=str(TEMPLATES))
    templates.env.filters["ago"] = ago

    def origin_ok(origin: str | None) -> bool:
        if origin is None:
            return True
        for scheme in ("http://", "https://"):
            if origin.startswith(scheme):
                return host_allowed(cfg, origin[len(scheme):].split("/", 1)[0])
        return False

    async def csrf_guard(request: Request) -> None:
        if request.method in SAFE_METHODS or request.url.path == CHECKIN_PATH:
            return  # the check-in is authenticated by its HMAC, and carries no cookies
        if not origin_ok(request.headers.get("origin") or request.headers.get("referer")):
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

    app = FastAPI(title="Gleyde Sentinel fleet", version=__version__, docs_url=None, redoc_url=None,
                  openapi_url=None, dependencies=[Depends(csrf_guard)])

    @app.middleware("http")
    async def guard(request: Request, call_next: Callable[[Request], Any]) -> Response:
        if not host_allowed(cfg, request.headers.get("host")):
            return _secure(PlainTextResponse("invalid Host header", status_code=400))
        request.state.session = None
        if request.url.path not in PUBLIC_PATHS:
            sess = auth.get_session(db, request.cookies.get(auth.SESSION_COOKIE))
            if sess is None:
                if request.method in SAFE_METHODS:
                    return _secure(RedirectResponse("/login", status_code=303))
                return _secure(PlainTextResponse("login required", status_code=401))
            request.state.session = sess
        resp = _secure(await call_next(request))
        if _behind_tls(request):
            resp.headers["Strict-Transport-Security"] = "max-age=31536000"
        return resp

    @app.post(CHECKIN_PATH)
    async def checkin(request: Request) -> Response:
        declared = request.headers.get("content-length")
        if declared is not None and (not declared.isdigit() or int(declared) > fs.max_body_bytes):
            return JSONResponse({"error": "body too large"}, status_code=413)
        chunks, size = [], 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > fs.max_body_bytes:
                return JSONResponse({"error": "body too large"}, status_code=413)
            chunks.append(chunk)
        now = clock()
        try:
            cid, machine, sent, payload = verify(db, {k.lower(): v for k, v in request.headers.items()},
                                                 b"".join(chunks), now, fs.max_skew_seconds, secret_for)
        except Refused as exc:
            return JSONResponse({"error": exc.reason}, status_code=exc.status)
        back = store(db, cid, machine, sent, payload, now)
        problems = check_audit_head(db, cid, machine, payload.get("audit") or {}, now)
        if engine is not None:
            from sentinel.alerts.engine import AlertInput

            if back:
                engine.raise_alert(AlertInput(source="recovered", key=f"fleet:{cid}/{machine}",
                                              title=f"{cid} / {machine} is checking in again"))
            for kind, title, detail, severity in problems:
                head_id = (payload.get("audit") or {}).get("head_id")
                engine.raise_alert(AlertInput(source="fleet_audit", key=f"{cid}/{machine}/{kind}/{head_id}",
                                              title=title, detail=detail, severity=severity))
        return JSONResponse({"ok": True})

    def login_page(request: Request, error: str = "", status: int = 200) -> HTMLResponse:
        token = secrets.token_urlsafe(32)
        resp = templates.TemplateResponse(request, "login.html", {
            "version": __version__, "csrf": token, "error": error, "next": "/",
            "has_password": auth.has_password(db), "set_password_cmd": "sentinel fleet-server --set-password"},  # nosec B105 - help text naming a command, not a secret
            status_code=status)
        resp.set_cookie(auth.LOGIN_CSRF_COOKIE, token, httponly=True, samesite="strict", path="/login",
                        secure=_behind_tls(request))
        return resp

    @app.get("/login", response_class=HTMLResponse)
    def login_form(request: Request) -> HTMLResponse:
        return login_page(request)

    @app.post("/login")
    async def login_submit(request: Request) -> Response:
        form = await request.form()
        # The fleet server faces the network: one bucket per account AND client address, so nobody can
        # lock the real admin out from elsewhere by failing on purpose (security review, finding 4).
        client = request.client.host if request.client else ""
        user, status, error = auth.attempt_login(db, throttle, form, "fleet-server", client=client)
        if user is None:
            return login_page(request, error, status)
        token, _ = auth.create_session(db, fs.session_hours * 3600, user)
        resp = RedirectResponse("/", status_code=303)
        resp.set_cookie(auth.SESSION_COOKIE, token, max_age=int(fs.session_hours * 3600), httponly=True,
                        samesite="strict", path="/", secure=_behind_tls(request))
        resp.delete_cookie(auth.LOGIN_CSRF_COOKIE, path="/login")
        return resp

    @app.post("/logout")
    def logout(request: Request) -> Response:
        sess = request.state.session
        auth.delete_session(db, request.cookies.get(auth.SESSION_COOKIE))
        if sess is not None:
            audit.record(db, "logout", sess.username or "?", app="fleet-server")
        resp = RedirectResponse("/login", status_code=303)
        resp.delete_cookie(auth.SESSION_COOKIE, path="/")
        return resp

    @app.get("/", response_class=HTMLResponse)
    def fleet_page(request: Request) -> HTMLResponse:
        now = clock()
        rows = machines(db, now, fs.stale_minutes)
        return templates.TemplateResponse(request, "fleet.html", {
            "version": __version__, "csrf": request.state.session.csrf, "rows": rows,
            "stale_minutes": fs.stale_minutes, "now": now,
            "stale_count": sum(r["stale"] for r in rows)})

    return app


def sweep_forever(cfg: Config, db_path: Path, engine_factory: Callable[[Database], Any],
                  stop: threading.Event) -> None:
    db = Database(db_path)
    engine = engine_factory(db)
    while not stop.wait(STALE_SWEEP_SECONDS):
        try:
            check_stale(cfg, db, engine)
        except Exception:  # noqa: BLE001 - keep sweeping; the page still shows red rows
            swallowed("fleet stale sweep")


def ago(seconds: float) -> str:
    seconds = max(0, int(seconds))
    if seconds < 90:
        return f"{seconds}s ago"
    if seconds < 5400:
        return f"{seconds // 60} min ago"
    if seconds < 172800:
        return f"{seconds // 3600} h ago"
    return f"{seconds // 86400} days ago"
