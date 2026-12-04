"""Command-line interface: ``sentinel scan|quarantine|canary|intel|dashboard``."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from sentinel import __version__
from sentinel.config import Config, load_config
from sentinel.db import Database

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_THREATS = 3  # scan found files at/above the quarantine threshold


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
    from sentinel.canary import CanaryError, deploy

    try:
        canaries = deploy(cfg, _open(cfg), args.directory)
    except CanaryError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    for c in canaries:
        print(f"deployed {c.path}  token={c.token}")
    print("Start monitoring with: sentinel canary watch")
    return EXIT_OK


def cmd_canary_watch(cfg: Config, args: argparse.Namespace) -> int:
    from sentinel.canary import CanaryWatcher

    watcher = CanaryWatcher(cfg, _open(cfg))
    if watcher.canary_count == 0:
        print("error: no canaries deployed (run: sentinel canary deploy <dir>)", file=sys.stderr)
        return EXIT_ERROR
    if args.verbose:  # silent by default: nothing visible on the monitored machine
        print(f"watching {watcher.canary_count} canaries; events -> {cfg.db_path}", file=sys.stderr)
    watcher.run_forever()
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
    det = "-" if result.malicious is None else f"{result.malicious}/{result.total}"
    print(f"{result.sha256}  provider={result.provider}  verdict={result.verdict}  detections={det}"
          f"  uploaded={'yes' if result.uploaded else 'no'}")
    if result.message:
        print(f"  {result.message}")
    print(f"  report: {report}")
    return EXIT_OK


# ---- dashboard -----------------------------------------------------------
def cmd_dashboard(cfg: Config, args: argparse.Namespace) -> int:
    import uvicorn

    from sentinel.dashboard.app import create_app

    host = args.host or cfg.dashboard.host
    port = args.port or cfg.dashboard.port
    if host not in ("127.0.0.1", "localhost", "::1"):
        print(f"WARNING: dashboard bound to {host}; it has no authentication.", file=sys.stderr)
    print(f"Gleyde Sentinel dashboard on http://{host}:{port}")
    uvicorn.run(create_app(cfg, _open(cfg)), host=host, port=port, log_level="warning")
    return EXIT_OK


# ---- parser --------------------------------------------------------------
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
    cd = cs.add_parser("deploy", help="create bait files in a directory")
    cd.add_argument("directory")
    cd.set_defaults(func=cmd_canary_deploy)
    cw = cs.add_parser("watch", help="monitor deployed canaries silently (Ctrl-C to stop)")
    cw.add_argument("--verbose", action="store_true", help="print a startup line to stderr")
    cw.set_defaults(func=cmd_canary_watch)

    i = sub.add_parser("intel", help="threat-intel lookups (hash only unless --upload)")
    isub = i.add_subparsers(dest="action", required=True)
    il = isub.add_parser("lookup", help="look up a SHA-256 or a file's hash")
    il.add_argument("target", help="SHA-256 or file path")
    il.add_argument("--upload", action="store_true", help="send the FILE ITSELF to the provider (off by default)")
    il.add_argument("--provider", choices=["auto", "mock", "virustotal", "anyrun"])
    il.set_defaults(func=cmd_intel_lookup)

    d = sub.add_parser("dashboard", help="serve the local web dashboard")
    d.add_argument("--host")
    d.add_argument("--port", type=int)
    d.set_defaults(func=cmd_dashboard)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        cfg = load_config(args.config)
        return int(args.func(cfg, args))
    except (FileNotFoundError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_ERROR


if __name__ == "__main__":
    sys.exit(main())
