"""`sentinel setup`: guided first run (Phase 3B item 1).

Asks, in plain English: client name, machine name, folders to protect, scan schedule,
dashboard password, quarantine key, alert channels (with a live test), where to put the
decoy files and who gets the monthly report. Then it writes the config, deploys the decoy
files, adds the scheduled scans, installs the services and ends with `sentinel doctor`.

`--non-interactive --answers FILE` does the same from a TOML file (a `[setup]` table) for
scripted installs. Secrets never go in that file or in the config: the dashboard password
comes from $GLEYDE_DASHBOARD_PASSWORD, mail/SMS credentials and the vault key from their
usual environment variables (or the OS keychain).
"""

from __future__ import annotations

import getpass
import json
import os
import re
import socket
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from sentinel.config import ENV_QUARANTINE_KEY, Config, load_config

ENV_DASHBOARD_PASSWORD = "GLEYDE_DASHBOARD_PASSWORD"  # nosec B105 - name of an environment variable, not a secret
ANSWER_KEYS = {"config_path", "data_dir", "client_name", "machine_name", "plan", "protect", "quick_daily",
               "full_weekly", "canary_dirs", "office_type", "response_level", "response_dry_run", "email_transport", "email_from", "email_to", "smtp_host", "smtp_port",
               "smtp_security", "sms_transport", "sms_from", "sms_to", "report_to", "email_monthly",
               "install_services", "file_watcher", "test_alerts", "key_store"}


class SetupError(Exception):
    pass


@dataclass
class Answers:
    config_path: str = "sentinel.toml"
    data_dir: str = ""  # empty: <config folder>/.sentinel
    client_name: str = ""
    machine_name: str = field(default_factory=socket.gethostname)
    plan: str = ""
    protect: list[str] = field(default_factory=list)
    quick_daily: str = "02:30"  # nightly quick scan, local time
    full_weekly: str = "sun@03:30"  # weekly full scan
    canary_dirs: list[str] = field(default_factory=list)  # empty: protected folders, Documents, shared drives
    office_type: str = "general"  # general | accounting | medical | dental | legal: picks the decoy names
    response_level: int = 0  # 0 = automatic response off; 1-4 = [response] level
    response_dry_run: bool = True  # log what it would do, do nothing
    email_transport: str = "dry-run"  # dry-run | smtp | sendgrid
    email_from: str = ""
    email_to: list[str] = field(default_factory=list)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_security: str = "starttls"
    sms_transport: str = "dry-run"  # dry-run | twilio
    sms_from: str = ""
    sms_to: list[str] = field(default_factory=list)
    report_to: list[str] = field(default_factory=list)  # monthly report recipients
    email_monthly: bool = True
    install_services: bool = True
    file_watcher: bool = False
    test_alerts: bool = True
    key_store: str = "auto"  # auto | keychain | env

    def validate(self) -> None:
        if not self.client_name.strip():
            raise SetupError("client name is required")
        for label, v in (("client name", self.client_name), ("machine name", self.machine_name),
                         ("plan", self.plan)):
            if len(v) > 80 or any(ch in v for ch in "\r\n\t\x00"):
                raise SetupError(f"{label}: one line of text, at most 80 characters")
        if not self.protect:
            raise SetupError("at least one folder to protect is required")
        for p in self.protect + self.canary_dirs:
            if not Path(p).expanduser().is_dir():
                raise SetupError(f"folder not found: {p}")
        if self.email_transport not in ("dry-run", "smtp", "sendgrid"):
            raise SetupError("email_transport: dry-run, smtp or sendgrid")
        if self.sms_transport not in ("dry-run", "twilio"):
            raise SetupError("sms_transport: dry-run or twilio")
        if self.email_transport == "smtp" and not self.smtp_host:
            raise SetupError("smtp_host is required for SMTP email")
        if self.email_transport != "dry-run" and "@" not in self.email_from:
            raise SetupError("email_from (the sender address) is required to send email")
        if self.sms_transport == "twilio" and not self.sms_from:
            raise SetupError("sms_from (the Twilio number) is required to send SMS")
        if any("@" not in x for x in self.email_to + self.report_to):
            raise SetupError("email recipients must be email addresses")
        if any(not re.fullmatch(r"\+?[0-9 ()-]{6,20}", x) for x in self.sms_to):
            raise SetupError("SMS recipients must be phone numbers, e.g. +15551230000")
        from sentinel.canary.profiles import OFFICE_TYPES

        if not isinstance(self.response_level, int) or not 0 <= self.response_level <= 4:
            raise SetupError("response_level: 0 (off) to 4")
        if self.office_type not in OFFICE_TYPES:
            raise SetupError(f"office_type: one of {', '.join(OFFICE_TYPES)}")
        if self.key_store not in ("auto", "keychain", "env"):
            raise SetupError("key_store: auto, keychain or env")
        from sentinel import schedule as S

        try:
            S.make_spec(daily=self.quick_daily)
            S.make_spec(weekly=self.full_weekly)
        except S.ScheduleError as exc:
            raise SetupError(f"schedule: {exc}") from None


def load_answers(path: str | Path) -> Answers:
    with open(path, "rb") as fh:
        raw = tomllib.load(fh)
    table = raw.get("setup", raw)
    unknown = set(table) - ANSWER_KEYS
    if unknown:
        raise SetupError(f"unknown setup keys: {', '.join(sorted(unknown))} (secrets never go in this file: "
                         f"use {ENV_DASHBOARD_PASSWORD}, {ENV_QUARANTINE_KEY} and the GLEYDE_SMTP_* variables)")
    a = Answers(**table)
    base = Path(path).resolve().parent
    a.config_path = str(_abs(a.config_path, base))
    a.protect = [str(_abs(p, base)) for p in a.protect]
    a.canary_dirs = [str(_abs(p, base)) for p in a.canary_dirs]
    if a.data_dir:
        a.data_dir = str(_abs(a.data_dir, base))
    return a


def _abs(p: str, base: Path) -> Path:
    q = Path(p).expanduser()
    return q if q.is_absolute() else (base / q).resolve()


# ---- config file -------------------------------------------------------------------------------
def _q(s: str) -> str:
    return json.dumps(str(s), ensure_ascii=False)  # a valid TOML basic string


def _list(xs: list[str]) -> str:
    return "[" + ", ".join(_q(x) for x in xs) + "]"


def render_config(a: Answers) -> str:
    data_dir = a.data_dir or str(Path(a.config_path).resolve().parent / ".sentinel")
    lines = [
        "# Written by `sentinel setup`. Secrets are NOT in this file: they come from environment",
        "# variables (GLEYDE_SMTP_USER/PASSWORD, GLEYDE_SENDGRID_API_KEY, GLEYDE_TWILIO_*,",
        "# GLEYDE_QUARANTINE_KEY) or the OS keychain. Check the install with: sentinel doctor",
        f"data_dir = {_q(Path(data_dir).as_posix())}",
        "",
        "[client]",
        f"name = {_q(a.client_name)}",
        f"machines = {_list([a.machine_name])}",
        f"plan = {_q(a.plan)}",
        "",
        "[alerts]",
        f"email_transport = {_q(a.email_transport)}",
        f"email_from = {_q(a.email_from)}",
        f"email_to = {_list(a.email_to)}",
        f"smtp_host = {_q(a.smtp_host)}",
        f"smtp_port = {int(a.smtp_port)}",
        f"smtp_security = {_q(a.smtp_security)}",
        f"sms_transport = {_q(a.sms_transport)}",
        f"sms_from = {_q(a.sms_from)}",
        f"sms_to = {_list(a.sms_to)}",
        "",
        "[canary]",
        f"office_type = {_q(a.office_type)}",
        "",
        "[response]",
        "# Automatic response when a decoy trips. 1 alert only, 2 +snapshot, 3 +stop the program, 4 +isolate.",
        f"enabled = {'true' if a.response_level else 'false'}",
        f"level = {max(1, int(a.response_level))}",
        f"dry_run = {'true' if a.response_dry_run else 'false'}",
        "",
        "[reports]",
        f"email_monthly = {'true' if a.email_monthly and (a.report_to or a.email_to) else 'false'}",
        f"email_to = {_list(a.report_to)}",
        "",
        "[realtime]",
        f"paths = {_list([Path(p).as_posix() for p in a.protect] if a.file_watcher else [])}",
        "",
    ]
    return "\n".join(lines)


# ---- the steps ---------------------------------------------------------------------------------
@dataclass
class Step:
    name: str
    ok: bool
    detail: str


def _slug(path: str) -> str:
    s = re.sub(r"[^A-Za-z0-9_.-]+", "-", Path(path).name or "root").strip("-") or "folder"
    return s[:40]


def apply(a: Answers, *, password: str | None, force: bool = False, runner: Callable[[list[str]], int] | None = None,
          out: Callable[[str], None] = print, test_alerts: bool | None = None,
          key_shown: Callable[[str], None] | None = None) -> tuple[Config, list[Step]]:
    """Do the setup. Returns the loaded config and what each step did."""
    from sentinel import schedule as S
    from sentinel.dashboard import auth
    from sentinel.db import Database

    a.validate()
    steps: list[Step] = []
    cfg_path = Path(a.config_path).expanduser().resolve()
    if cfg_path.exists() and not force:
        raise SetupError(f"{cfg_path} already exists; run with --force to replace it (a .bak copy is kept)")
    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    if cfg_path.exists():
        cfg_path.with_suffix(cfg_path.suffix + ".bak").write_bytes(cfg_path.read_bytes())
    cfg_path.write_text(render_config(a), encoding="utf-8")
    try:
        os.chmod(cfg_path, 0o644)
    except OSError:
        pass
    cfg = load_config(cfg_path)  # validates everything we wrote
    cfg.ensure_dirs()
    steps.append(Step("config", True, f"wrote {cfg_path}"))
    db = Database(cfg.db_path)
    try:
        os.chmod(cfg.db_path, 0o600)
    except OSError:
        pass
    from sentinel import config_integrity

    config_integrity.accept(cfg, db, actor="setup", reason="written by sentinel setup")

    # dashboard password
    if password:
        try:
            auth.set_password(db, password)
            steps.append(Step("dashboard password", True, "set (argon2 hash)"))
        except auth.PasswordPolicyError as exc:
            steps.append(Step("dashboard password", False, str(exc)))
    elif auth.has_password(db):
        steps.append(Step("dashboard password", True, "kept the existing password"))
    else:
        steps.append(Step("dashboard password", False, f"not set: run sentinel dashboard --set-password "
                          f"(or set {ENV_DASHBOARD_PASSWORD} for scripted installs)"))

    # quarantine key
    steps.append(_key_step(cfg, a.key_store, key_shown))

    # schedules
    sch = S.Scheduler(cfg, db)
    added = []
    for p in a.protect:
        for name, spec, prof in ((f"nightly-{_slug(p)}", S.make_spec(daily=a.quick_daily), "quick"),
                                 (f"weekly-{_slug(p)}", S.make_spec(weekly=a.full_weekly), "full")):
            if sch.get(name) is None:
                sch.add(name, p, spec, prof)
                added.append(name)
    steps.append(Step("schedules", True, (f"added {', '.join(added)}" if added else "already present")
                      + f" (quick scan daily at {a.quick_daily}, full scan weekly {a.full_weekly}, local time)"))

    # decoy files: several places (main folders, Documents, shared drives), a different mix in each
    from sentinel.canary import deploy_many, suggested_locations

    targets = a.canary_dirs or suggested_locations(a.protect)
    res = deploy_many(cfg, db, targets)
    for d, why in res.skipped.items():
        steps.append(Step("decoy files", True, f"{d}: skipped ({why})"))
    if res.placed:
        where = sorted({str(Path(c.path).parent) for c in res.placed})
        steps.append(Step("decoy files", True, f"{len(res.placed)} decoy file(s) in {len(where)} folder(s): "
                          + ", ".join(where)))
    elif not res.skipped:
        steps.append(Step("decoy files", False, "no folder to put decoy files in"))

    # alert test
    if test_alerts if test_alerts is not None else a.test_alerts:
        steps.append(_alert_test(cfg, db))

    # services
    if a.install_services:
        steps.extend(_install_services(cfg, a, runner))
    else:
        steps.append(Step("services", True, "skipped (--no-services); later: sentinel service install "
                          "&& sentinel service install --scheduler"))
    for s in steps:
        out(f"  {'ok  ' if s.ok else 'TODO'}  {s.name}: {s.detail}")
    return cfg, steps


def _key_step(cfg: Config, mode: str, key_shown: Callable[[str], None] | None) -> Step:
    from cryptography.fernet import Fernet

    from sentinel import keystore

    try:
        info = keystore.find_key(cfg)
    except keystore.KeyUnavailable as exc:
        return Step("quarantine key", False, str(exc))
    if info is not None:
        return Step("quarantine key", True, f"using the existing key from {info.source} "
                    f"(fingerprint {keystore.fingerprint(info.key)})")
    if mode in ("auto", "keychain") and keystore.keyring_available():
        info = keystore.get_key(cfg)
        return Step("quarantine key", True, f"created in the OS keychain (fingerprint "
                    f"{keystore.fingerprint(info.key)}). Keep a backup: without it, quarantined files "
                    "cannot be restored")
    if mode == "keychain":
        return Step("quarantine key", False, "no OS keychain is available on this machine; use key_store = \"env\"")
    if key_shown is None:  # scripted install: never print a secret into a log
        return Step("quarantine key", False, f"no OS keychain here and {ENV_QUARANTINE_KEY} is not set. Run "
                    f"sentinel key generate on this machine, put the key in {ENV_QUARANTINE_KEY} for the services, "
                    "and keep an offline copy")
    key = Fernet.generate_key().decode()
    key_shown(key)
    return Step("quarantine key", True, f"generated: store it in {ENV_QUARANTINE_KEY} (shown once above) and keep "
                "an offline copy; until then flagged files are not quarantined")


def env_instructions(key_var: str = ENV_QUARANTINE_KEY, platform: str | None = None) -> list[str]:
    plat = platform or ("windows" if os.name == "nt" else "macos" if sys.platform == "darwin" else "linux")
    # The services get the key from the service key file (root / SYSTEM and Administrators only). Never from a
    # machine-wide variable (setx /M, launchctl setenv) or a unit's Environment=: other local accounts can read
    # those (the registry's machine environment, `launchctl getenv`, `systemctl show`).
    if plat == "windows":
        return [f'$env:{key_var} = "<the key>"; sentinel key install-service; Remove-Item Env:{key_var}'
                "   (administrator PowerShell)",
                f"do not use setx /M {key_var}: a machine-wide variable is readable by every account on the PC"]
    return [f"sudo env {key_var}='<the key>' sentinel key install-service   "
            "(writes /etc/gleyde-sentinel/quarantine.key, root only)",
            "do not use launchctl setenv or a systemd Environment= line: other accounts can read those"]


def _alert_test(cfg: Config, db: Any) -> Step:
    from sentinel.alerts.engine import AlertEngine, AlertInput, CheckResult

    eng = AlertEngine(cfg, db)
    res = CheckResult()
    for ch in ("email", "sms"):
        if ch not in eng.transports:
            continue
        alert, _ = eng.raise_alert(AlertInput("test", f"setup:{ch}", "Test alert from setup",
                                              ["Sent by: sentinel setup", "No action needed."], "info"), CheckResult())
        eng._deliver(ch, "test", eng._message(ch, alert), alert_id=alert["id"], result=res)
    eng.flush()
    rows = [db.query_one("SELECT channel, status, error FROM alert_deliveries WHERE id=?", (d["id"],))
            for d in res.deliveries]
    parts = [f"{r['channel']} {r['status']}" + (f" ({r['error'][:120]})" if r["error"] else "") for r in rows if r]
    ok = all(r and r["status"] in ("sent", "dry-run") for r in rows)
    sent = any(r and r["status"] == "sent" for r in rows)
    note = "" if sent else " - nothing left this machine (dry-run); configure email/SMS credentials to send"
    from sentinel.alerts.redact import redact

    return Step("alert test", ok, redact(", ".join(parts) or "no channels") + note)


def _privileged() -> bool:
    from sentinel import keystore

    return keystore.is_privileged()


def _service_key_step(cfg: Config) -> Step:
    """Give the system services THE SAME key setup was given (they get no environment variables and,
    as root / SYSTEM, a different keychain). Phase 3D: without this, real Linux services had no key
    and real Windows / macOS services made a new one nobody had a copy of."""
    from sentinel import keystore

    try:
        info = keystore.find_key(cfg)
        if info is None:
            return Step("service key", False, "no quarantine key yet, so none for the services: set "
                        f"{ENV_QUARANTINE_KEY}, then run sentinel key install-service")
        path = keystore.write_service_key(info.key)
    except keystore.KeyUnavailable as exc:
        return Step("service key", False, str(exc))
    return Step("service key", True, f"the services use the same key (fingerprint {keystore.fingerprint(info.key)}),"
                f" stored for them in {path} (root / Administrators only)")


def _install_services(cfg: Config, a: Answers, runner: Callable[[list[str]], int] | None) -> list[Step]:
    from sentinel.service import ServiceError, build_plan, install

    out = [_service_key_step(cfg)] if _privileged() else []
    kinds = ["canary", "scheduler"] + (["files"] if a.file_watcher else [])
    for kind in kinds:
        try:
            plan = build_plan(str(cfg.source_path), cfg.data_dir.resolve(), kind=kind,
                              watch_paths=a.protect if kind == "files" else ())
            install(plan, runner=runner)
            out.append(Step(f"{kind} service", True, f"installed ({plan.platform}, {plan.scope})"))
        except (ServiceError, OSError) as exc:
            out.append(Step(f"{kind} service", False, f"not installed: {exc}. Retry: sentinel service install"
                            + {"scheduler": " --scheduler", "files": " --file-watcher"}.get(kind, "")))
    return out


# ---- interactive ------------------------------------------------------------------------------
class Prompter:
    def __init__(self, input_fn: Callable[[str], str] = input, secret_fn: Callable[[str], str] = getpass.getpass,
                 out: Callable[[str], None] = print) -> None:
        self.input, self.secret, self.out = input_fn, secret_fn, out

    def text(self, q: str, default: str = "", required: bool = False) -> str:
        while True:
            v = self.input(f"{q}" + (f" [{default}]" if default else "") + ": ").strip()
            v = v or default
            if v or not required:
                return v
            self.out("  (needed)")

    def yes(self, q: str, default: bool = True) -> bool:
        v = self.input(f"{q} [{'Y/n' if default else 'y/N'}]: ").strip().lower()
        return default if not v else v.startswith("y")

    def items(self, q: str, default: list[str] | None = None) -> list[str]:
        d = ", ".join(default or [])
        v = self.text(q + " (separate with commas)", d)
        return [x.strip() for x in v.split(",") if x.strip()]

    def choice(self, q: str, options: list[str], default: str) -> str:
        while True:
            v = self.text(f"{q} ({' / '.join(options)})", default).lower()
            if v in options:
                return v
            self.out(f"  choose one of: {', '.join(options)}")


def default_folders() -> list[str]:
    home = Path.home()
    return [str(home / n) for n in ("Documents", "Desktop") if (home / n).is_dir()] or [str(home)]


def interview(p: Prompter, config_path: str = "sentinel.toml") -> tuple[Answers, str | None]:
    """Ask the questions. Returns the answers and the dashboard password."""
    from sentinel.dashboard.auth import MIN_PASSWORD_LENGTH

    o = p.out
    a = Answers(config_path=config_path)
    o("Gleyde Sentinel setup. Press Enter to accept the suggestion in [brackets].\n")
    o("1. Who is this for?")
    a.client_name = p.text("   Client (business) name", required=True)
    a.machine_name = p.text("   Name for this computer", socket.gethostname())
    o("\n2. Which folders hold the files that matter (documents, shared folders)?")
    while True:
        a.protect = p.items("   Folders to protect", default_folders())
        missing = [x for x in a.protect if not Path(x).expanduser().is_dir()]
        if a.protect and not missing:
            a.protect = [str(Path(x).expanduser().resolve()) for x in a.protect]
            break
        o(f"   Not found: {', '.join(missing) or '(none given)'}")
    o("\n3. When should Sentinel scan? (local time; the computer should be on)")
    a.quick_daily = p.text("   Quick scan every night at", "02:30")
    a.full_weekly = p.text("   Full scan every week on (day@time)", "sun@03:30")
    a.file_watcher = p.yes("   Also scan new and changed files as they appear (real-time)?", False)
    o("\n4. Decoy files: harmless fake files with believable names. If anything changes them, you get an alert.")
    from sentinel.canary import suggested_locations
    from sentinel.canary.profiles import OFFICE_LABELS, OFFICE_TYPES, decoy_names

    for t in OFFICE_TYPES:
        o(f"     {t:<11} {OFFICE_LABELS[t]}")
    a.office_type = p.choice("   What kind of office is this?", list(OFFICE_TYPES), "general")
    o("   Decoys will be named like: " + ", ".join(f'"{n}"' for n in decoy_names(a.office_type)[:3]))
    o("   They hold invented records only (no real data). Tell staff not to open or move them.")
    a.canary_dirs = p.items("   Put decoy files in (main folders, Documents, shared drives)",
                            suggested_locations(a.protect))
    o("   Automatic response when decoys AND many other files change at once (possible ransomware):")
    o("     0 off (alerts only, recommended to start)   1 alert only, but record incidents")
    o("     2 + copy the changed files aside   3 + also stop the program   4 + also cut the computer off the network")
    a.response_level = int(p.choice("   Response level", ["0", "1", "2", "3", "4"], "0"))
    if a.response_level:
        a.response_dry_run = p.yes("   Start in dry-run mode (only log what it would do)? Recommended", True)
    o("\n5. Alerts")
    a.email_to = p.items("   Email alerts to (blank = none)", [])
    if a.email_to:
        a.email_transport = p.choice("   Send email through", ["smtp", "sendgrid"], "smtp")
        a.email_from = p.text("   Sender address (From)", required=True)
        if a.email_transport == "smtp":
            a.smtp_host = p.text("   SMTP server", required=True)
            a.smtp_port = int(p.text("   SMTP port", "587"))
            a.smtp_security = "ssl" if a.smtp_port == 465 else "starttls"
            o("   Put the login in the environment, not here: GLEYDE_SMTP_USER and GLEYDE_SMTP_PASSWORD")
        else:
            o("   Put the API key in the environment, not here: GLEYDE_SENDGRID_API_KEY")
    a.sms_to = p.items("   Text (SMS) alerts to (blank = none)", [])
    if a.sms_to:
        a.sms_transport = "twilio"
        a.sms_from = p.text("   Twilio sending number", required=True)
        o("   Put the Twilio login in the environment: GLEYDE_TWILIO_ACCOUNT_SID and GLEYDE_TWILIO_AUTH_TOKEN")
    a.test_alerts = p.yes("   Send a test alert at the end?", True)
    o("\n6. Monthly security report (PDF, on the 1st)")
    a.report_to = p.items("   Email it to", a.email_to)
    a.email_monthly = bool(a.report_to)
    o("\n7. Dashboard password (at least %d characters; the dashboard only opens on this computer)"
      % MIN_PASSWORD_LENGTH)
    password = None
    for _ in range(3):
        pw = p.secret("   Password: ")
        if len(pw) < MIN_PASSWORD_LENGTH:
            o(f"   Too short (minimum {MIN_PASSWORD_LENGTH}).")
            continue
        if p.secret("   Again: ") != pw:
            o("   They don't match.")
            continue
        password = pw
        break
    o("\n8. Quarantine key: encrypts quarantined files. Lose it and they cannot be restored.")
    a.key_store = "auto"
    a.install_services = p.yes("\n9. Install the background services now (recommended)?", True)
    return a, password
