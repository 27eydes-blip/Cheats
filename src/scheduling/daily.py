"""Optional daily update after the US market close, on the user's own Mac or Linux computer.

    python main.py schedule install    # runs `python main.py paper run --refresh` once a day
    python main.py schedule status
    python main.py schedule remove

It runs every day at a local time equal to 23:00 UTC (6 pm New York in winter, 7 pm in summer),
which is always after the 4 pm New York close, so it never fetches a half-finished day. On days
without a new trading session the run finds nothing to process. The paper account keeps its mode
(research_only by default: signals are recorded, nothing is placed), and the dashboard's shadow
book updates from the new prices.

Nothing is installed unless the user runs ``schedule install`` (the setup script asks first).
Mac: a per-user LaunchAgent (~/Library/LaunchAgents). Linux: one tagged line in the user's crontab.
"""

from __future__ import annotations

import platform
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from xml.sax.saxutils import escape

from src.config import PROJECT_ROOT

LABEL = "com.onyxmeridian.daily-refresh"
TAG = "# onyx-meridian-daily-refresh"
UTC_HOUR = 23


def local_time(utc_hour: int = UTC_HOUR, now: datetime | None = None) -> tuple[int, int]:
    """(hour, minute) on this computer's clock that equals ``utc_hour``:00 UTC today."""
    now = now or datetime.now(timezone.utc)
    t = now.replace(hour=utc_hour, minute=0, second=0, microsecond=0).astimezone()
    return t.hour, t.minute


def command(python: str | None = None, root: Path = PROJECT_ROOT) -> list[str]:
    return [python or sys.executable, str(root / "main.py"), "paper", "run", "--refresh"]


def log_path(root: Path = PROJECT_ROOT) -> Path:
    return root / "logs" / "daily_refresh.log"


def plist(hour: int, minute: int, python: str | None = None, root: Path = PROJECT_ROOT) -> str:
    args = "".join(f"\n    <string>{escape(a)}</string>" for a in command(python, root))
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>{LABEL}</string>
  <key>ProgramArguments</key>
  <array>{args}
  </array>
  <key>WorkingDirectory</key><string>{escape(str(root))}</string>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>{hour}</integer><key>Minute</key><integer>{minute}</integer></dict>
  <key>StandardOutPath</key><string>{escape(str(log_path(root)))}</string>
  <key>StandardErrorPath</key><string>{escape(str(log_path(root)))}</string>
</dict>
</plist>
"""


def cron_line(hour: int, minute: int, python: str | None = None, root: Path = PROJECT_ROOT) -> str:
    import shlex
    cmd = " ".join(shlex.quote(a) for a in command(python, root))
    return f"{minute} {hour} * * * cd {shlex.quote(str(root))} && {cmd} >> {shlex.quote(str(log_path(root)))} 2>&1 {TAG}"


def plist_path() -> Path:
    return Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"


def _crontab(run) -> list[str]:
    try:
        p = run(["crontab", "-l"], capture_output=True, text=True)
    except FileNotFoundError:
        raise RuntimeError("cron is not available on this computer (no `crontab` command); install cron "
                           "or run `python main.py paper run --refresh` yourself after the close") from None
    return p.stdout.splitlines() if p.returncode == 0 else []


def _write_crontab(lines: list[str], run) -> None:
    run(["crontab", "-"], input="\n".join(lines) + "\n", text=True, check=True)


def install(system: str | None = None, run=subprocess.run) -> str:
    system = system or platform.system()
    h, m = local_time()
    if system == "Darwin":
        p = plist_path()
        p.parent.mkdir(parents=True, exist_ok=True)
        run(["launchctl", "unload", str(p)], capture_output=True)       # replace an older copy
        p.write_text(plist(h, m))
        run(["launchctl", "load", "-w", str(p)], check=True)
        where = str(p)
    elif system == "Linux":
        lines = [ln for ln in _crontab(run) if TAG not in ln]
        _write_crontab(lines + [cron_line(h, m)], run)
        where = "your crontab (crontab -l)"
    else:
        raise RuntimeError(f"the daily update supports Mac and Linux, not {system}")
    return f"Daily update installed: every day at {h:02d}:{m:02d} your time (23:00 UTC), in {where}. Log: {log_path()}"


def remove(system: str | None = None, run=subprocess.run) -> str:
    system = system or platform.system()
    if system == "Darwin":
        p = plist_path()
        if p.exists():
            run(["launchctl", "unload", "-w", str(p)], capture_output=True)
            p.unlink()
            return "Daily update removed."
        return "No daily update was installed."
    if system == "Linux":
        lines = _crontab(run)
        kept = [ln for ln in lines if TAG not in ln]
        if len(kept) == len(lines):
            return "No daily update was installed."
        _write_crontab(kept, run)
        return "Daily update removed."
    raise RuntimeError(f"the daily update supports Mac and Linux, not {system}")


def status(system: str | None = None, run=subprocess.run) -> str:
    system = system or platform.system()
    if system == "Darwin":
        on = plist_path().exists()
    elif system == "Linux":
        on = any(TAG in ln for ln in _crontab(run))
    else:
        return f"The daily update supports Mac and Linux, not {system}."
    h, m = local_time()
    return (f"Daily update: {'INSTALLED' if on else 'not installed'} "
            f"({'runs' if on else 'would run'} at {h:02d}:{m:02d} your time). Log: {log_path()}")


def cmd_schedule(args) -> int:
    try:
        print({"install": install, "remove": remove, "status": status}[args.schedule_cmd]())
    except (RuntimeError, subprocess.CalledProcessError, FileNotFoundError) as e:
        print(f"Refused: {e}", file=sys.stderr)
        return 2
    return 0


def add_parser(sub) -> None:
    sp = sub.add_parser("schedule", help="optional daily price update after the US close (Mac/Linux)")
    sp.add_argument("schedule_cmd", choices=("install", "remove", "status"))
    sp.set_defaults(func=cmd_schedule)
