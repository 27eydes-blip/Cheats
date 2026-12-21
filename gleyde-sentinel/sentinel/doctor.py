"""`sentinel doctor`: check an install end to end (Phase 3B item 1).

Every check returns PASS, WARN or FAIL with one line of evidence and, unless it passed,
the exact command or setting that fixes it. Read-only: the doctor never changes anything,
never creates a key, never sends an alert. No secret, file name or file content is printed
(paths of Sentinel's own config, vault and database only).
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import stat
import sys
import time
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from sentinel import __version__
from sentinel.alerts.redact import redact
from sentinel.config import ENV_QUARANTINE_KEY, Config
from sentinel.db import Database

PASS, WARN, FAIL = "PASS", "WARN", "FAIL"
RULES_MAX_AGE_DAYS = 45
DISK_WARN = 1024 ** 3  # 1 GiB
DISK_FAIL = 200 * 1024 ** 2
SCHEMA = 1


@dataclass
class Check:
    id: str
    name: str
    status: str
    detail: str
    fix: str = ""


def _iso_age(iso: str | None, now: float) -> float | None:
    if not iso:
        return None
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return now - dt.timestamp()


def _days(seconds: float) -> str:
    return f"{seconds / 86400:.0f} day(s)" if seconds >= 86400 else f"{seconds / 3600:.1f} hour(s)"


# ---- the checks ------------------------------------------------------------------------------
def check_config(cfg: Config, db: Database, now: float) -> list[Check]:
    if cfg.source_path is None:
        return [Check("config", "Config file", WARN, "running on built-in defaults (no sentinel.toml found)",
                      "run: sentinel setup   (or pass --config PATH / set GLEYDE_SENTINEL_CONFIG)")]
    return [Check("config", "Config file", PASS, f"loaded {cfg.source_path}")]


def config_unreadable(exc: BaseException) -> Check:
    """The config named by --config / $GLEYDE_SENTINEL_CONFIG is missing or cannot be parsed."""
    missing = isinstance(exc, FileNotFoundError)
    detail = redact(f"{'not found' if missing else 'cannot be read'}: {exc}")
    fix = ("run: sentinel setup   (it writes the config), or point --config / GLEYDE_SENTINEL_CONFIG at it"
           if missing else "fix the file (it must be valid TOML), or restore sentinel.toml.bak written by setup")
    return Check("config", "Config file", FAIL, detail, fix)


def check_key(cfg: Config, db: Database, now: float) -> list[Check]:
    from sentinel import keystore

    try:
        info = keystore.find_key(cfg)
    except keystore.KeyUnavailable as exc:
        return [Check("key", "Quarantine key", FAIL, redact(str(exc)),
                      f"set {ENV_QUARANTINE_KEY} to the vault's original key (sentinel key status shows the "
                      "expected fingerprint)")]
    blocker = keystore.quarantine_blocker(cfg, db)
    if blocker:
        return [Check("key", "Quarantine key", FAIL, redact(blocker),
                      f"store a key: sentinel key generate --store (OS keychain), or set {ENV_QUARANTINE_KEY} "
                      "in the service environment (sentinel key generate prints one)")]
    if info is None:
        return [Check("key", "Quarantine key", WARN, "no key yet; one is created in the OS keychain on the first "
                      "quarantine", "create it now so it can be backed up: sentinel key generate --store")]
    if info.source == "legacy-file":
        return [Check("key", "Quarantine key", WARN, "the key is stored next to the vault (Phase 1 file)",
                      "sentinel key migrate")]
    if keystore.blocked_state(db):
        return [Check("key", "Quarantine key", WARN, "a key is available now, but quarantine was refused earlier",
                      "run a scan to clear it: sentinel scan PATH")]
    return [Check("key", "Quarantine key", PASS, f"available from {info.source} (fingerprint "
                  f"{keystore.fingerprint(info.key)})")]


def _service_installed(cfg: Config, kind: str) -> tuple[bool | None, str]:
    """True/False if the service definition file is (not) where `service install` puts it;
    None if it cannot be told from here."""
    from sentinel.service import ServiceError, build_plan

    found: list[bool] = []
    paths: list[str] = []
    for system in (True, False):
        try:
            plan = build_plan(str(cfg.source_path) if cfg.source_path else None, cfg.data_dir.resolve(),
                              system=system, kind=kind)
        except ServiceError:
            return None, ""
        for p in plan.files:
            paths.append(str(p))
            found.append(Path(p).exists())
    return any(found), " or ".join(paths)


def check_services(cfg: Config, db: Database, now: float) -> list[Check]:
    from sentinel.canary.health import file_watcher_health, scheduler_health, watcher_health

    out = []
    wanted = [("canary", "Canary watcher", watcher_health(cfg, db, now),
               "sentinel service install"),
              ("scheduler", "Scheduler", scheduler_health(cfg, db, now), "sentinel service install --scheduler"),
              ("files", "Real-time file watcher", file_watcher_health(cfg, db, now),
               "sentinel service install --file-watcher")]
    for kind, label, h, cmd in wanted:
        needed = h.state != "not_deployed" or (kind == "files" and bool(cfg.realtime.paths))
        installed, where = _service_installed(cfg, kind)
        if h.state == "up":
            out.append(Check(f"service.{kind}", f"{label} service", PASS, f"running ({h.message})"))
        elif h.state == "down":
            fix = cmd if installed is False else "restart it: sentinel service install (re-installs and starts it); " \
                "check: sentinel service status"
            out.append(Check(f"service.{kind}", f"{label} service", FAIL, f"not running: {redact(h.message)}", fix))
        elif needed:
            out.append(Check(f"service.{kind}", f"{label} service", WARN, "configured but has never run", cmd))
        elif kind != "files":
            what = "no canaries deployed" if kind == "canary" else "no scheduled scans"
            fix = "sentinel canary deploy FOLDER" if kind == "canary" else "sentinel schedule add NAME FOLDER --daily 02:30"
            out.append(Check(f"service.{kind}", f"{label} service", WARN, what, fix))
        if installed is False and h.state in ("up", "down") and kind != "files":
            out.append(Check(f"service.{kind}.installed", f"{label} service definition", WARN,
                             f"not found at {where} (running by hand?)", f"{cmd}  (survives reboots)"))
    return out


def check_heartbeats(cfg: Config, db: Database, now: float) -> list[Check]:
    rows = db.query("SELECT name, updated_epoch, stopped_at FROM heartbeats ORDER BY name")
    if not rows:
        return [Check("heartbeats", "Heartbeats", WARN, "no Sentinel service has ever reported in",
                      "sentinel service install && sentinel service install --scheduler")]
    stale = []
    for r in rows:
        age = now - float(r["updated_epoch"] or 0)
        limit = cfg.schedule.heartbeat_stale_after if r["name"] == "scheduler" else cfg.canary.heartbeat_stale_after
        if r["stopped_at"]:
            stale.append(f"{r['name']} stopped cleanly")
        elif age > limit:
            stale.append(f"{r['name']} last beat {_days(age)} ago")
    if stale:
        return [Check("heartbeats", "Heartbeats", FAIL, "; ".join(stale),
                      "start the service(s): sentinel service status, then sentinel service install")]
    return [Check("heartbeats", "Heartbeats", PASS, f"{len(rows)} component(s) reported within their window")]


def check_scheduler_run(cfg: Config, db: Database, now: float) -> list[Check]:
    from sentinel import schedule as S

    if not db.query_one("SELECT 1 x FROM schedules WHERE enabled=1"):
        return [Check("scheduler.last_run", "Scheduled scans", WARN, "no scheduled scans",
                      "sentinel schedule add nightly FOLDER --daily 02:30")]
    late = S.overdue(cfg, db, now)
    last = db.query_one("SELECT name, status, started_at, message FROM schedule_runs ORDER BY id DESC LIMIT 1")
    if late:
        return [Check("scheduler.last_run", "Scheduled scans", FAIL,
                      f"{len(late)} schedule(s) overdue: " + ", ".join(o["name"] for o in late),
                      "make sure the scheduler service runs: sentinel service install --scheduler")]
    if last is None:
        return [Check("scheduler.last_run", "Scheduled scans", PASS, "scheduled, no run due yet")]
    age = _iso_age(last["started_at"], now)
    detail = f"last run {last['name']}: {last['status']}" + (f", {_days(age)} ago" if age is not None else "")
    if last["status"] in ("failed", "missed"):
        return [Check("scheduler.last_run", "Scheduled scans", FAIL, detail + f" ({redact(last['message'] or '')})",
                      "see: sentinel schedule runs; fix the target folder or permissions")]
    if last["status"] in ("partial", "skipped"):
        return [Check("scheduler.last_run", "Scheduled scans", WARN, detail,
                      "see: sentinel schedule runs (some files could not be read)")]
    return [Check("scheduler.last_run", "Scheduled scans", PASS, detail)]


def check_rules(cfg: Config, db: Database, now: float) -> list[Check]:
    try:
        from sentinel.ruleset.overview import overview

        act = overview(cfg)["active"]
    except Exception as exc:  # noqa: BLE001
        return [Check("rules", "Detection rules", WARN, f"could not read the ruleset ({type(exc).__name__})",
                      "sentinel rules sync && sentinel rules fpcheck && sentinel rules promote")]
    out = []
    raw = db.get_setting("ruleset_sync_status")
    sync = None
    try:
        sync = json.loads(raw) if raw else None
    except ValueError:
        pass
    if act is None:
        out.append(Check("rules.age", "Detection rules", WARN, "starter rules only (no community ruleset promoted)",
                         "sentinel rules sync && sentinel rules fpcheck && sentinel rules promote"))
    else:
        age = _iso_age(act.get("promoted_at") or act.get("built_at"), now)
        detail = f"ruleset {act['version']}, {act['rules']} rules" + (f", promoted {_days(age)} ago" if age else "")
        if age is not None and age > RULES_MAX_AGE_DAYS * 86400:
            out.append(Check("rules.age", "Detection rules", WARN, detail + f" (older than {RULES_MAX_AGE_DAYS} days)",
                             "sentinel rules sync && sentinel rules fpcheck && sentinel rules promote"))
        else:
            out.append(Check("rules.age", "Detection rules", PASS, detail))
    if sync and str(sync.get("status")) not in ("ok", "success", "promoted", "staged"):
        out.append(Check("rules.sync", "Ruleset sync", WARN, f"last sync: {redact(str(sync.get('status')))} "
                         f"{redact(str(sync.get('message', '')))[:200]}", "sentinel rules sync (see the error)"))
    elif sync:
        out.append(Check("rules.sync", "Ruleset sync", PASS, f"last sync: {sync.get('status')} at {sync.get('at')}"))
    return out


def check_alerts(cfg: Config, db: Database, now: float) -> list[Check]:
    from sentinel.alerts.transports import Misconfigured, build_transports, dry_run_forced

    out = []
    if not cfg.alerts.enabled:
        return [Check("alerts.channels", "Alert channels", WARN, "alerts are switched off ([alerts] enabled = false)",
                      "set [alerts] enabled = true")]
    tr = build_transports(cfg)
    for ch in ("email", "sms"):
        t = tr.get(ch)
        want = cfg.alerts.email_transport if ch == "email" else cfg.alerts.sms_transport
        if isinstance(t, Misconfigured):
            out.append(Check(f"alerts.{ch}", f"Alerts by {ch}", FAIL, redact(t.reason),
                             "set them in an administrator shell, then: sentinel alerts install-credentials "
                             "(docs/SHIELD_OPERATIONS.md, section 2)"))
        elif t is None or not getattr(t, "real", False):
            why = "GLEYDE_ALERTS_DRY_RUN is set" if dry_run_forced() and want != "dry-run" else \
                f"[alerts] {ch}_transport = \"{want}\""
            out.append(Check(f"alerts.{ch}", f"Alerts by {ch}", WARN, f"dry-run: nothing is sent ({why})",
                             f"configure {ch} in [alerts] (sentinel setup) and run: sentinel alerts test"))
        else:
            out.append(Check(f"alerts.{ch}", f"Alerts by {ch}", PASS, f"{t.name} configured"))
    out.extend(check_real_sends(cfg, db))
    from sentinel.alerts.health import delivery_problems

    probs = delivery_problems(cfg, db, now)
    for ch, f in probs["failing"].items():
        out.append(Check(f"alerts.failing.{ch}", f"Alerts getting through ({ch})", FAIL,
                         f"{f['count']} message(s) could not be delivered since {f['since']} and nothing has gone "
                         f"through on {ch} since: {f['last_error'] or 'unknown error'}",
                         "fix the cause (server, sender, credentials, recipients), then: sentinel alerts test-send"))
    retrying: dict[str, list[dict]] = {}
    for r in probs["retrying"]:
        retrying.setdefault(r["channel"], []).append(r)
    for ch, rs in retrying.items():
        out.append(Check(f"alerts.retrying.{ch}", f"Alerts being retried ({ch})", FAIL,
                         f"{len(rs)} message(s) failed {max(r['attempts'] for r in rs)} time(s) and are still being "
                         f"retried: {rs[-1]['error'] or 'unknown error'}",
                         "fix the cause, then: sentinel alerts test-send (the outbox keeps retrying meanwhile)"))
    last = db.query_one("SELECT channel, status, error, at FROM alert_deliveries WHERE status NOT IN"
                        " ('queued', 'sending', 'in_flight', 'rate_limited', 'unknown') ORDER BY id DESC LIMIT 1")
    pending = db.query_one("SELECT COUNT(*) n FROM alert_deliveries WHERE status IN ('queued', 'sending', 'in_flight')"
                           )["n"]
    if last is None:
        out.append(Check("alerts.last", "Last alert delivery", WARN, "nothing delivered yet",
                         "sentinel alerts test"))
    elif last["status"] == "failed":
        out.append(Check("alerts.last", "Last alert delivery", FAIL,
                         f"{last['channel']} failed at {last['at']}: {redact(last['error'] or '')[:200]}",
                         "sentinel alerts test, then check the server, sender address and credentials"))
    else:
        out.append(Check("alerts.last", "Last alert delivery", PASS,
                         f"{last['channel']} {last['status']} at {last['at']}"))
    if pending:
        old = db.query_one("SELECT MIN(epoch) e FROM alert_deliveries WHERE status IN ('queued', 'sending',"
                           " 'in_flight')")["e"]
        if old and now - old > 3600:
            out.append(Check("alerts.queue", "Alert queue", WARN, f"{pending} message(s) waiting for over an hour",
                             "make sure the scheduler service runs (it sends queued alerts)"))
    unknown = db.query("SELECT id, channel, at FROM alert_deliveries WHERE status='unknown' AND epoch > ?",
                       (now - 7 * 86400,))
    if unknown:
        out.append(Check("alerts.unknown", "Alert deliveries cut off", WARN,
                         f"{len(unknown)} message(s) were being sent when Sentinel stopped (last: {unknown[0]['channel']}"
                         f" at {unknown[0]['at']}); they may not have arrived and were not resent to avoid duplicates",
                         "check the recipients' inbox or phone; sentinel alerts list shows them as 'unknown'"))
    return out


def check_real_sends(cfg: Config, db: Database) -> list[Check]:
    """WARN until a real test message has been accepted by the provider AND a person confirmed it arrived."""
    from sentinel.alerts.health import test_send_status

    out = []
    for ch, st in test_send_status(cfg, db).items():
        name, cid = f"Real {ch} test", f"alerts.realsend.{ch}"
        state, good, last = st["state"], st["good"], st["last"]
        if state == "confirmed":
            out.append(Check(cid, name, PASS, f"{st['transport']} test sent {good['at']} and confirmed received "
                             f"{good['confirmed_at']}"))
        elif state == "accepted":
            out.append(Check(cid, name, WARN, f"{st['transport']} accepted the test sent {good['at']}, but nobody "
                             "has confirmed it arrived",
                             "check the inbox/phone (and spam), then: sentinel alerts confirm <code from the message>"))
        elif state == "stale":
            out.append(Check(cid, name, WARN, f"the {ch} settings changed since the last test ({last['at']})",
                             f"sentinel alerts test-send --channel {ch}, then confirm the code"))
        elif state == "failed":
            out.append(Check(cid, name, WARN, f"the last {ch} test ({last['at']}) failed: "
                             f"{redact(last['error'] or '')[:200]}",
                             f"fix it, then: sentinel alerts test-send --channel {ch}"))
        else:
            out.append(Check(cid, name, WARN, f"no real {ch} test message has ever been sent: real delivery is "
                             "unproven", f"sentinel alerts test-send --channel {ch}, then confirm the code"))
    return out


def check_disk(cfg: Config, db: Database, now: float) -> list[Check]:
    try:
        free = shutil.disk_usage(cfg.data_dir).free
    except OSError as exc:
        return [Check("disk", "Disk space", FAIL, f"cannot read: {exc}", "check the data_dir path")]
    gb = free / 1024 ** 3
    if free < DISK_FAIL:
        return [Check("disk", "Disk space", FAIL, f"{gb:.2f} GB free where the data lives",
                      "free space on that drive; scans, reports and quarantine need room")]
    if free < DISK_WARN:
        return [Check("disk", "Disk space", WARN, f"{gb:.2f} GB free", "free some space soon")]
    return [Check("disk", "Disk space", PASS, f"{gb:.1f} GB free")]


def check_database(cfg: Config, db: Database, now: float) -> list[Check]:
    try:
        rows = db.query("PRAGMA integrity_check")
    except Exception as exc:  # noqa: BLE001
        return [Check("database", "Database integrity", FAIL, f"{type(exc).__name__}: {exc}",
                      "stop the services, copy sentinel.db aside, and restore from a backup")]
    res = [str(next(iter(r.values()))) for r in rows]
    if res == ["ok"]:
        return [Check("database", "Database integrity", PASS, "PRAGMA integrity_check: ok")]
    return [Check("database", "Database integrity", FAIL, "; ".join(res)[:300],
                  "stop the services, copy sentinel.db aside, then: sqlite3 sentinel.db '.recover' > fixed.sql")]


def _mode_problem(path: Path, max_mode: int) -> str | None:
    try:
        m = stat.S_IMODE(path.stat().st_mode)
    except OSError:
        return None
    extra = m & ~max_mode
    return f"{path} is mode {m:o} (should be at most {max_mode:o})" if extra else None


def check_permissions(cfg: Config, db: Database, now: float) -> list[Check]:
    if os.name != "posix":
        return [Check("permissions", "File permissions", PASS,
                      "Windows: the data folder is under the installing user's profile or ProgramData; "
                      "POSIX modes are not checked here")]
    problems = []
    if cfg.source_path:
        p = Path(cfg.source_path)
        m = stat.S_IMODE(p.stat().st_mode) if p.exists() else 0
        if m & 0o002:
            problems.append((FAIL, f"{p} is writable by everyone: anyone could change what Sentinel does",
                             f"chmod 644 {p}"))
        elif m & 0o020:
            problems.append((WARN, f"{p} is writable by its group", f"chmod 644 {p}"))
    for path, mx in ((cfg.data_dir, 0o700), (cfg.quarantine_dir, 0o700), (cfg.db_path, 0o600)):
        why = _mode_problem(path, mx)
        if why:
            problems.append((WARN, why, f"chmod {mx:o} {path}"))
    if not problems:
        return [Check("permissions", "File permissions", PASS, "config, vault and database are private")]
    status = FAIL if any(s == FAIL for s, *_ in problems) else WARN
    return [Check("permissions", "File permissions", status, "; ".join(d for _, d, _ in problems),
                  " && ".join(f for *_, f in problems))]


def check_clock(cfg: Config, db: Database, now: float) -> list[Check]:
    if now < datetime(2024, 1, 1, tzinfo=timezone.utc).timestamp():
        return [Check("clock", "Clock", FAIL, f"system clock says {datetime.fromtimestamp(now, timezone.utc):%Y-%m-%d}",
                      "set the date and time (enable automatic time / NTP)")]
    newest = db.query_one("SELECT MAX(updated_epoch) e FROM heartbeats")["e"]
    newest_scan = db.query_one("SELECT MAX(started_at) s FROM scans")["s"]
    ahead = []
    if newest and newest - now > 300:
        ahead.append(f"a heartbeat is {_days(newest - now)} in the future")
    age = _iso_age(newest_scan, now)
    if age is not None and age < -300:
        ahead.append(f"a scan is {_days(-age)} in the future")
    if ahead:
        return [Check("clock", "Clock", WARN, "the clock went backwards: " + "; ".join(ahead),
                      "enable automatic time (NTP); schedules and uptime use the clock")]
    return [Check("clock", "Clock", PASS, f"{datetime.fromtimestamp(now, timezone.utc):%Y-%m-%d %H:%M} UTC")]


def check_dashboard(cfg: Config, db: Database, now: float) -> list[Check]:
    from sentinel.dashboard import auth

    out = []
    if cfg.dashboard.host != "127.0.0.1":
        out.append(Check("dashboard.bind", "Dashboard binding", FAIL, f"host = {cfg.dashboard.host}",
                         "set [dashboard] host = \"127.0.0.1\""))
    else:
        out.append(Check("dashboard.bind", "Dashboard binding", PASS,
                         f"127.0.0.1:{cfg.dashboard.port} only (not reachable from the network)"))
    if not auth.has_password(db):
        out.append(Check("dashboard.password", "Dashboard password", WARN, "not set",
                         "sentinel dashboard --set-password"))
    else:
        users = auth.list_users(db)
        admins = [u for u in users if u["role"] == "admin"]
        no2fa = [u["username"] for u in admins if not u["totp_enabled"]]
        out.append(Check("dashboard.password", "Dashboard accounts", PASS,
                         f"{len(users)} account(s), {len(admins)} admin (argon2 hashes); two-factor "
                         + (f"off for admin {', '.join(no2fa)}" if no2fa else "on for every admin"),
                         "sentinel users totp NAME" if no2fa else ""))
    return out


def check_fleet(cfg: Config, db: Database, now: float) -> list[Check]:
    from sentinel import fleet as F

    f = cfg.fleet
    if not f.enabled:
        return [Check("fleet", "Fleet check-in", PASS, "off (the default): nothing is sent anywhere")]
    problem = F.url_problem(f.url) or F.secret_problem(os.environ.get(F.ENV_SECRET))
    if problem:
        return [Check("fleet", "Fleet check-in", FAIL, problem,
                      f"set [fleet] url to the https:// check-in URL and {F.ENV_SECRET} for the scheduler service "
                      "(sentinel fleet new-secret)")]
    last = F.last_checkin(db)
    if last is None:
        return [Check("fleet", "Fleet check-in", WARN, "enabled, no check-in sent yet",
                      "make sure the scheduler service runs, or test now: sentinel fleet checkin")]
    age = now - float(last.get("epoch") or 0)
    if not last.get("ok"):
        return [Check("fleet", "Fleet check-in", WARN, redact(f"last check-in failed: {last.get('message')}"),
                      "check the URL, the secret on both sides and the clock; test: sentinel fleet checkin")]
    if age > 3 * f.interval_minutes * 60:
        return [Check("fleet", "Fleet check-in", WARN, f"last successful check-in {_days(age)} ago",
                      "the scheduler service sends check-ins: sentinel service install --system --scheduler")]
    return [Check("fleet", "Fleet check-in", PASS, f"last check-in OK, {_days(age)} ago")]


def check_audit(cfg: Config, db: Database, now: float) -> list[Check]:
    from sentinel import audit

    v = audit.verify(db)
    if not v.ok:
        return [Check("audit", "Audit log chain", FAIL, "; ".join(v.problems[:3]),
                      "someone or something changed Sentinel's records: keep a copy of sentinel.db, local.key and "
                      "audit.head, then investigate (sentinel audit verify --json)")]
    return [Check("audit", "Audit log chain", PASS,
                  f"{v.entries} entries, chain intact" if v.entries else "no entries yet")]


def check_config_integrity(cfg: Config, db: Database, now: float) -> list[Check]:
    from sentinel import config_integrity as CI

    st = CI.check(cfg, db)
    if st.status in (CI.OK, CI.NO_FILE):
        return [Check("config.integrity", "Config integrity", PASS, st.detail)]
    if st.status == CI.UNSET:
        return [Check("config.integrity", "Config integrity", PASS,
                      "not recorded yet: the scheduler records it on its next check (or: sentinel config accept)")]
    return [Check("config.integrity", "Config integrity", FAIL, st.detail,
                  "if you made this change: sentinel config accept; if not, compare with sentinel.toml.bak and "
                  "find out who changed it")]


CHECKS: list[Callable[[Config, Database, float], list[Check]]] = [
    check_config, check_key, check_services, check_heartbeats, check_scheduler_run, check_rules, check_alerts,
    check_disk, check_database, check_permissions, check_clock, check_dashboard, check_fleet, check_audit,
    check_config_integrity]


def check_response(cfg: Config, db: Database, now: float) -> list[Check]:
    """Automatic response: is it on, at what level, and is this computer cut off right now?"""
    from sentinel import keystore
    from sentinel.response.engine import LEVELS
    from sentinel.response.isolation import is_isolated

    out = []
    iso = is_isolated(cfg)
    if iso:
        out.append(Check("response.isolated", "Network isolation", FAIL,
                         f"Sentinel cut this computer off the network at {iso.get('at')}",
                         "once it is safe: sentinel response restore-network (as administrator)"))
    r = cfg.response
    if not r.enabled:
        out.append(Check("response", "Automatic response", PASS, "off (alerts only); see [response] to turn it on"))
        return out
    mode = "DRY RUN (logs what it would do)" if r.dry_run else "LIVE"
    status, fix = PASS, ""
    if r.level >= 3 and not r.dry_run and not keystore.is_privileged():
        status, fix = WARN, "run the canary watcher service as administrator/root, or lower [response] level"
    out.append(Check("response", "Automatic response", status,
                     f"level {r.level} ({LEVELS[r.level]}), {mode}"
                     + (": stopping programs and isolating need administrator rights" if fix else ""), fix))
    return out


CHECKS.append(check_response)


def check_proof(cfg: Config, db: Database, now: float) -> list[Check]:
    """The Proof Report's daily records: a key to sign them, and one written in the last day."""
    from sentinel.proof import keys as PK

    out = []
    try:
        k = PK.load()
        if k is not None:
            out.append(Check("proof.key", "Report-signing key", PASS, f"fingerprint {PK.fingerprint(k)}"))
        elif PK.key_path().exists():
            out.append(Check("proof.key", "Report-signing key", PASS, "present (readable by administrators only)"))
        else:
            out.append(Check("proof.key", "Report-signing key", WARN, "none: daily coverage records are not signed",
                             "sentinel proof key generate (as administrator), then back it up"))
    except PK.ProofKeyError as e:
        out.append(Check("proof.key", "Report-signing key", FAIL, str(e)[:300], "sentinel proof key rotate"))
    last = db.query_one("SELECT epoch, at FROM proof_chain WHERE kind='daily' ORDER BY seq DESC LIMIT 1")
    if last is None:
        out.append(Check("proof.daily", "Daily coverage record", WARN, "none written yet",
                         "the scheduler service writes one a day: sentinel service install --scheduler"))
    elif now - last["epoch"] > 26 * 3600:
        out.append(Check("proof.daily", "Daily coverage record", WARN, f"last one {_days(now - last['epoch'])} ago "
                         f"({last['at']}): this will show as a gap in the Proof Report",
                         "check the scheduler service (sentinel status)"))
    else:
        out.append(Check("proof.daily", "Daily coverage record", PASS, f"last written {last['at']}"))
    return out


CHECKS.append(check_proof)


def run(cfg: Config, db: Database | None = None, now: float | None = None) -> list[Check]:
    now = time.time() if now is None else now
    out: list[Check] = []
    if db is None:
        cfg.ensure_dirs()
        try:
            db = Database(cfg.db_path)
        except Exception as exc:  # noqa: BLE001 - a database that cannot even open is the finding
            return check_config(cfg, None, now) + check_disk(cfg, None, now) + [Check(  # type: ignore[arg-type]
                "database", "Database integrity", FAIL, redact(f"cannot open {cfg.db_path}: {exc}")[:300],
                "stop the services, copy sentinel.db aside, then: sqlite3 sentinel.db '.recover' > fixed.sql")]
    for fn in CHECKS:
        try:
            out.extend(fn(cfg, db, now))
        except Exception as exc:  # noqa: BLE001 - one broken check must not hide the others
            out.append(Check(fn.__name__.replace("check_", ""), fn.__name__.replace("check_", "").title(), FAIL,
                             redact(f"the check itself failed: {type(exc).__name__}: {exc}")[:300],
                             "report this; run with --json for details"))
    return out


def summary(checks: list[Check]) -> dict[str, Any]:
    counts = {s: sum(c.status == s for c in checks) for s in (PASS, WARN, FAIL)}
    return {"ok": counts[FAIL] == 0, "counts": counts,
            "status": FAIL if counts[FAIL] else WARN if counts[WARN] else PASS}


def as_json(checks: list[Check]) -> dict[str, Any]:
    return {"schema": SCHEMA, "version": __version__, "host": socket.gethostname(),
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "platform": sys.platform, **summary(checks), "checks": [asdict(c) for c in checks]}


def render(checks: list[Check], color: bool = False) -> str:
    paint = {PASS: "\033[32m", WARN: "\033[33m", FAIL: "\033[31m"} if color else {}
    reset = "\033[0m" if color else ""
    lines = []
    for c in checks:
        lines.append(f"{paint.get(c.status, '')}{c.status}{reset}  {c.name}: {c.detail}")
        if c.fix and c.status != PASS:
            lines.append(f"      fix: {c.fix}")
    s = summary(checks)
    lines.append("")
    lines.append(f"{s['counts'][PASS]} passed, {s['counts'][WARN]} warning(s), {s['counts'][FAIL]} failed")
    return "\n".join(lines)
