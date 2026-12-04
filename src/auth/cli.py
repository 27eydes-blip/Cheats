"""Command-line tools: manage dashboard users, and start the dashboard (fail closed, localhost).

    python main.py users add NAME --role viewer|operator     (asks for the password twice)
    python main.py users reset-password NAME                 (also clears a lockout)
    python main.py users set-role NAME --role operator
    python main.py users disable NAME | enable NAME | unlock NAME
    python main.py users list
    python main.py serve [--port 8501] [--address 127.0.0.1]

Passwords are read from the terminal (hidden) or, with ``--password-stdin``, from one line of
standard input. They are never accepted as an argument, so they never reach shell history or the
audit log (which records each command's arguments).
"""

from __future__ import annotations

import argparse
import getpass
import ipaddress
import os
import subprocess
import sys
from pathlib import Path

from src.auth.config import ROLES, AuthConfigError, load_auth_config
from src.auth.store import AuthError, AuthStore
from src.config import PROJECT_ROOT, load_config
from src.logging_utils.audit_log import AuditLog


def load_env_file() -> None:
    """Read ``.env`` in the project root if present (never overrides variables already set)."""
    try:
        from dotenv import load_dotenv
    except ImportError:          # pragma: no cover - python-dotenv is in requirements
        return
    load_dotenv(PROJECT_ROOT / ".env", override=False)


def audit_path(config: str | None = None) -> Path:
    cfg = load_config(config)
    return Path(os.environ.get("ONYX_AUDIT_DB") or PROJECT_ROOT / cfg["logging"]["audit_db"])


def _actor() -> str:
    try:
        return f"cli:{getpass.getuser()}"
    except Exception:            # noqa: BLE001 - no login name in some containers
        return "cli"


def _password(args: argparse.Namespace) -> str:
    if args.password_stdin:
        return sys.stdin.readline().rstrip("\n")
    first = getpass.getpass("New password (min 12 characters): ")
    if getpass.getpass("Repeat password: ") != first:
        raise AuthError("the two passwords do not match")
    return first


def add_user_parser(sub: argparse._SubParsersAction) -> None:
    up = sub.add_parser("users", help="manage dashboard users (stored outside the repository, ONYX_AUTH_DB)")
    us = up.add_subparsers(dest="users_cmd", required=True)
    for name, needs_pw, needs_role in (("add", True, True), ("reset-password", True, False),
                                       ("set-role", False, True), ("disable", False, False),
                                       ("enable", False, False), ("unlock", False, False)):
        p = us.add_parser(name)
        p.add_argument("username")
        if needs_role:
            p.add_argument("--role", required=True, choices=ROLES)
        if needs_pw:
            p.add_argument("--password-stdin", action="store_true", help="read the password from one line of stdin")
    us.add_parser("list")
    sp = sub.add_parser("serve", help="start the dashboard (requires sign-in; binds to 127.0.0.1 by default)")
    sp.add_argument("--port", type=int, default=8501)
    sp.add_argument("--address", default="127.0.0.1", help="interface to bind; anything but loopback needs HTTPS "
                    "through a reverse proxy (see README)")


def cmd_users(args: argparse.Namespace) -> int:
    load_env_file()
    try:
        cfg = load_auth_config(require_users=False)
    except AuthConfigError as e:
        print(f"Refused: {e}", file=sys.stderr)
        return 2
    store = AuthStore(cfg, AuditLog(audit_path(getattr(args, "config", None)), run_id="users", track_run=False),
                      create=args.users_cmd == "add")
    actor = _actor()
    try:
        c = args.users_cmd
        if c == "add":
            store.add_user(args.username, _password(args), args.role, actor)
        elif c == "reset-password":
            store.reset_password(args.username, _password(args), actor)
        elif c == "set-role":
            store.set_role(args.username, args.role, actor)
        elif c in ("disable", "enable"):
            store.set_disabled(args.username, c == "disable", actor)
        elif c == "unlock":
            store.unlock(args.username, actor)
        elif c == "list":
            for u in store.users():
                state = "disabled" if u["disabled"] else ("LOCKED" if u["locked_until"] else "active")
                print(f"{u['username']:<24} {u['role']:<9} {state:<8} updated {u['updated_at_utc']}")
            return 0
    except AuthError as e:
        print(f"Refused: {e}", file=sys.stderr)
        return 2
    finally:
        store.close()
    print(f"OK: users {args.users_cmd} {args.username} ({cfg.db})")
    return 0


def is_loopback(address: str) -> bool:
    if address == "localhost":
        return True
    try:
        return ipaddress.ip_address(address).is_loopback
    except ValueError:
        return False


def serve_command(args: argparse.Namespace) -> list[str]:
    """The streamlit command line (after the fail-closed check)."""
    return [sys.executable, "-m", "streamlit", "run", str(PROJECT_ROOT / "src" / "dashboard" / "app.py"),
            "--server.address", args.address, "--server.port", str(args.port), "--server.headless", "true",
            "--server.enableXsrfProtection", "true", "--browser.gatherUsageStats", "false"]


def cmd_serve(args: argparse.Namespace, run=subprocess.call) -> int:
    load_env_file()
    try:
        cfg = load_auth_config()
    except AuthConfigError as e:
        print(f"Dashboard refused to start (authentication not configured correctly): {e}", file=sys.stderr)
        return 2
    if not is_loopback(args.address):
        print(f"WARNING: binding to {args.address}, not localhost. Expose the dashboard only through a reverse proxy "
              "that serves HTTPS (see README); passwords would otherwise cross the network in clear text.",
              file=sys.stderr)
    print(f"Dashboard: http://{args.address}:{args.port}  (sign-in required; users in {cfg.db})")
    return int(run(serve_command(args)))
