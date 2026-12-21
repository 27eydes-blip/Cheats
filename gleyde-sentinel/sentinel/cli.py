"""Command-line interface: ``sentinel scan|rules|quarantine|canary|service|key|intel|dashboard``."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tomllib
from collections.abc import Callable
from pathlib import Path

from sentinel import __version__
from sentinel.config import Config, load_config
from sentinel.db import Database

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_THREATS = 3  # scan found files at/above the quarantine threshold
EXIT_WATCHER_DOWN = 4  # `canary status` / `service status`: canaries deployed, watcher not running


def _red(text: str, stream=None) -> str:
    stream = stream or sys.stdout
    if stream.isatty() and not os.environ.get("NO_COLOR"):
        return f"\033[1;37;41m {text} \033[0m"
    return text


def _green(text: str, stream=None) -> str:
    stream = stream or sys.stdout
    if stream.isatty() and not os.environ.get("NO_COLOR"):
        return f"\033[1;32m{text}\033[0m"
    return text


def _print_health(cfg: Config, db: Database, only_if_down: bool = False, stream=None) -> bool:
    """Print the canary and file watcher states. Returns True if either is down."""
    stream = stream or sys.stdout
    from sentinel.canary.health import NOT_DEPLOYED, UP, file_watcher_health, watcher_health

    down = False
    h = watcher_health(cfg, db)
    if h.down:
        down = True
        print(f"{_red('WATCHER DOWN', stream)} {h.message}", file=stream)
        print("  start it: sentinel canary watch   or install the service: sentinel service install",
              file=stream)
    elif only_if_down:
        pass
    elif h.state == UP:
        print(f"{_green('WATCHER UP', stream)} {h.message}", file=stream)
    else:
        print(f"NO CANARIES: {h.message}", file=stream)
    f = file_watcher_health(cfg, db)
    if f.down:
        down = True
        print(f"{_red('FILE WATCHER DOWN', stream)} {f.message}", file=stream)
        print("  start it: sentinel watch-files   or: sentinel service install --file-watcher", file=stream)
    elif not only_if_down and f.state != NOT_DEPLOYED:
        print(f"{_green('FILE WATCHER UP', stream)} {f.message}", file=stream)
    down = _print_schedule_state(cfg, db, only_if_down, stream) or down
    _print_key_state(cfg, db, live=not only_if_down, stream=stream)
    return down


def _print_schedule_state(cfg: Config, db: Database, only_if_down: bool, stream) -> bool:
    from sentinel import schedule as S
    from sentinel.canary.health import NOT_DEPLOYED, scheduler_health

    h = scheduler_health(cfg, db)
    if h.down:
        print(f"{_red('SCHEDULER DOWN', stream)} {h.message}", file=stream)
        print("  start it: sentinel schedule daemon   or: sentinel service install --scheduler", file=stream)
        for o in S.overdue(cfg, db):
            print(f"  MISSED  {o['name']}: due {S._iso_local(o['next_due_epoch'])}, has not run", file=stream)
    elif not only_if_down and h.state != NOT_DEPLOYED:
        print(f"{_green('SCHEDULER UP', stream)} {h.message}", file=stream)
    for r in db.query("SELECT r.* FROM schedule_runs r JOIN (SELECT name, MAX(id) id FROM schedule_runs GROUP BY name)"
                      " l ON l.id = r.id WHERE r.status IN ('failed', 'partial', 'missed', 'skipped') ORDER BY r.name"):
        print(f"{_red('SCHEDULED SCAN ' + r['status'].upper(), stream)} {r['name']} ({r['started_at']}): "
              f"{r['message'] or '-'}", file=stream)
    return h.down


def _print_key_state(cfg: Config, db: Database, live: bool = True, stream=None) -> bool:
    """QUARANTINE BLOCKED: recorded by a scan or watcher (maybe another process with
    another environment), and, with ``live``, the check for this shell. True if blocked."""
    from sentinel import keystore

    stream = stream or sys.stdout
    state = keystore.blocked_state(db)
    if state:
        refused = f", {state['refused']} file(s) flagged but not quarantined" if state.get("refused") else ""
        print(f"{_red('QUARANTINE BLOCKED', stream)} {state['message']} (reported by {state['by']}, "
              f"last {state['last']}{refused})", file=stream)
        print(f"  fix: set {keystore.ENV_QUARANTINE_KEY} for the scanner/service (sentinel key generate), "
              "then restart the watcher", file=stream)
        return True
    if live and cfg.quarantine.auto_quarantine:
        why = keystore.quarantine_blocker(cfg, db)
        if why:
            print(f"{_red('QUARANTINE KEY MISSING', stream)} (in this shell) {why}", file=stream)
            return True
    return False


def _open(cfg: Config) -> Database:
    cfg.ensure_dirs()
    return Database(cfg.db_path)


def _short(path: str, width: int = 70) -> str:
    return path if len(path) <= width else "..." + path[-(width - 3):]


# ---- scan ----------------------------------------------------------------
def cmd_scan(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.core import run_scan

    db = _open(cfg)
    quarantine = False if args.no_quarantine else None
    summary = run_scan(cfg, db, args.path, quarantine=quarantine)
    threshold = cfg.quarantine.threshold
    flagged = sorted(summary.flagged, key=lambda r: (-r.score, r.path))
    q_ids = {r.path: qid for r, qid in summary.quarantined}

    if args.json:
        print(json.dumps({
            "scan_id": summary.scan_id, "target": summary.target, "files_scanned": len(summary.results),
            "flagged": [{"path": r.path, "sha256": r.sha256, "score": r.score, "reasons": r.reasons,
                         "quarantine_id": q_ids.get(r.path)} for r in flagged],
            "errors": [{"path": r.path, "error": r.error} for r in summary.errors],
            "quarantine_errors": [{"path": r.path, "error": e} for r, e in summary.quarantine_errors],
        }, indent=2))
    else:
        print(f"Scan #{summary.scan_id}: {summary.target}")
        print(f"  {len(summary.results)} files scanned, {len(flagged)} flagged, "
              f"{len(summary.quarantined)} quarantined, {len(summary.skipped)} skipped (threshold {threshold})")
        for notice in summary.notices:
            print(f"  {notice}")
        for r in flagged:
            tag = f"  [Q#{q_ids[r.path]}]" if r.path in q_ids else ""
            print(f"\n  {r.score:>3}  {_short(r.path)}{tag}")
            for reason in r.reasons:
                print(f"       {reason}")
        for r in summary.errors:
            print(f"\n  ERR  {_short(r.path)}: {r.error}")
        for r, err in summary.quarantine_errors:
            print(f"\n  quarantine failed: {_short(r.path)}: {err}")
        if args.no_quarantine and any(r.score >= threshold for r in flagged):
            print("\n  (dry run: nothing was quarantined)")
        _print_health(cfg, db, only_if_down=True)
    return EXIT_THREATS if any(r.score >= threshold for r in flagged) else EXIT_OK


# ---- rules ---------------------------------------------------------------
def cmd_rules_list(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.core import build_yara

    engine = build_yara(cfg)
    if engine is None:
        print("YARA is disabled in the config ([scanner] yara_enabled = false).")
        return EXIT_OK
    print(engine.status())
    for f in engine.loaded:
        print(f"  loaded   {f}")
    for f, err in engine.errors:
        print(f"  SKIPPED  {f}: {err}")
    print(f"Local rules folder: {cfg.rules_dir}")
    return EXIT_OK if engine.available else EXIT_ERROR


def cmd_rules_update(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.scanner.yara_rules import RulesError, update_rules

    cfg.ensure_dirs()
    try:
        installed, _ = update_rules(args.source, cfg.rules_dir)
    except RulesError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Installed {len(installed)} rule file(s) into {cfg.rules_dir} (previous set kept in"
          f" {cfg.rules_dir.name}.prev):")
    for f in installed:
        print(f"  {f.name}")
    return EXIT_OK


def cmd_rules_sync(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.ruleset.sync import SyncError, sync

    cfg.ensure_dirs()
    try:
        res = sync(cfg, only=args.source or None, update=args.update,
                   log=lambda m: print(m, file=sys.stderr) if args.verbose else None)
    except SyncError as exc:
        print(f"error: {exc}", file=sys.stderr)
        _record_sync(cfg, "failed", str(exc))
        return EXIT_ERROR
    bad = [r for r in res.reports if r.status == "failed"]
    _record_sync(cfg, "failed" if bad else "ok",
                 "; ".join(f"{r.name}: {r.message or r.status}" for r in bad) or f"staged {res.version}")
    print(f"Staged ruleset {res.version} in {res.staging} (NOT active: run 'sentinel rules fpcheck', "
          f"then 'sentinel rules promote').")
    print(f"{'source':16} {'licence':12} {'files':>7} {'compiled':>9} {'broken':>7} {'lic-excl':>9} {'rules':>7}  status")
    for r in res.reports:
        print(f"{r.name:16} {r.license:12} {r.files_total:7} {r.files_compiled:9} {r.files_broken:7} "
              f"{r.files_license_excluded:9} {r.rules:7}  {r.status}{(': ' + r.message) if r.message else ''}")
    tot = [sum(getattr(r, k) for r in res.reports) for k in ("files_total", "files_compiled", "files_broken",
                                                              "files_license_excluded", "rules")]
    print(f"{'TOTAL':16} {'':12} {tot[0]:7} {tot[1]:9} {tot[2]:7} {tot[3]:9} {tot[4]:7}")
    print(f"Broken files and their compiler errors: {cfg.rulesets_dir / 'broken'}")
    for w in res.warnings:
        print(f"WARNING: {w}", file=sys.stderr)
    failed = [r for r in res.reports if r.status == "failed"]
    return EXIT_ERROR if failed else EXIT_OK


def _record_sync(cfg: Config, status: str, message: str) -> None:
    """For the alert engine (ruleset sync failed). Redacted: git errors can echo URLs."""
    from sentinel.ruleset.auto import record_status

    record_status(_open(cfg), status, message)


def cmd_rules_fpcheck(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.ruleset import corpus
    from sentinel.ruleset.gate import GateError, fpcheck

    if args.starter:
        return _starter_fpcheck(cfg, args)
    roots = None
    if args.path:
        roots = corpus.dedupe([corpus.CorpusRoot(Path(p).expanduser(), corpus.SYSTEM) for p in args.path]
                              + ([corpus.CorpusRoot(corpus.PROJECT_ROOT, corpus.PROJECT)]
                                 if cfg.rules.corpus_include_project else []))
    try:
        rep = fpcheck(cfg, workers=args.workers, roots=roots,
                      log=lambda m: print(m, file=sys.stderr) if args.verbose else None)
    except GateError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Ruleset {rep.version}: {rep.rules_tested} rules tested on {rep.corpus_files} clean files "
          f"in {rep.seconds}s; {rep.rules_disabled} disabled.")
    for src, v in rep.per_source.items():
        print(f"  {src:16} tested {v['rules_tested']:6}  disabled {v['rules_disabled']:5}  "
              f"rule FP rate {v['rule_fp_rate']:.2%}  clean files hit {v['clean_files_hit']}")
    if rep.noisiest:
        print("Noisiest rules:")
        for n in rep.noisiest[:20]:
            print(f"  {n['hits']:5}  {n['id']}")
    print(f"Report: {cfg.rulesets_dir / 'staging' / 'fpcheck.md'}")
    if not rep.passed:
        print(f"FAILED: {rep.reason}", file=sys.stderr)
        return EXIT_ERROR
    print("PASSED: promote with 'sentinel rules promote'.")
    return EXIT_OK


def _corpus_roots(cfg: Config, paths: list[str] | None):
    from sentinel.ruleset import corpus

    if not paths:
        return None
    return corpus.dedupe([corpus.CorpusRoot(Path(p).expanduser(), corpus.SYSTEM) for p in paths]
                         + ([corpus.CorpusRoot(corpus.PROJECT_ROOT, corpus.PROJECT)]
                            if cfg.rules.corpus_include_project else []))


def _starter_fpcheck(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.ruleset.gate import GateError
    from sentinel.ruleset.starter_gate import disabled_path, starter_fpcheck

    try:
        rep = starter_fpcheck(cfg, roots=_corpus_roots(cfg, args.path),
                              log=lambda m: print(m, file=sys.stderr) if args.verbose else None)
    except GateError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Starter/local rules: {rep.rules_tested} rules from {len(rep.files)} file(s) tested on "
          f"{rep.corpus_files} clean files in {rep.seconds}s; {len(rep.disabled)} hit clean files.")
    for rid, d in rep.disabled.items():
        print(f"  DISABLED {rid}: {d['reason']}, e.g. {d['evidence'][0]}")
    if not rep.passed:
        print(f"FAILED: {rep.reason}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Disabled list: {disabled_path(cfg)}")
    return EXIT_OK


def cmd_rules_promote(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.ruleset.gate import GateError, promote

    try:
        man = promote(cfg, log=print)
    except GateError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    fp = man["fpcheck"]
    print(f"Ruleset {man['version']} is now active ({fp['rules_tested'] - fp['rules_disabled']} rules enabled, "
          f"{fp['rules_disabled']} disabled by the false-positive gate). Previous set kept as active.prev.")
    return EXIT_OK


# ---- quarantine ----------------------------------------------------------
def cmd_quarantine_list(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.quarantine import QuarantineVault

    items = QuarantineVault(cfg, _open(cfg)).list(include_restored=args.all)
    if args.json:
        print(json.dumps([i.__dict__ for i in items], indent=2))
        return EXIT_OK
    if not items:
        print("Quarantine is empty.")
        return EXIT_OK
    print(f"{'ID':>4}  {'STATUS':<11} {'SCORE':>5}  {'QUARANTINED':<25} PATH")
    for i in items:
        print(f"{i.id:>4}  {i.status:<11} {i.score:>5}  {i.quarantined_at:<25} {i.original_path}")
    return EXIT_OK


def cmd_quarantine_restore(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.quarantine import QuarantineError, QuarantineVault

    try:
        dest = QuarantineVault(cfg, _open(cfg)).restore(args.id, to=args.to, force=args.force)
    except QuarantineError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Restored #{args.id} -> {dest}")
    return EXIT_OK


# ---- canary --------------------------------------------------------------
def cmd_canary_deploy(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.canary import deploy_many

    if getattr(args, "office_type", None):
        cfg.canary.office_type = args.office_type
    dirs = args.directory or []
    if not dirs:
        from sentinel.canary import suggested_locations

        dirs = suggested_locations(list(cfg.realtime.paths))
    res = deploy_many(cfg, _open(cfg), dirs)
    for c in res.placed:
        print(f"deployed {c.path}  token={c.token}")
    for d, why in res.skipped.items():
        print(f"skipped {d}: {why}", file=sys.stderr)
    if not res.placed:
        print("error: no decoy files were placed", file=sys.stderr)
        return EXIT_ERROR
    print(f"{len(res.placed)} decoy file(s) ({cfg.canary.office_type} office) in "
          f"{len({str(Path(c.path).parent) for c in res.placed})} folder(s). They hold invented records only.")
    print("A running watcher picks these up within one heartbeat interval.")
    _print_health(cfg, _open(cfg), only_if_down=True)
    return EXIT_OK


def cmd_canary_plan(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.canary import suggested_locations
    from sentinel.canary.profiles import OFFICE_LABELS, OFFICE_TYPES, plan_placement

    ot = args.office_type or cfg.canary.office_type
    dirs = args.directory or suggested_locations(list(cfg.realtime.paths))
    print(f"Office type: {ot} ({OFFICE_LABELS[ot]}). Other types: "
          + ", ".join(t for t in OFFICE_TYPES if t != ot))
    if not dirs:
        print("No folders found: name them, e.g. sentinel canary plan C:/Shares D:/Office")
        return EXIT_OK
    for d, names in plan_placement(ot, dirs, cfg.canary.per_location).items():
        print(f"  {d}")
        for n in names:
            print(f"      {n}")
    print("Nothing was written. To place them: sentinel canary deploy" + (f" --office-type {ot}" if args.office_type else "")
          + "".join(f' "{d}"' for d in (args.directory or [])))
    return EXIT_OK


def cmd_canary_status(cfg: Config, args: argparse.Namespace) -> int:
    return EXIT_WATCHER_DOWN if _print_health(cfg, _open(cfg)) else EXIT_OK


def _print_site(s: dict) -> None:
    st = s.get("state") or {}
    h, c, e = st.get("http") or {}, st.get("cert") or {}, st.get("email") or {}
    print(f"{s['domain']}")
    if not st:
        print("  not checked yet")
        return
    up = "UP" if h.get("up") else "DOWN"
    print(f"  site     {up}  HTTP {h.get('status') or '-'}  {h.get('ms') or '-'} ms"
          + (f"  ({h['error']})" if h.get("error") else "") + (f"  {h['note']}" if h.get("note") else ""))
    print(f"  https    http:// redirects to https://: {'yes' if h.get('http_redirects_to_https') else 'NO'}")
    hv = h.get("headers")
    if hv:
        from sentinel.webmon import HEADERS

        print(f"  headers  present: {', '.join(HEADERS[k][0] for k in hv['present']) or 'none'}")
        if hv["missing"]:
            print(f"           missing: {', '.join(HEADERS[k][0] for k in hv['missing'])}")
    if c:
        if c.get("valid"):
            print(f"  cert     valid, expires in {c.get('days_left')} day(s)  ({c.get('issuer') or '?'})")
        else:
            print(f"  cert     NOT VALID: {c.get('error')}")
    if e:
        print(f"  email    {e.get('grade', '?').upper()}: {e.get('verdict')}")
    print(f"  checked  {st.get('checked_at', '-')}")


def cmd_web(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import webmon as W

    db = _open(cfg)
    if args.action == "add":
        try:
            s = W.add_site(db, args.domain)
        except W.WebError as exc:
            print(f"error: {exc}", file=sys.stderr)
            return EXIT_ERROR
        print(f"monitoring {s['domain']} (read-only: GET/HEAD, TLS handshake, DNS TXT lookups). "
              f"Checked every {cfg.web.interval_minutes:g} min by the scheduler service; now: sentinel web check")
        return EXIT_OK
    if args.action == "remove":
        if W.remove_site(db, args.domain):
            print(f"stopped monitoring {args.domain}")
            return EXIT_OK
        print(f"error: {args.domain} is not monitored", file=sys.stderr)
        return EXIT_ERROR
    rows = W.sites(db)
    if args.action == "check":
        if args.domain:
            try:
                d = W.normalize_domain(args.domain)
            except W.WebError as exc:
                print(f"error: {exc}", file=sys.stderr)
                return EXIT_ERROR
            rows = [r for r in rows if r["domain"] == d]
            if not rows:
                print(f"error: {d} is not monitored (sentinel web add {d})", file=sys.stderr)
                return EXIT_ERROR
        from sentinel.alerts.engine import AlertEngine

        eng = AlertEngine(cfg, db)
        for r in rows:
            W.check_site(cfg, db, r, deep=True, engine=eng)
        eng.flush()
        rows = W.sites(db) if not args.domain else [r for r in W.sites(db) if r["domain"] == rows[0]["domain"]]
    if args.json:
        print(json.dumps(rows, indent=2, default=str))
        return EXIT_OK
    if not rows:
        print("no websites monitored. Add one: sentinel web add example.com")
    for r in rows:
        _print_site(r)
    return EXIT_OK


def cmd_doctor(cfg: Config | None, args: argparse.Namespace) -> int:
    from sentinel import doctor

    try:
        cfg = load_config(args.config)
    except (OSError, ValueError, tomllib.TOMLDecodeError) as exc:
        # A missing or broken config is the first thing doctor must explain, not a crash.
        checks = [doctor.config_unreadable(exc)]
    else:
        checks = doctor.run(cfg)
    if args.json:
        print(json.dumps(doctor.as_json(checks), indent=2))
    else:
        print(doctor.render(checks, color=sys.stdout.isatty() and os.name != "nt" and not os.environ.get("NO_COLOR")))
    return EXIT_ERROR if any(c.status == doctor.FAIL for c in checks) else EXIT_OK


def cmd_setup(cfg: Config | None, args: argparse.Namespace) -> int:
    from sentinel import doctor
    from sentinel import setup as SU

    from sentinel.config import CONFIG_ENV

    target = args.config or os.environ.get(CONFIG_ENV) or "sentinel.toml"
    try:
        if args.non_interactive:
            if not args.answers:
                print("error: --non-interactive needs --answers FILE (a [setup] table; see docs/INSTALL.md)",
                      file=sys.stderr)
                return EXIT_ERROR
            ans = SU.load_answers(args.answers)
            if args.config:
                ans.config_path = str(Path(args.config).resolve())
            password = os.environ.get(SU.ENV_DASHBOARD_PASSWORD) or None
            shown = None
        else:
            if not sys.stdin.isatty():
                print("error: setup asks questions; use --non-interactive --answers FILE for scripted installs",
                      file=sys.stderr)
                return EXIT_ERROR
            ans, password = SU.interview(SU.Prompter(), target)

            def shown(key: str) -> None:
                print("\n  New quarantine key (shown ONCE; it is not saved anywhere by setup):")
                print(f"    {key}")
                print(f"  Store it as {keystore_env} for the services, and keep an offline copy:")
                for line in SU.env_instructions():
                    print(f"    {line}")
                print()
        if args.no_services:
            ans.install_services = False
        print("\nSetting up...")
        keystore_env = SU.ENV_QUARANTINE_KEY
        new_cfg, steps = SU.apply(ans, password=password, force=args.force, key_shown=shown,
                                  test_alerts=False if args.no_alert_test else None)
    except (SU.SetupError, OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print("\nHealth check (sentinel doctor):")
    checks = _doctor_after_setup(new_cfg, steps)
    print(doctor.render(checks))
    print(f"\nConfig: {new_cfg.source_path}. Dashboard: sentinel --config {new_cfg.source_path} dashboard")
    return EXIT_OK if all(s.ok for s in steps) else EXIT_ERROR


SETUP_FIRST_BEAT_WAIT = 45.0  # seconds a just-installed service gets to send its first heartbeat


def _doctor_after_setup(cfg: Config, steps: list, wait: float = SETUP_FIRST_BEAT_WAIT,
                        sleep: Callable[[float], object] | None = None,
                        clock: Callable[[], float] | None = None) -> list:
    """Doctor right after setup. A service setup has just started may not have sent its first heartbeat
    yet ("has never run"): give the services setup installed up to ``wait`` seconds before reporting, so
    a fresh install does not show a FAIL that fixes itself seconds later. A stale or stopped service is
    reported at once."""
    import time

    from sentinel import doctor

    sleep = sleep or time.sleep
    clock = clock or time.monotonic
    checks = doctor.run(cfg)
    started = any(s.ok and s.name.endswith("service") and str(s.detail).startswith("installed") for s in steps)
    deadline = clock() + wait

    def first_beat_pending(cs: list) -> bool:
        return any(c.id.startswith("service.") and c.status == doctor.FAIL and "never run" in c.detail for c in cs)

    while started and first_beat_pending(checks) and clock() < deadline:
        sleep(2.0)
        checks = doctor.run(cfg)
    return checks


def cmd_eval(cfg: Config, args: argparse.Namespace) -> int:
    """Score detection on generated synthetic material. Never a real-world catch rate."""
    import tempfile

    from sentinel import evaluation as EV

    with tempfile.TemporaryDirectory(prefix="gleyde-eval-") as tmp:
        result = EV.run(cfg, Path(tmp), seed=args.seed)
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print("Synthetic material only: this is NOT a real-world malware catch rate.")
        for split, label in ((EV.TEST, "TEST (held out)"), (EV.TEST3C, "TEST 3C (held out, Phase 3C)"),
                             (EV.TRAIN, "TRAIN (development set)")):
            m, c = result[split]["malicious"], result[split]["clean"]
            print(f"{label}:")
            print(f"  synthetic threats: {m['detected']}/{m['samples']} would be quarantined "
                  f"({m['detection_rate']}%), {m['flagged']}/{m['samples']} flagged")
            print(f"  clean lookalikes:  {c['false_positives']}/{c['samples']} would be quarantined "
                  f"({c['fp_rate']}% false positives), {c['flagged']}/{c['samples']} flagged")
        if not result["meta"]["yara_active"]:
            print("warning: YARA is not active, rule tiers were not tested")
    if args.report:
        Path(args.report).write_text(EV.render_markdown(result), encoding="utf-8")
        print(f"report: {args.report}", file=sys.stderr)
    if args.write_baseline:
        EV.BASELINE_PATH.write_text(json.dumps(EV.baseline_from(result), indent=2) + "\n", encoding="utf-8")
        print(f"baseline written: {EV.BASELINE_PATH}", file=sys.stderr)
    if args.check_baseline:
        base = EV.load_baseline()
        if base is None:
            print("error: no baseline file", file=sys.stderr)
            return EXIT_ERROR
        bad = EV.compare(result, base)
        for b in bad:
            print(f"REGRESSION: {b}", file=sys.stderr)
        return EXIT_ERROR if bad else EXIT_OK
    return EXIT_OK


def cmd_status(cfg: Config, args: argparse.Namespace) -> int:
    if not getattr(args, "json", False):
        if cfg.client.name:
            print(f"Client: {cfg.client.name}" + (f" ({cfg.client.plan} plan)" if cfg.client.plan else ""))
        return cmd_canary_status(cfg, args)
    from sentinel.status import collect_status

    st = collect_status(cfg, _open(cfg))
    print(json.dumps(st, indent=2, sort_keys=True))
    return EXIT_WATCHER_DOWN if any(w["state"] == "down" for w in st["watchers"].values()) else EXIT_OK


def cmd_canary_watch(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.canary import CanaryWatcher

    watcher = CanaryWatcher(cfg, _open(cfg))
    if watcher.canary_count == 0:
        print("error: no canaries deployed (run: sentinel canary deploy <dir>)", file=sys.stderr)
        return EXIT_ERROR
    watcher.start()
    if args.verbose:  # silent by default: nothing visible on the monitored machine
        print(f"watching {watcher.canary_count} canaries (mode {watcher.mode}); events -> {cfg.db_path}",
              file=sys.stderr)
        if watcher.fanotify_error:
            print(f"fanotify unavailable: {watcher.fanotify_error}", file=sys.stderr)
    watcher.run_forever()
    return EXIT_OK


def cmd_watch_files(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.realtime import FileWatcher

    paths = args.paths or cfg.realtime.paths
    if not paths:
        print("error: nothing to watch: give directories, or set [realtime] paths in the config", file=sys.stderr)
        return EXIT_ERROR
    log = (lambda m: print(m, file=sys.stderr)) if args.verbose else (lambda m: None)
    try:
        watcher = FileWatcher(cfg, _open(cfg), paths, quarantine=False if args.no_quarantine else None, log=log)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    watcher.start()
    if args.verbose:  # silent by default, like the canary watcher
        print(f"watching {', '.join(str(r) for r in watcher.roots)} (mode {watcher.mode}, quarantine "
              f"{'on' if watcher.do_quarantine else 'off'}); results -> {cfg.db_path}", file=sys.stderr)
        if watcher.fanotify_error:
            print(f"fanotify unavailable: {watcher.fanotify_error}", file=sys.stderr)
    watcher.run_forever()
    return EXIT_OK


# ---- service -------------------------------------------------------------
SERVICE_KINDS = (("canary", []), ("scheduler", ["--scheduler"]), ("files", ["--file-watcher"]))


def cmd_service_reinstall(cfg: Config, args: argparse.Namespace) -> int:
    """Stop and re-create the installed services with THIS executable, so they restart on it. Used after
    an installer upgrade and after `update apply` / `rollback` (a plain re-install does not restart a
    running systemd unit, fails on a loaded launchd job, and is ignored by a running scheduled task)."""
    from sentinel.doctor import _service_installed
    from sentinel.service import ServiceError, build_plan, install, uninstall

    cfg.ensure_dirs()
    kinds = [k for k, _ in SERVICE_KINDS if _service_installed(cfg, k)[0]]
    if args.configured:
        kinds = list(dict.fromkeys(kinds + ["canary", "scheduler"] + (["files"] if cfg.realtime.paths else [])))
    if not kinds:
        print("no services installed: nothing to restart")
        return EXIT_OK
    failed = 0
    for kind in [k for k, _ in SERVICE_KINDS if k in kinds]:
        try:
            plan = build_plan(str(cfg.source_path) if cfg.source_path else None, cfg.data_dir.resolve(),
                              system=True if args.system else (False if args.user else None), kind=kind)
            uninstall(plan)
            install(plan)
            print(f"{kind}: restarted on {sys.executable} ({plan.platform}, {plan.scope})")
        except (ServiceError, OSError) as exc:
            failed += 1
            print(f"error: {kind}: {exc}", file=sys.stderr)
    return EXIT_ERROR if failed else EXIT_OK


def _service_plan(cfg: Config, args: argparse.Namespace):
    from sentinel.service import build_plan

    system = True if args.system else (False if args.user else None)
    kind = ("files" if getattr(args, "file_watcher", False)
            else "scheduler" if getattr(args, "scheduler", False) else "canary")
    return build_plan(str(cfg.source_path) if cfg.source_path else None, cfg.data_dir.resolve(), system=system,
                      kind=kind, watch_paths=[str(Path(p).resolve()) for p in getattr(args, "watch", None) or []])


def cmd_schedule_add(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import schedule as S

    try:
        spec = S.make_spec(daily=args.daily, weekly=args.weekly, cron=args.cron, every=args.every)
        if not Path(args.target).expanduser().exists():
            print(f"warning: {args.target} does not exist now; runs will fail until it does", file=sys.stderr)
        s = S.Scheduler(cfg, _open(cfg)).add(args.name, args.target, spec, args.profile)
    except S.ScheduleError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Added {s['name']}: {s['profile']} scan of {s['target']}, {S.describe(spec)}; "
          f"next run {S._iso_local(s['next_due_epoch'])} (local time).")
    _print_schedule_state(cfg, _open(cfg), True, sys.stdout)
    return EXIT_OK


def cmd_schedule_list(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import schedule as S

    rows = S.rows_for_display(_open(cfg))
    if args.json:
        print(json.dumps(rows, indent=2, default=str))
        return EXIT_OK
    if not rows:
        print("No scheduled scans. Add one: sentinel schedule add NAME PATH --daily 02:30")
        return EXIT_OK
    print(f"{'NAME':16} {'PROFILE':7} {'WHEN':22} {'NEXT RUN':16} {'LAST':28} TARGET")
    for r in rows:
        last = r["last"]
        lt = f"{last['status']} {last['started_at'][:16]}" if last else "never"
        print(f"{r['name']:16} {r['profile']:7} {r['when']:22} {r['next_due']:16} {lt:28} {r['target']}")
    _print_schedule_state(cfg, _open(cfg), True, sys.stdout)
    return EXIT_OK


def cmd_schedule_remove(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import schedule as S

    if not S.Scheduler(cfg, _open(cfg)).remove(args.name):
        print(f"error: no schedule named {args.name!r}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Removed {args.name} (its run history is kept).")
    return EXIT_OK


def cmd_schedule_run_now(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import schedule as S

    sched = S.Scheduler(cfg, _open(cfg), log=lambda m: print(m, file=sys.stderr) if args.verbose else None)
    s = sched.get(args.name)
    if not s:
        print(f"error: no schedule named {args.name!r}", file=sys.stderr)
        return EXIT_ERROR
    r = sched.run(s, "manual")
    print(f"{r['name']}: {r['status']} - {r['files_scanned']} files, {r['flagged']} flagged, "
          f"{r['quarantined']} quarantined, {r['errors']} errors, {r['cache_hits']} cache hits"
          + (f", scan #{r['scan_id']}" if r["scan_id"] else "") + (f"\n  {r['message']}" if r["message"] else ""))
    return EXIT_OK if r["status"] in (S.OK, S.PARTIAL) else EXIT_ERROR


def cmd_schedule_runs(cfg: Config, args: argparse.Namespace) -> int:
    db = _open(cfg)
    where, params = ("WHERE name=?", (args.name,)) if args.name else ("", ())
    rows = db.query(f"SELECT * FROM schedule_runs {where} ORDER BY id DESC LIMIT ?", (*params, args.limit))  # nosec B608 - only constant SQL fragments or '?' placeholders are interpolated; values are bound parameters
    if args.json:
        print(json.dumps(rows, indent=2))
        return EXIT_OK
    print(f"{'ID':>5} {'NAME':16} {'TRIGGER':9} {'STATUS':8} {'STARTED':25} {'SECS':>7} {'FILES':>7} {'FLAG':>5} "
          f"{'ERR':>4}  MESSAGE")
    for r in rows:
        print(f"{r['id']:>5} {r['name']:16} {r['trigger']:9} {r['status']:8} {r['started_at']:25} "
              f"{r['seconds'] if r['seconds'] is not None else '-':>7} {r['files_scanned']:>7} {r['flagged']:>5} "
              f"{r['errors']:>4}  {r['message'] or ''}")
    return EXIT_OK


def cmd_schedule_daemon(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import schedule as S

    sched = S.Scheduler(cfg, _open(cfg), log=(lambda m: print(m, file=sys.stderr)) if args.verbose
                        else (lambda m: None))
    from sentinel.alerts.engine import maybe_check

    db = sched.db
    from sentinel.security_report import maybe_monthly

    sched.after_tick.append(lambda: maybe_monthly(cfg, db))  # last month's report (+ email), on the 1st
    sched.after_tick.append(lambda: maybe_check(cfg, db))  # the alert engine runs in this service
    from sentinel import webmon

    sched.after_tick.append(lambda: webmon.run_in_background(cfg, db))  # website checks, never blocking
    from sentinel import fleet

    sched.after_tick.append(lambda: fleet.run_in_background(cfg, cfg.db_path))  # check-in; off by default
    from sentinel.ruleset import auto as ruleset_auto

    sched.after_tick.append(lambda: ruleset_auto.maybe_update(cfg, db))  # [rules] auto_update_hours; off by default
    from sentinel import retention

    sched.after_tick.append(lambda: retention.maybe_purge(cfg, db))  # once a day: old history (audited)
    from sentinel import audit_anchor

    sched.after_tick.append(lambda: audit_anchor.maybe_send(cfg, db))  # weekly audit head email; off by default
    from sentinel import fieldsoak

    sched.after_tick.append(lambda: fieldsoak.maybe_sample(cfg, db))  # only while `sentinel soak start` is active
    from sentinel.proof import chain as proof_chain

    sched.after_tick.append(lambda: proof_chain.maybe_daily(cfg, db))  # the day's signed coverage record
    if args.verbose:
        print(f"scheduler: {len(sched.all())} schedule(s), tick {cfg.schedule.tick_seconds}s", file=sys.stderr)
    sched.run_forever()
    return EXIT_OK


def cmd_alerts_list(cfg: Config, args: argparse.Namespace) -> int:
    db = _open(cfg)
    where = "WHERE severity=?" if args.severity else ""
    rows = db.query(f"SELECT * FROM alerts {where} ORDER BY id DESC LIMIT ?",  # nosec B608 - only constant SQL fragments or '?' placeholders are interpolated; values are bound parameters
                    ((args.severity,) if args.severity else ()) + (args.limit,))
    if args.json:
        print(json.dumps(rows, indent=2))
        return EXIT_OK
    if not rows:
        print("No alerts.")
        return EXIT_OK
    for r in rows:
        d = db.query("SELECT channel, status FROM alert_deliveries WHERE alert_id=?", (r["id"],))
        sent = ", ".join(f"{x['channel']}:{x['status']}" for x in d) or ("digest" if r["digest_pending"] else "-")
        cnt = f" x{r['count']}" if r["count"] > 1 else ""
        ack = " (acknowledged)" if r.get("acked_at") else ""
        print(f"{r['id']:>5} {r['first_at']} {r['severity'].upper():8} {r['title']}{cnt}  [{sent}]{ack}")
    return EXIT_OK


def cmd_alerts_ack(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.alerts.engine import ack_alerts, open_alerts

    db = _open(cfg)
    ids = [a["id"] for a in open_alerts(db, 100_000)] if args.all_open else args.ids
    if not ids:
        print("error: give alert ids, or --all-open", file=sys.stderr)
        return EXIT_ERROR
    who = os.environ.get("USER") or os.environ.get("USERNAME") or "cli"
    done = ack_alerts(db, ids, f"cli:{who}")
    for i in ids:
        row = db.query_one("SELECT id, title, acked_at FROM alerts WHERE id=?", (i,))
        if row is None:
            print(f"{i}: no such alert")
        else:
            print(f"{i}: {'acknowledged' if i in done else 'already acknowledged ' + str(row['acked_at'])}"
                  f"  {row['title']}")
    return EXIT_OK if all(db.query_one("SELECT 1 x FROM alerts WHERE id=?", (i,)) for i in ids) else EXIT_ERROR


def _engine(cfg: Config, args: argparse.Namespace):
    from sentinel.alerts.engine import AlertEngine

    return AlertEngine(cfg, _open(cfg), log=lambda m: print(m, file=sys.stderr))


def _settle(eng, res) -> None:
    """Queued deliveries: wait (bounded) for the outbox, then show their final state."""
    if not eng.flush():
        print("some messages are still queued (a slow or unreachable server); the outbox keeps retrying",
              file=sys.stderr)
    res.deliveries = [eng.db.query_one("SELECT * FROM alert_deliveries WHERE id=?", (d["id"],)) or d
                      for d in res.deliveries]


def _print_check(res) -> None:
    for a in res.raised:
        print(f"raised  {a['severity'].upper():8} {a['title']}")
    for d in res.deliveries:
        print(f"deliver {d['channel']:6} {d['kind']:9} {d['status']}" + (f": {d['error']}" if d["error"] else ""))
    if res.collapsed:
        print(f"{res.collapsed} duplicate(s) folded into existing alerts")
    if res.digest:
        print(f"digest: {res.digest['alerts']} alert(s), sent={res.digest['sent']}")
    for e in res.errors:
        print(f"error: {e}", file=sys.stderr)


def cmd_alerts_check(cfg: Config, args: argparse.Namespace) -> int:
    eng = _engine(cfg, args)
    res = eng.check()
    _settle(eng, res)
    _print_check(res)
    if not (res.raised or res.deliveries or res.collapsed):
        print("Nothing new.")
    return EXIT_ERROR if res.errors else EXIT_OK


def cmd_alerts_install_credentials(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import keystore

    values = {k: os.environ[k] for k in keystore.CREDENTIAL_VARS if os.environ.get(k)}
    if not values:
        print("error: none of " + ", ".join(keystore.CREDENTIAL_VARS) + " is set in this session",
              file=sys.stderr)
        return EXIT_ERROR
    try:
        path = keystore.write_service_credentials(values)
    except keystore.KeyUnavailable as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    from sentinel import audit as _audit

    _audit.record(_open(cfg), "credentials_installed", "cli", names=",".join(sorted(values)))
    print(f"Stored {', '.join(sorted(values))} for the services in {path} (root / Administrators only). "
          "Remove them from this session's environment, then: sentinel alerts test")
    return EXIT_OK


def cmd_alerts_test(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.alerts.engine import AlertInput

    eng = _engine(cfg, args)
    chans = args.channel or [c for c in ("email", "sms") if c in eng.transports]
    for ch in chans:
        t = eng.transports.get(ch)
        print(f"{ch}: transport {getattr(t, 'name', '-')}" + ("" if getattr(t, "real", False)
                                                                  else " (nothing leaves this machine)"))
    from sentinel.alerts.engine import CheckResult

    res = CheckResult()
    for ch in chans:
        alert, _ = eng.raise_alert(AlertInput("test", f"test:{ch}:{os.getpid()}", "Test alert", [
            "Sent by: sentinel alerts test", "No action needed."], "info"), CheckResult())
        eng._deliver(ch, "test", eng._message(ch, alert), alert_id=alert["id"], result=res)
    _settle(eng, res)
    _print_check(res)
    return EXIT_OK if all(d["status"] in ("sent", "dry-run") for d in res.deliveries) else EXIT_ERROR


def cmd_alerts_test_send(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.alerts import testsend as TS

    try:
        outcomes = TS.send_test(cfg, _open(cfg), args.channel, wait=args.wait, force=args.force)
    except TS.SendTestError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    if args.json:
        print(json.dumps([o.as_dict() for o in outcomes], indent=2))
    else:
        for o in outcomes:
            word = "DELIVERED TO PROVIDER" if o.ok else "FAILED"
            print(f"{o.channel:5}  {word}  via {o.transport} to {o.recipients} recipient(s)")
            if o.response:
                for k, v in o.response.items():
                    if k != "accepted":
                        print(f"       provider {k}: {json.dumps(v) if not isinstance(v, str) else v}")
            if o.provider_status:
                print(f"       delivery status (Twilio): {o.provider_status}")
            for n in o.notes:
                print(f"       note: {n}")
            if o.error:
                print(f"       error: {o.error}")
            if o.ok:
                print(f"       Now check that it arrived (look in spam too), then run: sentinel alerts confirm {o.code}")
    return EXIT_OK if outcomes and all(o.ok for o in outcomes) else EXIT_ERROR


def cmd_alerts_confirm(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.alerts import testsend as TS

    try:
        row = TS.confirm(_open(cfg), args.code)
    except TS.SendTestError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    if row["already"]:
        print(f"{row['channel']}: already confirmed at {row['confirmed_at']}")
    else:
        print(f"{row['channel']}: confirmed. The {row['transport']} test sent {row['at']} reached a person.")
    return EXIT_OK


# ---- response --------------------------------------------------------------------------------------
def cmd_response_status(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.response.engine import LEVELS
    from sentinel.response.isolation import is_isolated

    r = cfg.response
    db = _open(cfg)
    rows = db.query("SELECT * FROM response_incidents ORDER BY id DESC LIMIT ?", (args.last,))
    iso = is_isolated(cfg)
    if args.json:
        print(json.dumps({"enabled": r.enabled, "level": r.level, "dry_run": r.dry_run, "isolated": iso,
                          "incidents": rows}, indent=2, default=str))
        return EXIT_OK
    print("Automatic response: " + ("OFF (alerts only)" if not r.enabled else
          f"level {r.level} ({LEVELS[r.level]}), {'DRY RUN' if r.dry_run else 'LIVE'}"))
    print(f"  acts only when a decoy is changed AND {r.mass_change_files}+ files change or {r.min_decoys}+ decoys "
          f"trip within {int(r.window_seconds)} s; cooldown {int(r.cooldown_minutes)} min")
    if iso:
        print(f"NETWORK ISOLATED since {iso.get('at')}: undo with  sentinel response restore-network")
    if not rows:
        print("No incidents.")
    for row in rows:
        acts = json.loads(row["actions"] or "[]")
        print(f"#{row['id']} {row['at']}  level {row['level']}  {row['status']}"
              + ("" if row["corroborated"] else " (one weak signal)"))
        for a in acts:
            print(f"    {a['detail']}" if a["dry_run"] else f"    {'done' if a['done'] else 'FAILED'}: {a['detail']}")
        for n in json.loads(row["notes"] or "[]"):
            print(f"    note: {n}")
    return EXIT_OK


EXIT_SOAK_NO_SCHEDULER = 5  # soak started, but nothing is sampling: tools/field-soak.* install the scheduler


def cmd_soak(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import fieldsoak as FS

    db = _open(cfg)
    try:
        if args.action == "start":
            st = FS.start(cfg, db, args.label, days=args.days, interval=args.interval)
            print(f"Soak started on {st['host']} ({st['os']}), sampling every {st['interval']}s while the scheduler "
                  f"service runs. Run it for {st['days']}+ days; see docs/sentinel/FIELD-SOAK.md.")
            if not FS.scheduler_running(db):
                print("WARNING: the scheduler service is not running, so no samples will be taken. "
                      "Install it: sentinel service install --scheduler", file=sys.stderr)
                return EXIT_SOAK_NO_SCHEDULER
        elif args.action == "stop":
            st = FS.stop(cfg, db)
            print(f"Soak stopped at {st['stopped_at']}. Make the report: sentinel soak report")
        elif args.action == "sample":
            rec = FS.take_sample(cfg, db)
            print(json.dumps(rec, indent=1) if args.json else f"sample taken at {FS._iso(rec['epoch'])}")
        elif args.action == "label":
            rec = FS.label(cfg, db, args.alert_id, args.verdict, args.note or "")
            print(f"alert #{rec['alert']} ({rec['title']}) labelled {rec['verdict']}")
        elif args.action == "note":
            FS.note(cfg, " ".join(args.text))
            print("noted")
        elif args.action == "crash-test":
            if not args.yes:
                print(f"This KILLS the running {args.service} process to check that the service manager restarts "
                      "it. Only do this on a soak machine. Re-run with --yes to go ahead.")
                return EXIT_ERROR
            rec = FS.crash_test(cfg, db, args.service, wait=args.wait)
            if rec["recovered_seconds"] is None:
                print(f"FAIL: {args.service} (pid {rec['old_pid']}) did not come back within {args.wait:.0f}s. "
                      "Check the service install (sentinel doctor).")
                return EXIT_ERROR
            print(f"OK: {args.service} came back as pid {rec['new_pid']} after {rec['recovered_seconds']}s")
        elif args.action == "status":
            st = FS.state(cfg)
            if not st:
                print("no soak has been started here (sentinel soak start)")
                return EXIT_OK
            r = FS.analyze(cfg, db)
            print(f"{'RUNNING' if st.get('active') else 'STOPPED'} since {st['started_at']}: {r['days']} days, "
                  f"{r['samples']} samples, verdict so far {r['verdict']}")
            for c in r["checks"]:
                print(f"  {c['result']:8} {c['name']}: {c['value']} (want {c['want']})")
        else:  # report
            md, js, r = FS.write_report(cfg, db, Path(args.out) if args.out else None)
            print(f"{r['verdict']}: {md}\n          {js}")
            return EXIT_OK if r["verdict"] != "FAIL" else EXIT_ERROR
    except FS.SoakError as e:
        print(f"error: {e}", file=sys.stderr)
        return EXIT_ERROR
    return EXIT_OK


def cmd_proof(cfg: Config | None, args: argparse.Namespace) -> int:
    from sentinel.proof import verify as PV

    if args.action == "verify":  # offline, on any computer: no config or database needed
        src = Path(args.report)
        try:
            doc = PV.load(src)
            prev = PV.load(args.previous) if args.previous else None
        except (OSError, ValueError) as e:
            print(f"FAIL: cannot read the report: {e}")
            return EXIT_ERROR
        res = PV.verify(doc, set(args.trust) if args.trust else None, prev)
        if src.suffix.lower() == ".pdf":
            ph = PV.pdf_hash(src)
            if ph != doc.get("report_hash"):
                res.fail("the PDF does not belong to this JSON file (their report hashes differ)")
            else:
                res.notes.append("the PDF carries the same report hash as the JSON")
        if args.json:
            print(json.dumps(res.as_dict(), indent=1))
        else:
            p = doc.get("payload", {}) if isinstance(doc, dict) else {}
            what = p.get("machine", {}).get("label") or f"{p.get('summary', {}).get('machines', '?')} machines"
            print(f"{res.verdict}: {p.get('kind', '?')} report, {p.get('period', {}).get('month', '?')}, {what}")
            for x in res.problems:
                print(f"  - {x}")
            for x in res.notes:
                print(f"  note: {x}")
        return EXIT_OK if res.ok else EXIT_ERROR

    from sentinel import audit as _audit
    from sentinel.proof import chain as PC
    from sentinel.proof import keys as PK
    from sentinel.proof import report as PR

    db = _open(cfg)
    try:
        if args.action == "key":
            if args.key_action == "generate":
                k = PK.generate(db)
                _audit.record(db, "proof_key", "cli", action="generate", fp=PK.fingerprint(k))
                print(f"Report-signing key created: {PK.key_path()}\nFingerprint: {PK.fingerprint(k)}\n"
                      "Give this fingerprint to anyone who will check your reports (by a different route than the "
                      "report itself). Back the key up now: sentinel proof key backup --out <usb>/report-key.pem")
            elif args.key_action == "show":
                k = PK.load()
                print(f"{PK.fingerprint(k)}  {PK.pub_b64(k)}" if k else
                      "no readable report key (none yet, or run as root / Administrator)")
                for h in PK.history():
                    print(f"  {h['fp']} created {h['created']}" + (f", retired {h['retired']}" if h.get("retired") else ""))
            elif args.key_action == "rotate":
                old, new = PK.rotate(db)
                _audit.record(db, "proof_key", "cli", action="rotate", old=PK.fingerprint(old), new=PK.fingerprint(new))
                print(f"Rotated: {PK.fingerprint(old)} -> {PK.fingerprint(new)}. Back up the new key and send the new "
                      "fingerprint to the people who check your reports.")
            elif args.key_action == "backup":
                pw = getpass.getpass("passphrase for the backup copy (12+ characters): ")
                if getpass.getpass("again: ") != pw:
                    print("error: passphrases did not match", file=sys.stderr)
                    return EXIT_ERROR
                out = PK.backup(Path(args.out), pw)
                _audit.record(db, "proof_key", "cli", action="backup")
                print(f"Encrypted backup written to {out}. Keep it offline, away from this computer.")
            else:  # restore
                k = PK.restore(Path(args.src), getpass.getpass("backup passphrase: "))
                _audit.record(db, "proof_key", "cli", action="restore", fp=PK.fingerprint(k))
                print(f"Report key restored: {PK.fingerprint(k)}")
        elif args.action == "record":
            e = PC.record_daily(cfg, db)
            print(f"daily record {e['seq']} written ({'signed' if e['sig'] else 'NOT signed: no readable report key'})")
        elif args.action == "status":
            es = PC.entries(db)
            if not es:
                print("no coverage records yet (the scheduler service writes one a day)")
            else:
                last = es[-1]
                print(f"{len(es)} records; last #{last['seq']} {last['body']['at']} ({last['body']['kind']}, "
                      f"{'signed by ' + last['key'] if last['sig'] else 'unsigned'})")
            try:
                k = PK.load()
            except PK.ProofKeyError as e:
                print(f"report key: PROBLEM: {e}")
            else:
                print(f"report key: {PK.fingerprint(k) if k else 'none readable (sentinel proof key generate, as admin)'}")
        elif args.action == "generate":
            doc = PR.build(cfg, db, args.month, "internal" if args.internal else "shareable")
            js, pdf = PR.write(doc, Path(args.out) if args.out else cfg.reports_dir / "proof")
            _audit.record(db, "proof_report", "cli", action="generate", month=args.month,
                          edition=doc["payload"]["edition"], hash=doc["report_hash"])
            res = PV.verify(doc)
            s = doc["payload"]["summary"]
            print(f"{s['status']}: {s['days_monitored']}/{s['days_expected']} days ({s['coverage_pct']}%), "
                  f"code {PR.M.short_code(doc['report_hash'])}\n  {js}\n  {pdf}")
            for r in s["reasons"]:
                print(f"  - {r}")
            if not res.ok:
                print("WARNING: this report does not verify: " + "; ".join(res.problems[:3]), file=sys.stderr)
                return EXIT_ERROR
        elif args.action == "bundle":
            docs = [PV.load(f) for f in args.reports]
            doc = PR.bundle(cfg, docs)
            js, pdf = PR.write(doc, Path(args.out) if args.out else cfg.reports_dir / "proof")
            _audit.record(db, "proof_report", "cli", action="bundle", machines=len(docs), hash=doc["report_hash"])
            print(f"{doc['payload']['summary']['status']}: {len(docs)} machines, code "
                  f"{PR.M.short_code(doc['report_hash'])}\n  {js}\n  {pdf}")
        else:  # anchor
            doc = PV.load(args.report)
            res = PR.anchor(cfg, db, doc, Path(args.report).parent)
            print(f"RFC 3161 request written: {res['tsq']} (send it to a time-stamping authority yourself; "
                  "see docs/sentinel/PROOF-REPORT.md)")
            print(f"report code emailed to {res['recipients']} recipient(s) via {res.get('transport')}" if res["emailed"]
                  else f"report code NOT emailed: {res['error']}")
    except (PR.ProofError, PK.ProofKeyError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return EXIT_ERROR
    return EXIT_OK


def cmd_response_restore(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import audit as _audit
    from sentinel.response import isolation as ISO

    res = ISO.restore(cfg)
    if not res["steps"] and not res["restored"]:
        print(res.get("reason", "nothing to restore"))
        return EXIT_OK
    for st in res["steps"]:
        print(f"  {'ok ' if st['ok'] else 'ERR'} {' '.join(st['cmd'])}" + (f"  ({st['output']})" if st["output"] else ""))
    _audit.record(_open(cfg), "network_restored", args.actor or "cli", restored=res["restored"],
                  since=res.get("since"), steps=[{"cmd": s["cmd"], "ok": s["ok"]} for s in res["steps"]])
    if res["restored"]:
        print("Network restored: Sentinel's isolation rules are removed.")
        return EXIT_OK
    print("error: some rules could not be removed (are you running as administrator?)", file=sys.stderr)
    return EXIT_ERROR


def cmd_alerts_digest(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.alerts.engine import CheckResult

    res = CheckResult()
    eng = _engine(cfg, args)
    out = eng.send_digest(force=True, result=res)
    _settle(eng, res)
    _print_check(res)
    if out and not out["alerts"]:
        print("Nothing waiting for the digest.")
    return EXIT_OK


def cmd_report_monthly(cfg: Config, args: argparse.Namespace) -> int:
    import time

    from sentinel import monthly as M

    month = args.month or M.previous_month(M.month_of(time.time())) if not args.current else M.month_of(time.time())
    formats = ("html", "pdf") if args.format == "both" else (args.format,)
    try:
        paths = M.write_monthly(cfg, _open(cfg), month, formats, Path(args.out) if args.out else None)
    except M.ReportError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    for p in paths:
        print(f"wrote {p}")
    return EXIT_OK


def cmd_report_generate(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import security_report as R
    from sentinel.monthly import ReportError

    formats = ("pdf", "html") if args.format == "both" else (args.format,)
    try:
        data, paths = R.generate(cfg, _open(cfg), args.month, args.client, Path(args.out) if args.out else None,
                                 formats, sample=args.sample)
    except ReportError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"{'SAMPLE DATA ' if data.sample else ''}{data.month} {data.client}: {data.status}. {data.headline}.")
    for p in paths:
        print(f"wrote {p}")
    if "pdf" in formats:
        print(f"PDF engine: {R.pdf_engine()}")
    return EXIT_OK


def cmd_report_schedule(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import security_report as R
    from sentinel.monthly import MONTH_RE

    db = _open(cfg)
    if args.month and not MONTH_RE.match(args.month):
        print("error: --month must be YYYY-MM", file=sys.stderr)
        return EXIT_ERROR
    if args.run_now:
        res = R.maybe_monthly(cfg, db, force=args.force, month=args.month)
        if res is not None and res.get("status") == "queued":  # wait (bounded) for the email to go out
            from sentinel.alerts.engine import AlertEngine

            AlertEngine(cfg, db).flush()
            d = db.query_one("SELECT status, error FROM alert_deliveries WHERE kind='report' ORDER BY id DESC LIMIT 1")
            if d:
                res.update(status=d["status"], message=d["error"] or res.get("message", ""))
                db.set_setting(R.SENT_KEY, json.dumps(res))
        if res is None:
            print("nothing to do: last month's report was already handled (use --force to redo it)")
        else:
            print(f"{res['month']}: {res['status']}" + (f" ({res.get('message')})" if res.get("message") else ""))
            for f in res.get("files", []):
                print(f"wrote {cfg.reports_dir / f}")
        return EXIT_OK if res is None or res["status"] != "failed" else EXIT_ERROR
    st = R.schedule_state(cfg, db)
    print(f"monthly report: {'on' if st['enabled'] else 'OFF ([reports] monthly = false)'}")
    print(f"email the PDF:  {'on' if st['email'] else 'off ([reports] email_monthly = false)'}"
          + (f", {len(st['recipients'])} recipient(s)" if st["email"] else ""))
    print(f"next run:       {st['next_run']} (report for {st['next_month']}), by the scheduler service"
          " (sentinel schedule daemon / service install --scheduler)")
    last = st["last"]
    if last:
        print(f"last run:       {last.get('month')}: {last.get('status')} at {last.get('at')}"
              + (f", attempt {last['attempts']}" if last.get("attempts") else "")
              + (f" ({last['message']})" if last.get("message") else ""))
    else:
        print("last run:       never")
    return EXIT_OK


def cmd_service_install(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.service import ServiceError, install

    cfg.ensure_dirs()
    try:
        plan = _service_plan(cfg, args)
    except ServiceError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"{plan.platform} service ({plan.scope}):")
    for path, content in plan.files.items():
        print(f"  file    {path}")
        if args.dry_run:
            text = content.decode("utf-16" if plan.platform == "windows" else "utf-8")
            print("    " + text.replace("\r\n", "\n").replace("\n", "\n    "))
    for cmd in plan.install_commands:
        print(f"  run     {' '.join(cmd)}")
    for note in plan.notes:
        print(f"  note    {note}")
    if args.dry_run:
        print("(dry run: nothing written)")
        return EXIT_OK
    try:
        install(plan)
    except (ServiceError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    if plan.kind == "files" and not (getattr(args, "watch", None) or cfg.realtime.paths):
        print("warning: no [realtime] paths in the config and no --watch: the file watcher will exit at start",
              file=sys.stderr)
    print("Installed. Check it with: sentinel service status (wait one heartbeat interval)")
    return EXIT_OK


def cmd_service_uninstall(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.service import ServiceError, uninstall

    try:
        plan = _service_plan(cfg, args)
        uninstall(plan)
    except (ServiceError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Removed {plan.platform} service ({plan.scope}).")
    return EXIT_OK


# ---- vault key -----------------------------------------------------------
def cmd_key_status(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import keystore

    backend = keystore.keyring_backend()
    print(f"OS keychain: {type(backend).__name__ if backend else 'not available'}")
    try:
        info = keystore.find_key(cfg)
    except keystore.KeyUnavailable as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    if info is None:
        print("no quarantine key configured (one is created in the OS keychain on first quarantine;"
              f" without a keychain set {keystore.ENV_QUARANTINE_KEY})")
        return EXIT_ERROR
    print(f"key source: {info.source}  fingerprint: {keystore.fingerprint(info.key)}")
    if info.warning:
        print(f"WARNING: {info.warning}")
    stored = _open(cfg).get_setting(keystore.FINGERPRINT_SETTING)
    if stored and stored != keystore.fingerprint(info.key):
        print(f"error: wrong key: the vault was created with key {stored}", file=sys.stderr)
        return EXIT_ERROR
    return EXIT_OK


def cmd_key_generate(cfg: Config, args: argparse.Namespace) -> int:
    from cryptography.fernet import Fernet

    from sentinel import keystore

    if args.store:
        try:
            if keystore.find_key(cfg) is not None:
                print("error: a quarantine key already exists; refusing to replace it "
                      "(items in the vault would become unrecoverable)", file=sys.stderr)
                return EXIT_ERROR
            if not keystore.keyring_available():
                print("error: no OS keychain available", file=sys.stderr)
                return EXIT_ERROR
            info = keystore.get_key(cfg)
        except keystore.KeyUnavailable as exc:
            print(f"error: {exc}", file=sys.stderr)
            return EXIT_ERROR
        print(f"Stored a new key in the OS keychain (fingerprint {keystore.fingerprint(info.key)}).")
        return EXIT_OK
    print(f"# New quarantine key. Set it as {keystore.ENV_QUARANTINE_KEY} and keep an offline backup:")
    print(Fernet.generate_key().decode())
    return EXIT_OK


def cmd_key_install_service(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import keystore

    try:
        info = keystore.find_key(cfg)
        if info is None:
            print(f"error: no key to install: set {keystore.ENV_QUARANTINE_KEY} (or store one in the keychain) first",
                  file=sys.stderr)
            return EXIT_ERROR
        path = keystore.write_service_key(info.key)
    except keystore.KeyUnavailable as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"The services will use the key from {info.source} (fingerprint {keystore.fingerprint(info.key)}), "
          f"stored for them in {path} (root / Administrators only). Restart them: sentinel service install")
    return EXIT_OK


def cmd_key_migrate(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import keystore

    try:
        fp = keystore.migrate_legacy(cfg)
    except keystore.KeyUnavailable as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Moved the vault key into the OS keychain (fingerprint {fp}) and deleted "
          f"{keystore.legacy_key_path(cfg)}.")
    return EXIT_OK


# ---- intel ---------------------------------------------------------------
def cmd_intel_lookup(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.intel import IntelError, analyze, get_provider

    try:
        provider = get_provider(cfg, args.provider)
        if args.upload and provider.name != "mock":
            print(f"WARNING: uploading file contents to {provider.name}.", file=sys.stderr)
        result, report = analyze(cfg, _open(cfg), args.target, upload=args.upload, provider=provider)
    except IntelError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    if result.verdict == "error":
        print(f"error: {result.message}", file=sys.stderr)
        print(f"  report: {report}", file=sys.stderr)
        return EXIT_ERROR
    det = "-" if result.malicious is None else f"{result.malicious}/{result.total}"
    print(f"{result.sha256}  provider={result.provider}  verdict={result.verdict}  detections={det}"
          f"  uploaded={'yes' if result.uploaded else 'no'}")
    if result.message:
        print(f"  {result.message}")
    print(f"  report: {report}")
    return EXIT_OK


# ---- dashboard -----------------------------------------------------------
def _prompt_password() -> str | None:
    import getpass

    from sentinel.dashboard.auth import MIN_PASSWORD_LENGTH

    for _ in range(3):
        first = getpass.getpass(f"New dashboard password (min {MIN_PASSWORD_LENGTH} chars): ")
        if len(first) < MIN_PASSWORD_LENGTH:
            print(f"Too short: use at least {MIN_PASSWORD_LENGTH} characters.", file=sys.stderr)
            continue
        if getpass.getpass("Repeat it: ") != first:
            print("Passwords do not match.", file=sys.stderr)
            continue
        return first
    return None


# ---- fleet ---------------------------------------------------------------
def cmd_fleet_checkin(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import fleet as F

    db = _open(cfg)
    if args.print:
        payload = F.build_payload(cfg, db)
        print(json.dumps({"client_id": F.client_id(cfg), "machine": F.machine_name(cfg), "url": cfg.fleet.url,
                          "payload": payload}, indent=2))
        return EXIT_OK
    res = F.checkin(cfg, db, force=args.force)
    print(("check-in sent: " if res.ok else "check-in NOT sent: ") + res.message)
    return EXIT_OK if res.ok else EXIT_ERROR


def cmd_fleet_new_secret(cfg: Config, args: argparse.Namespace) -> int:
    import secrets as _secrets

    from sentinel import fleet as F

    value = _secrets.token_urlsafe(48)
    cid = F.client_id(cfg)
    print("New fleet secret (shown once, not saved anywhere):")
    print(f"  {value}")
    print(f"On this client's machines set {F.ENV_SECRET} to it; on the fleet server set "
          f"{F.server_secret_env(cid)} to the same value.")
    return EXIT_OK


def cmd_fleet_server(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import fleet_server as FS
    from sentinel.dashboard import auth

    db = FS.fleet_db(cfg)
    if args.set_password or not auth.has_password(db):
        if not sys.stdin.isatty():
            print("error: no fleet password set; run 'sentinel fleet-server --set-password' in a terminal",
                  file=sys.stderr)
            return EXIT_ERROR
        password = _prompt_password()
        if password is None:
            print("error: password not set", file=sys.stderr)
            return EXIT_ERROR
        auth.set_password(db, password)
        print("Fleet password saved.")
        if args.set_password:
            return EXIT_OK
    import threading as _threading

    import uvicorn

    from sentinel.alerts.engine import AlertEngine

    fs = cfg.fleet_server
    stop = _threading.Event()
    _threading.Thread(target=FS.sweep_forever, args=(cfg, cfg.data_dir / "fleet.db", lambda d: AlertEngine(cfg, d),
                                                     stop), name="fleet-stale", daemon=True).start()
    app = FS.create_fleet_app(cfg, db, engine=AlertEngine(cfg, db))
    scheme = "https" if fs.tls_certfile else "http"
    print(f"Gleyde Sentinel fleet server on {scheme}://{fs.host}:{args.port or fs.port}")
    try:
        uvicorn.run(app, host=fs.host, port=args.port or fs.port, log_level="warning", proxy_headers=False,
                    server_header=False, ssl_certfile=fs.tls_certfile or None, ssl_keyfile=fs.tls_keyfile or None,
                    limit_concurrency=64, timeout_keep_alive=5)
    finally:
        stop.set()
    return EXIT_OK


def cmd_dashboard(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.dashboard import auth

    db = _open(cfg)
    if args.set_password or not auth.has_password(db):
        if not sys.stdin.isatty():
            print("error: no dashboard password set; run 'sentinel dashboard --set-password' in a terminal",
                  file=sys.stderr)
            return EXIT_ERROR
        if not args.set_password:
            print("First run: choose a password for the dashboard (stored as an argon2 hash).")
        password = _prompt_password()
        if password is None:
            print("error: password not set", file=sys.stderr)
            return EXIT_ERROR
        auth.set_password(db, password)
        print("Password saved. Existing dashboard sessions were signed out.")
        if args.set_password:
            return EXIT_OK

    import uvicorn

    from sentinel.dashboard.app import create_app

    host = "127.0.0.1"  # never anything else
    port = args.port or cfg.dashboard.port
    print(f"Gleyde Sentinel dashboard on http://{host}:{port}")
    uvicorn.run(create_app(cfg, db), host=host, port=port, log_level="warning",
                proxy_headers=False, server_header=False)
    return EXIT_OK


# ---- parser --------------------------------------------------------------
def _stamp() -> str:
    import time as _time

    return _time.strftime("%Y%m%d-%H%M%S")


def cmd_purge(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import retention

    counts = retention.purge(cfg, _open(cfg), dry_run=args.dry_run, actor="cli")
    verb = "would remove" if args.dry_run else "removed"
    print(f"Retention ({verb}): " + ", ".join(f"{k} {v}" for k, v in counts.items()))
    if not args.dry_run:
        print("Recorded in the audit log.")
    return EXIT_OK


def _restart_on(cfg: Config, exe: Path | None) -> int:
    """Restart the installed services on the release the 'current' pointer now names."""
    import subprocess  # nosec B404 - runs the verified release's own executable with a fixed argv

    if exe is None:
        print("Restart the services to run it: sentinel service reinstall")
        return EXIT_OK
    cmd = [str(exe)] + (["--config", str(cfg.source_path)] if cfg.source_path else []) + ["service", "reinstall"]
    r = subprocess.run(cmd, env={**os.environ, "GLEYDE_NO_DISPATCH": "1"}, check=False,  # nosec B603
                       capture_output=True, text=True, timeout=600)
    print((r.stdout + r.stderr).strip())
    if r.returncode:
        print(f"error: the services were not all restarted; run: {exe} service reinstall", file=sys.stderr)
        return EXIT_ERROR  # the release is switched, but protection is down: a script must see that
    return EXIT_OK


def cmd_update(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import update as U

    try:
        if args.action == "check":
            r = U.check(cfg)
            if args.json:
                print(json.dumps(r.as_dict(), indent=2))
            else:
                print(r.message)
            return EXIT_OK
        if args.action == "apply":
            if not args.yes:
                print("This downloads, verifies and unpacks the new release next to the current one, then "
                      "switches the 'current' pointer. Re-run with --yes to go ahead.")
                return EXIT_ERROR
            res = U.apply(cfg, db=_open(cfg), actor="cli")
            print(f"Installed {res.version} in {res.path} (previous: {res.previous or 'none'}); "
                  "'sentinel update rollback' switches back.")
            return _restart_on(cfg, U.release_exe(cfg))
        prev = U.rollback(cfg, db=_open(cfg), actor="cli")
        print(f"Rolled back to {prev}.")
        return _restart_on(cfg, U.release_exe(cfg))
    except U.UpdateError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR


def cmd_backup(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import backup as B

    try:
        pw = B.passphrase_from_env()
        if args.action == "create":
            out = Path(args.out) if args.out else cfg.data_dir / "backups" / (
                f"sentinel-backup-{_stamp()}.gsbak")
            m = B.create(cfg, _open(cfg), out, pw, with_vault=args.with_vault)
            print(f"Backup written: {out} ({len(m['files'])} files, encrypted).")
            print("Not included: the quarantine (vault) key. Keep it separately, offline.")
            return EXIT_OK
        if args.action == "verify":
            r = B.verify(Path(args.file), pw)
            if args.json:
                print(json.dumps(r, indent=2))
            else:
                print(("OK" if r["ok"] else "FAILED") + f": backup of {r['host']} at {r['created_at']}"
                      f" (Sentinel {r['version']}), {len(r['files'])} files, audit chain "
                      f"{'intact' if r['audit'].get('ok') else 'NOT intact'} ({r['audit'].get('entries', 0)} entries)")
                for p in r["problems"]:
                    print(f"  - {p}")
            return EXIT_OK if r["ok"] else EXIT_ERROR
        r = B.restore(cfg, Path(args.file), pw, force=args.force,
                      config_to=Path(args.config_to) if args.config_to else None)
        print(f"Restored {len(r['written'])} file(s). The previous files are in {r['moved_aside']}.")
        if r["vault_files_missing"]:
            print(f"warning: {len(r['vault_files_missing'])} quarantined file(s) are not in the vault folder "
                  "(the backup was made without --with-vault): they cannot be restored until those vault files "
                  "are copied back.")
        print("Next: sentinel doctor")
        return EXIT_OK
    except B.BackupError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR


# ---- Phase 3C: audit log, config integrity, user accounts ------------------------------------------
def cmd_audit_verify(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import audit

    db = _open(cfg)
    v = audit.verify(db)
    if getattr(args, "anchor", None):
        from sentinel import audit_anchor

        a_ok, a_msg = audit_anchor.check(db, args.anchor)
        if not a_ok:
            v.ok = False
            v.problems.append(f"anchor: {a_msg}")
        elif not args.json:
            print(f"Anchor OK: {a_msg}")
    if args.json:
        print(json.dumps(v.as_dict(), indent=2))
    elif v.ok:
        print(f"Audit log OK: {v.entries} entries, chain intact" + (f", head #{v.head_id} {v.head_hash[:16]}"
                                                                    if v.entries else ""))
    else:
        print(_red("AUDIT LOG BROKEN", sys.stdout))
        for p in v.problems:
            print(f"  - {p}")
    return EXIT_OK if v.ok else EXIT_ERROR


def cmd_audit_anchor(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import audit_anchor

    db = _open(cfg)
    if not args.send:
        h = audit_anchor.head(db)
        subject, body = audit_anchor.message(cfg, h)
        print(body)
        if not cfg.audit.anchor_to:
            print("\n(set [audit] anchor_to to have it emailed weekly by the scheduler; --send emails it now)")
        return EXIT_OK if h["ok"] else EXIT_ERROR
    from sentinel.alerts.transports import build_transports

    r = audit_anchor.send(cfg, db, transports=build_transports(cfg))
    if not r["sent"]:
        print(f"error: {r['error']}", file=sys.stderr)
        return EXIT_ERROR
    print(f"Anchor for entry #{r['head']['head_id']} sent to {len(cfg.audit.anchor_to)} address(es).")
    return EXIT_OK


def cmd_audit_list(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import audit

    rows = audit.recent(_open(cfg), args.limit)
    if args.json:
        print(json.dumps(rows, indent=2))
        return EXIT_OK
    for r in rows:
        print(f"#{r['id']:<6} {r['ts']}  {r['event']:<18} {r['actor']:<12} {r['detail'][:120]}")
    return EXIT_OK


def cmd_config_check(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import config_integrity as CI

    st = CI.check(cfg, _open(cfg))
    print(f"{st.status.upper()}: {st.detail}")
    return EXIT_OK if st.status in (CI.OK, CI.NO_FILE, CI.UNSET) else EXIT_ERROR


def cmd_config_accept(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel import config_integrity as CI

    st = CI.accept(cfg, _open(cfg), actor="cli", reason=args.reason or "accepted by the operator")
    print(f"{st.status.upper()}: {st.detail}")
    return EXIT_OK if st.status in (CI.OK, CI.NO_FILE) else EXIT_ERROR


def _users_db(cfg: Config, args: argparse.Namespace) -> Database:
    if args.fleet:
        from sentinel import fleet_server as FS

        return FS.fleet_db(cfg)
    return _open(cfg)


def _new_password(args: argparse.Namespace) -> str | None:
    if getattr(args, "password_env", None):
        value = os.environ.get(args.password_env)
        if not value:
            print(f"error: environment variable {args.password_env} is empty or not set", file=sys.stderr)
        return value or None
    if not sys.stdin.isatty():
        print("error: no terminal: use --password-env VAR to read the password from an environment variable",
              file=sys.stderr)
        return None
    return _prompt_password()


def cmd_users(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.dashboard import auth

    db = _users_db(cfg, args)
    try:
        if args.action == "list":
            for u in auth.list_users(db):
                print(f"{u['username']:<20} {u['role']:<9} two-factor: {'on' if u['totp_enabled'] else 'off':<4}"
                      f" recovery codes left: {auth.recovery_codes_left(db, u['username'])}")
            return EXIT_OK
        if args.action == "add":
            pw = _new_password(args)
            if pw is None:
                return EXIT_ERROR
            auth.add_user(db, args.name, pw, args.role)
            print(f"User {args.name} added ({args.role}).")
        elif args.action == "remove":
            auth.remove_user(db, args.name)
            print(f"User {args.name} removed.")
        elif args.action == "passwd":
            pw = _new_password(args)
            if pw is None:
                return EXIT_ERROR
            auth.set_user_password(db, args.name, pw)
            print(f"Password changed for {args.name}; their sessions were signed out.")
        elif args.action == "role":
            auth.set_role(db, args.name, args.role)
            print(f"{args.name} is now {args.role}.")
        elif args.action == "totp":
            secret, uri = auth.totp_begin(db, args.name)
            print("Add this account to an authenticator app (scan the URI as a QR code, or type the key):")
            print(f"  key: {secret}")
            print(f"  uri: {uri}")
            code = args.code
            if code is None:
                if not sys.stdin.isatty():
                    print(f"Then confirm with: sentinel users totp-confirm {args.name} CODE")
                    return EXIT_OK
                code = input("Code shown by the app: ")
            return _totp_finish(db, args.name, code)
        elif args.action == "totp-confirm":
            return _totp_finish(db, args.name, args.code)
        elif args.action == "totp-off":
            auth.totp_disable(db, args.name)
            print(f"Two-factor login switched off for {args.name}.")
    except (auth.UserError, auth.PasswordPolicyError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    return EXIT_OK


def _totp_finish(db: Database, name: str, code: str) -> int:
    from sentinel.dashboard import auth

    codes = auth.totp_confirm(db, name, code)
    print(f"Two-factor login is ON for {name}.")
    print("Recovery codes (each works ONCE; shown only now, stored only as hashes). Keep them offline:")
    for c in codes:
        print(f"  {c}")
    return EXIT_OK


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="sentinel", description="Gleyde Sentinel: defensive security agent")
    p.add_argument("--config", help="path to sentinel.toml (default: ./sentinel.toml or $GLEYDE_SENTINEL_CONFIG)")
    p.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    sub = p.add_subparsers(dest="command", required=True)

    s = sub.add_parser("scan", help="scan a file or directory")
    s.add_argument("path")
    s.add_argument("--no-quarantine", action="store_true", help="dry run: report only, move nothing")
    s.add_argument("--json", action="store_true", help="machine-readable output")
    s.set_defaults(func=cmd_scan)

    r = sub.add_parser("rules", help="YARA rules (optional: pip install 'gleyde-sentinel[yara]')")
    rs = r.add_subparsers(dest="action", required=True)
    rl = rs.add_parser("list", help="show loaded rule files and errors")
    rl.set_defaults(func=cmd_rules_list)
    ru = rs.add_parser("update", help="replace the local ruleset (validated before install)")
    ru.add_argument("--from", dest="source", required=True,
                    help="rules directory, .yar/.yara file, .zip, or https:// URL")
    ru.set_defaults(func=cmd_rules_update)
    rsy = rs.add_parser("sync", help="fetch pinned community rulesets into STAGING (never activated directly)")
    rsy.add_argument("--source", action="append", help="only this source (repeatable); default: [rules] sources")
    rsy.add_argument("--update", action="store_true",
                     help="move pins to each source's latest commit and re-check its licence")
    rsy.add_argument("--verbose", action="store_true")
    rsy.set_defaults(func=cmd_rules_sync)
    rfp = rs.add_parser("fpcheck", help="run staged rules over known-clean files; disable noisy rules")
    rfp.add_argument("--path", action="append", help="clean corpus root (repeatable); default: [rules] corpus_paths")
    rfp.add_argument("--workers", type=int, help="worker processes (default: CPU count, max 8)")
    rfp.add_argument("--starter", action="store_true",
                     help="check the bundled starter rules and the local rules folder instead of the staged set")
    rfp.add_argument("--verbose", action="store_true")
    rfp.set_defaults(func=cmd_rules_fpcheck)
    rs.add_parser("promote", help="activate the staged ruleset (only after a passing fpcheck)"
                  ).set_defaults(func=cmd_rules_promote)

    q = sub.add_parser("quarantine", help="manage the quarantine vault")
    qs = q.add_subparsers(dest="action", required=True)
    ql = qs.add_parser("list", help="list quarantined files")
    ql.add_argument("--all", action="store_true", help="include restored items")
    ql.add_argument("--json", action="store_true")
    ql.set_defaults(func=cmd_quarantine_list)
    qr = qs.add_parser("restore", help="decrypt and put a file back")
    qr.add_argument("id", type=int)
    qr.add_argument("--to", help="restore to this path instead of the original location")
    qr.add_argument("--force", action="store_true", help="overwrite even if the placeholder was changed")
    qr.set_defaults(func=cmd_quarantine_restore)

    c = sub.add_parser("canary", help="bait files that detect intruders")
    cs = c.add_subparsers(dest="action", required=True)
    from sentinel.canary.profiles import OFFICE_TYPES

    cd = cs.add_parser("deploy", help="create decoy files in one or more folders (default: the suggested ones)")
    cd.add_argument("directory", nargs="*")
    cd.add_argument("--office-type", choices=OFFICE_TYPES, help="names and contents to use (default: the config's)")
    cd.set_defaults(func=cmd_canary_deploy)
    cpl = cs.add_parser("plan", help="show which decoys would go where, without writing anything")
    cpl.add_argument("directory", nargs="*")
    cpl.add_argument("--office-type", choices=OFFICE_TYPES)
    cpl.set_defaults(func=cmd_canary_plan)
    cw = cs.add_parser("watch", help="monitor deployed canaries silently (Ctrl-C to stop)")
    cw.add_argument("--verbose", action="store_true", help="print a startup line to stderr")
    cw.set_defaults(func=cmd_canary_watch)
    cst = cs.add_parser("status", help="is the watcher alive? (exit 4 = WATCHER DOWN)")
    cst.set_defaults(func=cmd_canary_status)

    sv = sub.add_parser("service", help="run the canary watcher as a background service")
    svs = sv.add_subparsers(dest="action", required=True)
    for name, func, helptext in (("install", cmd_service_install, "install and start the service"),
                                 ("uninstall", cmd_service_uninstall, "stop and remove the service"),
                                 ("status", cmd_canary_status, "same as: sentinel canary status")):
        sp = svs.add_parser(name, help=helptext)
        scope = sp.add_mutually_exclusive_group()
        scope.add_argument("--system", action="store_true", help="system-wide (needs root/admin)")
        scope.add_argument("--user", action="store_true", help="current user only")
        if name == "install":
            sp.add_argument("--dry-run", action="store_true", help="show what would be installed")
        if name in ("install", "uninstall"):
            sp.add_argument("--file-watcher", action="store_true",
                            help="the real-time scanning service (watch-files) instead of the canary watcher")
            sp.add_argument("--watch", action="append", metavar="DIR",
                            help="with --file-watcher: directory to watch (default: [realtime] paths)")
            sp.add_argument("--scheduler", action="store_true",
                            help="the scheduled-scan and alert service (schedule daemon) instead of the canary watcher")
        sp.set_defaults(func=func)
    sr = svs.add_parser("reinstall", help="stop and re-create the installed services with this executable "
                        "(after an upgrade, update apply or rollback)")
    srs = sr.add_mutually_exclusive_group()
    srs.add_argument("--system", action="store_true", help="system-wide (needs root/admin)")
    srs.add_argument("--user", action="store_true", help="current user only")
    sr.add_argument("--configured", action="store_true",
                    help="also install the services the config calls for (canary, scheduler, and the file "
                         "watcher when [realtime] paths are set)")
    sr.set_defaults(func=cmd_service_reinstall)

    stp = sub.add_parser("status", help="watchers, quarantine key, alerts (exit 4 = a watcher is down)")
    stp.add_argument("--json", action="store_true", help="machine-readable: watchers, last scan, open alerts, "
                     "key state, ruleset")
    stp.set_defaults(func=cmd_status)

    wp = sub.add_parser("web", help="website and email-domain monitor (uptime, certificate, headers, SPF/DKIM/DMARC)")
    wps = wp.add_subparsers(dest="action", required=True)
    for name, hlp in (("add", "start monitoring a domain you own or manage"), ("remove", "stop monitoring a domain")):
        x = wps.add_parser(name, help=hlp)
        x.add_argument("domain")
        x.set_defaults(func=cmd_web)
    x = wps.add_parser("list", help="monitored domains and their last results")
    x.add_argument("--json", action="store_true")
    x.set_defaults(func=cmd_web)
    x = wps.add_parser("check", help="check now (all domains, or one), including certificate and DNS")
    x.add_argument("domain", nargs="?")
    x.add_argument("--json", action="store_true")
    x.set_defaults(func=cmd_web)

    su = sub.add_parser("setup", help="guided first run: config, schedules, decoys, key, alerts, services")
    su.add_argument("--non-interactive", action="store_true", help="no questions: read --answers FILE")
    su.add_argument("--answers", metavar="FILE", help="TOML file with a [setup] table (scripted installs)")
    su.add_argument("--force", action="store_true", help="replace an existing config (a .bak copy is kept)")
    su.add_argument("--no-services", action="store_true", help="do not install the background services")
    su.add_argument("--no-alert-test", action="store_true", help="do not send a test alert")
    su.set_defaults(func=cmd_setup, no_load=True)

    dr = sub.add_parser("doctor", help="check the install: PASS / WARN / FAIL with the fix for each")
    dr.add_argument("--json", action="store_true", help="machine-readable (for fleet use)")
    dr.set_defaults(func=cmd_doctor, no_load=True)

    ev = sub.add_parser("eval", help="score detection on generated synthetic samples (not a real-world rate)")
    ev.add_argument("--seed", type=int, default=3141, help="corpus seed (default 3141, the baseline's)")
    ev.add_argument("--json", action="store_true", help="every sample and every count as JSON")
    ev.add_argument("--report", metavar="FILE", help="write the Markdown report (e.g. EVAL_REPORT.md)")
    ev.add_argument("--check-baseline", action="store_true", help="exit 1 if detection fell or false positives "
                    "rose against sentinel/data/eval_baseline.json")
    ev.add_argument("--write-baseline", action="store_true", help=argparse.SUPPRESS)
    ev.set_defaults(func=cmd_eval)

    sc = sub.add_parser("schedule", help="scheduled scans (run by: sentinel schedule daemon / service --scheduler)")
    scs = sc.add_subparsers(dest="action", required=True)
    sa = scs.add_parser("add", help="add a scheduled scan")
    sa.add_argument("name")
    sa.add_argument("target", help="file or directory to scan")
    sa.add_argument("--profile", choices=["quick", "full"], default="quick",
                    help="quick: no archive inspection, big files skipped; full: same as sentinel scan")
    when = sa.add_mutually_exclusive_group(required=True)
    when.add_argument("--daily", metavar="HH:MM[,HH:MM]", help="every day at these local times")
    when.add_argument("--weekly", metavar="DAYS@HH:MM", help="e.g. mon,thu@02:30")
    when.add_argument("--cron", metavar="EXPR", help='5-field cron, local time, e.g. "30 2 * * 1-5"')
    when.add_argument("--every", metavar="N[m|h|d]", help="simple interval, e.g. 6h (minimum 5m)")
    sa.set_defaults(func=cmd_schedule_add)
    sl = scs.add_parser("list", help="schedules, next run, last result")
    sl.add_argument("--json", action="store_true")
    sl.set_defaults(func=cmd_schedule_list)
    sr = scs.add_parser("remove", help="delete a schedule (history is kept)")
    sr.add_argument("name")
    sr.set_defaults(func=cmd_schedule_remove)
    sn = scs.add_parser("run-now", help="run a schedule now, in the foreground")
    sn.add_argument("name")
    sn.add_argument("--verbose", action="store_true")
    sn.set_defaults(func=cmd_schedule_run_now)
    sh = scs.add_parser("runs", help="run history")
    sh.add_argument("name", nargs="?")
    sh.add_argument("--limit", type=int, default=20)
    sh.add_argument("--json", action="store_true")
    sh.set_defaults(func=cmd_schedule_runs)
    sd = scs.add_parser("daemon", help="run due schedules forever (what the scheduler service runs)")
    sd.add_argument("--verbose", action="store_true")
    sd.set_defaults(func=cmd_schedule_daemon)

    sk = sub.add_parser("soak", help="field soak on a real office PC: start, label alerts, crash-test, report")
    sks = sk.add_subparsers(dest="action", required=True)
    s1 = sks.add_parser("start", help="start recording samples (needs the scheduler service)")
    s1.add_argument("--label", default="", help="a name for this machine in the report, e.g. 'front desk PC'")
    s1.add_argument("--days", type=int, default=14)
    s1.add_argument("--interval", type=int, default=300, help="seconds between samples (60-3600)")
    sks.add_parser("stop", help="stop recording")
    s3 = sks.add_parser("sample", help="take one sample now")
    s3.add_argument("--json", action="store_true")
    s4 = sks.add_parser("label", help="mark an alert as a real problem or a false alarm")
    s4.add_argument("alert_id", type=int)
    s4.add_argument("verdict", choices=["real", "false"])
    s4.add_argument("--note", default="")
    s5 = sks.add_parser("note", help="write a note into the soak log (e.g. 'Windows update installed')")
    s5.add_argument("text", nargs="+")
    s6 = sks.add_parser("crash-test", help="kill a service on purpose and time how fast it comes back")
    s6.add_argument("--service", default="canary-watcher", choices=["canary-watcher", "file-watcher", "scheduler"])
    s6.add_argument("--wait", type=float, default=240)
    s6.add_argument("--yes", action="store_true")
    sks.add_parser("status", help="progress and checks so far")
    s8 = sks.add_parser("report", help="write the results report (markdown + JSON)")
    s8.add_argument("--out", default="", help="folder (default: <data_dir>/soak)")
    for p_ in sks.choices.values():
        p_.set_defaults(func=cmd_soak)

    pf = sub.add_parser("proof", help="Proof Report: signed monthly records of how this machine was monitored")
    pfs = pf.add_subparsers(dest="action", required=True)
    pk = pfs.add_parser("key", help="the report-signing key (administrator)")
    pks = pk.add_subparsers(dest="key_action", required=True)
    pks.add_parser("generate", help="make this machine's report key")
    pks.add_parser("show", help="fingerprint and public key")
    pks.add_parser("rotate", help="replace the key (the old key signs the change)")
    pkb = pks.add_parser("backup", help="write a passphrase-encrypted copy")
    pkb.add_argument("--out", required=True)
    pkr = pks.add_parser("restore", help="put a backed-up key back")
    pkr.add_argument("src")
    pfs.add_parser("record", help="write today's coverage record now")
    pfs.add_parser("status", help="coverage records and key state")
    pg = pfs.add_parser("generate", help="the month's report (PDF + signed JSON)")
    pg.add_argument("--month", required=True, help="YYYY-MM")
    pg.add_argument("--internal", action="store_true", help="include names and paths (for Gleyde only)")
    pg.add_argument("--out", default="")
    pv = pfs.add_parser("verify", help="check a report offline (any computer)")
    pv.add_argument("report", help="the .json (or the .pdf next to it)")
    pv.add_argument("--trust", action="append", default=[], help="key fingerprint you trust (repeatable)")
    pv.add_argument("--previous", default="", help="last month's report: check this one continues from it")
    pv.add_argument("--json", action="store_true")
    pb = pfs.add_parser("bundle", help="combine several machines' reports for one month")
    pb.add_argument("reports", nargs="+")
    pb.add_argument("--out", default="")
    pa = pfs.add_parser("anchor", help="email the report code to the owner and write an RFC 3161 request")
    pa.add_argument("report")
    for p_ in pfs.choices.values():
        p_.set_defaults(func=cmd_proof)
    for p_ in pks.choices.values():
        p_.set_defaults(func=cmd_proof)
    pv.set_defaults(no_load=True)  # verifying needs no config, no database and no key from this machine

    rsp = sub.add_parser("response", help="automatic response to decoy trips: status, undo network isolation")
    rss = rsp.add_subparsers(dest="action", required=True)
    rst = rss.add_parser("status", help="settings and recent incidents")
    rst.add_argument("--last", type=int, default=10)
    rst.add_argument("--json", action="store_true")
    rst.set_defaults(func=cmd_response_status)
    rrn = rss.add_parser("restore-network", help="remove Sentinel's network isolation (run as administrator)")
    rrn.add_argument("--actor", default="", help="who is restoring (for the audit log)")
    rrn.set_defaults(func=cmd_response_restore)

    al = sub.add_parser("alerts", help="alerts: list, check now, test delivery, send the digest")
    als = al.add_subparsers(dest="action", required=True)
    all_ = als.add_parser("list", help="recent alerts and how they were delivered")
    all_.add_argument("--severity", choices=["critical", "high", "medium", "info"])
    all_.add_argument("--limit", type=int, default=50)
    all_.add_argument("--json", action="store_true")
    all_.set_defaults(func=cmd_alerts_list)
    als.add_parser("check", help="run the alert sources once now (the scheduler does this every 30 s)"
                   ).set_defaults(func=cmd_alerts_check)
    alt = als.add_parser("test", help="send a test alert through the configured channels")
    alt.add_argument("--channel", action="append", choices=["email", "sms"])
    alt.set_defaults(func=cmd_alerts_test)
    ats = als.add_parser("test-send", help="send a REAL test email/SMS to the configured recipients now and show "
                                           "what the provider answered (not in dry-run)")
    ats.add_argument("--channel", action="append", choices=["email", "sms"], help="default: every real channel")
    ats.add_argument("--wait", type=float, default=20.0, metavar="SECONDS",
                     help="SMS: ask Twilio for the delivery status for up to this long (0: don't)")
    ats.add_argument("--force", action="store_true", help="send even if a test went out in the last minute")
    ats.add_argument("--json", action="store_true")
    ats.set_defaults(func=cmd_alerts_test_send)
    acf = als.add_parser("confirm", help="record that a person received a test message (the code in it)")
    acf.add_argument("code", metavar="CODE", help="e.g. GS-7K2Q9M")
    acf.set_defaults(func=cmd_alerts_confirm)
    ack = als.add_parser("ack", help="acknowledge alerts (they stop counting as open; they reopen if it happens again)")
    ack.add_argument("ids", nargs="*", type=int, metavar="ID")
    ack.add_argument("--all-open", action="store_true", help="every open (unacknowledged) alert")
    ack.set_defaults(func=cmd_alerts_ack)
    als.add_parser("digest", help="send the digest now (whatever is waiting for it)").set_defaults(
        func=cmd_alerts_digest)
    als.add_parser("install-credentials",
                   help="give the background services the alert credentials now in your environment "
                        "(root/Administrator; stored readable by root/Administrators only)"
                   ).set_defaults(func=cmd_alerts_install_credentials)

    rp = sub.add_parser("report", help="reports (local files; emailed only if [reports] email_monthly)")
    rps = rp.add_subparsers(dest="action", required=True)
    rpm = rps.add_parser("monthly", help="monthly security report (default: last month)")
    rpm.add_argument("--month", metavar="YYYY-MM")
    rpm.add_argument("--current", action="store_true", help="this month so far")
    rpm.add_argument("--format", choices=["html", "pdf", "both"], default="both")
    rpm.add_argument("--out", metavar="DIR", help="default: <data_dir>/reports")
    rpm.set_defaults(func=cmd_report_monthly)
    rpg = rps.add_parser("generate", help="client-facing monthly security report (PDF + HTML)")
    rpg.add_argument("--month", metavar="YYYY-MM", required=True)
    rpg.add_argument("--client", metavar="NAME", help="client name on the report (default: [client] name)")
    rpg.add_argument("--sample", action="store_true", help="made-up preview data, watermarked SAMPLE DATA")
    rpg.add_argument("--format", choices=["html", "pdf", "both"], default="both")
    rpg.add_argument("--out", metavar="DIR", help="default: <data_dir>/reports")
    rpg.set_defaults(func=cmd_report_generate)
    rpsch = rps.add_parser("schedule", help="the monthly report schedule: status, or --run-now")
    rpsch.add_argument("--run-now", action="store_true", help="do what the scheduler does on the 1st, now")
    rpsch.add_argument("--force", action="store_true", help="with --run-now: redo it even if already done")
    rpsch.add_argument("--month", metavar="YYYY-MM", help="with --run-now: this month instead of last month")
    rpsch.set_defaults(func=cmd_report_schedule)

    wf = sub.add_parser("watch-files", help="real-time scanning of directories (Ctrl-C to stop)")
    wf.add_argument("paths", nargs="*", help="directories to watch (default: [realtime] paths)")
    wf.add_argument("--no-quarantine", action="store_true", help="flag only, never quarantine")
    wf.add_argument("--verbose", action="store_true", help="print a startup line and flagged files to stderr")
    wf.set_defaults(func=cmd_watch_files)

    k = sub.add_parser("key", help="quarantine vault key (OS keychain or $GLEYDE_QUARANTINE_KEY)")
    ks = k.add_subparsers(dest="action", required=True)
    ks.add_parser("status", help="where the key comes from").set_defaults(func=cmd_key_status)
    kg = ks.add_parser("generate", help="print a new key for the environment variable")
    kg.add_argument("--store", action="store_true", help="create it in the OS keychain instead of printing it")
    kg.set_defaults(func=cmd_key_generate)
    ks.add_parser("migrate", help="move a Phase-1 quarantine.key file into the OS keychain"
                  ).set_defaults(func=cmd_key_migrate)
    ks.add_parser("install-service", help="give the background services the current key (root/Administrator)"
                  ).set_defaults(func=cmd_key_install_service)

    i = sub.add_parser("intel", help="threat-intel lookups (hash only unless --upload)")
    isub = i.add_subparsers(dest="action", required=True)
    il = isub.add_parser("lookup", help="look up a SHA-256 or a file's hash")
    il.add_argument("target", help="SHA-256 or file path")
    il.add_argument("--upload", action="store_true", help="send the FILE ITSELF to the provider (off by default)")
    il.add_argument("--provider", choices=["auto", "mock", "virustotal", "anyrun"])
    il.set_defaults(func=cmd_intel_lookup)

    d = sub.add_parser("dashboard", help="serve the local web dashboard (127.0.0.1 only, login required)")
    d.add_argument("--port", type=int)
    d.add_argument("--set-password", action="store_true", help="set or change the dashboard password and exit")
    d.set_defaults(func=cmd_dashboard)

    fl = sub.add_parser("fleet", help="signed status check-ins to a fleet server (off by default)")
    fls = fl.add_subparsers(dest="action", required=True)
    fc = fls.add_parser("checkin", help="send one check-in now")
    fc.add_argument("--print", action="store_true", help="show exactly what would be sent, send nothing")
    fc.add_argument("--force", action="store_true", help="send even if [fleet] enabled is false")
    fc.set_defaults(func=cmd_fleet_checkin)
    fls.add_parser("new-secret", help="generate a per-client secret (shown once)").set_defaults(
        func=cmd_fleet_new_secret)

    fsv = sub.add_parser("fleet-server", help="receive check-ins and serve the Fleet page (login required)")
    fsv.add_argument("--port", type=int)
    fsv.add_argument("--set-password", action="store_true", help="set or change the fleet page password and exit")
    fsv.set_defaults(func=cmd_fleet_server)
    pg = sub.add_parser("purge", help="remove history older than [retention] now (the scheduler does it daily)")
    pg.add_argument("--dry-run", action="store_true", help="only count what would be removed")
    pg.set_defaults(func=cmd_purge)

    up = sub.add_parser("update", help="signed update manifests: check (report only), apply, rollback")
    ups = up.add_subparsers(dest="action", required=True)
    uc = ups.add_parser("check", help="fetch and verify the signed manifest; report only, never installs")
    uc.add_argument("--json", action="store_true")
    uc.set_defaults(func=cmd_update)
    ua = ups.add_parser("apply", help="verify again, install next to the current release, keep the previous one")
    ua.add_argument("--yes", action="store_true", help="confirm")
    ua.set_defaults(func=cmd_update)
    ups.add_parser("rollback", help="switch back to the previous release").set_defaults(func=cmd_update)

    bk = sub.add_parser("backup", help="encrypted backup of config, database and vault index "
                                       "(passphrase from $GLEYDE_BACKUP_PASSPHRASE)")
    bks = bk.add_subparsers(dest="action", required=True)
    bc = bks.add_parser("create", help="write an encrypted backup (the vault key is never included)")
    bc.add_argument("--out", help="file to write (default: data_dir/backups/...)")
    bc.add_argument("--with-vault", action="store_true", help="also include the (already encrypted) vault files")
    bc.set_defaults(func=cmd_backup)
    bv = bks.add_parser("verify", help="decrypt and check a backup without restoring it")
    bv.add_argument("file")
    bv.add_argument("--json", action="store_true")
    bv.set_defaults(func=cmd_backup)
    br = bks.add_parser("restore", help="restore a verified backup (current files are moved aside, not deleted)")
    br.add_argument("file")
    br.add_argument("--force", action="store_true", help="even if services look like they are running")
    br.add_argument("--config-to", help="where to write the restored config (default: the current config path)")
    br.set_defaults(func=cmd_backup)

    au = sub.add_parser("audit", help="tamper-evident audit log: verify the chain, list entries")
    aus = au.add_subparsers(dest="action", required=True)
    av = aus.add_parser("verify", help="check every entry (exit 1 if anything was edited, deleted or reordered)")
    av.add_argument("--json", action="store_true")
    av.add_argument("--anchor", metavar="ID:HASH", help="also check that entry ID still has the hash from an "
                    "anchor email (sentinel audit anchor)")
    av.set_defaults(func=cmd_audit_verify)
    aan = aus.add_parser("anchor", help="show the chain head to keep off the machine; --send emails it to "
                         "[audit] anchor_to (the scheduler does this weekly when it is set)")
    aan.add_argument("--send", action="store_true")
    aan.set_defaults(func=cmd_audit_anchor)
    alst = aus.add_parser("list", help="newest entries first")
    alst.add_argument("--limit", type=int, default=50)
    alst.add_argument("--json", action="store_true")
    alst.set_defaults(func=cmd_audit_list)

    cf = sub.add_parser("config", help="config file integrity (keyed hash of the accepted version)")
    cfs = cf.add_subparsers(dest="action", required=True)
    cfs.add_parser("check", help="has the config file changed since it was accepted?").set_defaults(
        func=cmd_config_check)
    cfa = cfs.add_parser("accept", help="accept the current config file (after a deliberate edit)")
    cfa.add_argument("--reason", help="recorded in the audit log")
    cfa.set_defaults(func=cmd_config_accept)

    us = sub.add_parser("users", help="dashboard / fleet-server accounts: roles, passwords, two-factor login")
    us.add_argument("--fleet", action="store_true", help="the fleet server's accounts instead of the dashboard's")
    uss = us.add_subparsers(dest="action", required=True)
    uss.add_parser("list").set_defaults(func=cmd_users)
    ua = uss.add_parser("add", help="add an account")
    ua.add_argument("name")
    ua.add_argument("--role", choices=["admin", "readonly"], default="readonly")
    ua.add_argument("--password-env", help="read the password from this environment variable (no prompt)")
    ua.set_defaults(func=cmd_users)
    ur = uss.add_parser("remove")
    ur.add_argument("name")
    ur.set_defaults(func=cmd_users)
    up = uss.add_parser("passwd", help="change a password (signs that user out)")
    up.add_argument("name")
    up.add_argument("--password-env")
    up.set_defaults(func=cmd_users)
    uro = uss.add_parser("role", help="change a role (signs that user out)")
    uro.add_argument("name")
    uro.add_argument("role", choices=["admin", "readonly"])
    uro.set_defaults(func=cmd_users)
    ut = uss.add_parser("totp", help="turn on two-factor login (RFC 6238 authenticator app)")
    ut.add_argument("name")
    ut.add_argument("--code", help="the first code from the app (otherwise asked for)")
    ut.set_defaults(func=cmd_users)
    utc = uss.add_parser("totp-confirm", help="finish turning on two-factor login")
    utc.add_argument("name")
    utc.add_argument("code")
    utc.set_defaults(func=cmd_users)
    uto = uss.add_parser("totp-off", help="turn off two-factor login (recovery codes are deleted)")
    uto.add_argument("name")
    uto.set_defaults(func=cmd_users)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    from sentinel import keystore

    keystore.load_service_credentials()  # the services' alert credentials (no-op for ordinary users)
    try:
        if getattr(args, "no_load", False):  # setup writes the config; doctor reports a bad one
            return int(args.func(None, args))
        cfg = load_config(args.config)
        return int(args.func(cfg, args))
    except (FileNotFoundError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR


if __name__ == "__main__":
    sys.exit(main())
