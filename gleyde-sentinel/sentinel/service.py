"""Install the canary watcher as a background service.

* Linux: systemd unit (system-wide when run as root, else a user unit)
* macOS: launchd LaunchDaemon (root) or LaunchAgent (user)
* Windows: Task Scheduler task (SYSTEM at boot when elevated, else at logon),
  started with ``pythonw.exe`` so no console window ever appears.

Every definition restarts the watcher if it exits, discards its output (it is
silent anyway), and runs ``python -m sentinel [--config ...] canary watch`` from
the directory you installed it from, so it uses the same data directory.
"""

from __future__ import annotations

import os
import plistlib
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Sequence
from xml.sax.saxutils import escape

SERVICE_NAME = "gleyde-sentinel-watcher"
LAUNCHD_LABEL = "com.gleyde.sentinel.watcher"
WINDOWS_TASK = "GleydeSentinelWatcher"


class ServiceError(Exception):
    pass


@dataclass
class ServicePlan:
    platform: str
    scope: str  # "system" or "user"
    files: dict[Path, bytes] = field(default_factory=dict)
    install_commands: list[list[str]] = field(default_factory=list)
    uninstall_commands: list[list[str]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


def is_admin() -> bool:
    if hasattr(os, "geteuid"):
        return os.geteuid() == 0
    try:  # Windows
        import ctypes
        return bool(ctypes.windll.shell32.IsUserAnAdmin())  # type: ignore[attr-defined]
    except Exception:
        return False


def current_platform() -> str:
    if sys.platform.startswith("linux"):
        return "linux"
    if sys.platform == "darwin":
        return "macos"
    if sys.platform.startswith("win"):
        return "windows"
    raise ServiceError(f"unsupported platform for service install: {sys.platform}")


def watcher_command(python: str, config_path: str | None) -> list[str]:
    cmd = [python, "-m", "sentinel"]
    if config_path:
        cmd += ["--config", config_path]
    return cmd + ["canary", "watch"]


def _windowless_python(python: str) -> str:
    p = Path(python)
    candidate = p.with_name("pythonw.exe")
    return str(candidate) if p.name.lower() == "python.exe" and candidate.exists() else python


# ---- systemd -------------------------------------------------------------------
def _systemd_quote(arg: str) -> str:
    return '"' + arg.replace("\\", "\\\\").replace('"', '\\"').replace("%", "%%") + '"'


def plan_systemd(cmd: Sequence[str], workdir: str, system: bool, home: Path) -> ServicePlan:
    unit_dir = Path("/etc/systemd/system") if system else home / ".config/systemd/user"
    unit = f"""[Unit]
Description=Gleyde Sentinel canary watcher
After=local-fs.target

[Service]
Type=simple
ExecStart={" ".join(_systemd_quote(a) for a in cmd)}
WorkingDirectory={workdir}
Restart=always
RestartSec=5
StandardOutput=null
StandardError=null
NoNewPrivileges=yes
Nice=5

[Install]
WantedBy={"multi-user.target" if system else "default.target"}
"""
    ctl = ["systemctl"] if system else ["systemctl", "--user"]
    plan = ServicePlan("linux", "system" if system else "user", {unit_dir / f"{SERVICE_NAME}.service": unit.encode()})
    plan.install_commands = [ctl + ["daemon-reload"], ctl + ["enable", "--now", f"{SERVICE_NAME}.service"]]
    plan.uninstall_commands = [ctl + ["disable", "--now", f"{SERVICE_NAME}.service"], ctl + ["daemon-reload"]]
    if not system:
        plan.notes.append("User services stop at logout unless lingering is enabled: "
                          "sudo loginctl enable-linger $USER")
        plan.notes.append("Without root the watcher cannot use fanotify or see other users' processes.")
    return plan


# ---- launchd -------------------------------------------------------------------
def plan_launchd(cmd: Sequence[str], workdir: str, system: bool, home: Path, uid: int) -> ServicePlan:
    target = (Path("/Library/LaunchDaemons") if system else home / "Library/LaunchAgents") / f"{LAUNCHD_LABEL}.plist"
    plist = plistlib.dumps({
        "Label": LAUNCHD_LABEL,
        "ProgramArguments": list(cmd),
        "WorkingDirectory": workdir,
        "RunAtLoad": True,
        "KeepAlive": True,
        "ThrottleInterval": 10,
        "ProcessType": "Background",
        "StandardOutPath": "/dev/null",
        "StandardErrorPath": "/dev/null",
    })
    domain = "system" if system else f"gui/{uid}"
    plan = ServicePlan("macos", "system" if system else "user", {target: plist})
    plan.install_commands = [["launchctl", "bootstrap", domain, str(target)]]
    plan.uninstall_commands = [["launchctl", "bootout", f"{domain}/{LAUNCHD_LABEL}"]]
    plan.notes.append("macOS has no open/read events for watchdog: the watcher polls access times "
                      "(only as precise as the volume's atime updates).")
    return plan


# ---- Windows Task Scheduler ---------------------------------------------------
def plan_windows(cmd: Sequence[str], workdir: str, system: bool, task_dir: Path) -> ServicePlan:
    exe, args = cmd[0], subprocess.list2cmdline(list(cmd[1:]))
    if system:
        trigger = "<BootTrigger><Enabled>true</Enabled></BootTrigger>"
        principal = ("<Principal id=\"Author\"><UserId>S-1-5-18</UserId>"
                     "<RunLevel>HighestAvailable</RunLevel></Principal>")
    else:
        trigger = "<LogonTrigger><Enabled>true</Enabled></LogonTrigger>"
        principal = ("<Principal id=\"Author\"><LogonType>InteractiveToken</LogonType>"
                     "<RunLevel>LeastPrivilege</RunLevel></Principal>")
    xml = f"""<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Gleyde Sentinel canary watcher</Description></RegistrationInfo>
  <Triggers>{trigger}</Triggers>
  <Principals>{principal}</Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Hidden>true</Hidden>
    <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>
    <StartWhenAvailable>true</StartWhenAvailable>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{escape(exe)}</Command>
      <Arguments>{escape(args)}</Arguments>
      <WorkingDirectory>{escape(workdir)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"""
    xml_path = task_dir / f"{WINDOWS_TASK}.xml"
    plan = ServicePlan("windows", "system" if system else "user", {xml_path: xml.encode("utf-16")})
    plan.install_commands = [
        ["schtasks", "/Create", "/TN", WINDOWS_TASK, "/XML", str(xml_path), "/F"],
        ["schtasks", "/Run", "/TN", WINDOWS_TASK],
    ]
    plan.uninstall_commands = [["schtasks", "/End", "/TN", WINDOWS_TASK],
                               ["schtasks", "/Delete", "/TN", WINDOWS_TASK, "/F"]]
    plan.notes.append("Windows has no open/read events for watchdog: the watcher polls access times. "
                      "NTFS last-access updates may be disabled (fsutil behavior query disablelastaccess).")
    return plan


def build_plan(config_path: str | None, data_dir: Path, *, platform: str | None = None,
               system: bool | None = None, python: str | None = None, workdir: str | None = None,
               home: Path | None = None) -> ServicePlan:
    platform = platform or current_platform()
    system = is_admin() if system is None else system
    python = python or sys.executable
    workdir = workdir or os.getcwd()
    home = home or Path.home()
    cfg = str(Path(config_path).resolve()) if config_path else None
    if platform == "linux":
        return plan_systemd(watcher_command(python, cfg), workdir, system, home)
    if platform == "macos":
        uid = os.getuid() if hasattr(os, "getuid") else 0
        return plan_launchd(watcher_command(python, cfg), workdir, system, home, uid)
    if platform == "windows":
        return plan_windows(watcher_command(_windowless_python(python), cfg), workdir, system, data_dir)
    raise ServiceError(f"unknown platform: {platform}")


Runner = Callable[[list[str]], int]


def _default_runner(cmd: list[str]) -> int:
    return subprocess.run(cmd, check=False).returncode


def install(plan: ServicePlan, runner: Runner | None = None, root: Path | None = None) -> None:
    """Write the service files (optionally under a fake ``root``) and run the install commands."""
    runner = runner or _default_runner
    for path, content in plan.files.items():
        target = Path(str(root) + str(path)) if root else path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
        if plan.platform != "windows":
            os.chmod(target, 0o644)
    for cmd in plan.install_commands:
        code = runner(cmd)
        if code != 0:
            raise ServiceError(f"command failed ({code}): {' '.join(cmd)}")


def uninstall(plan: ServicePlan, runner: Runner | None = None, root: Path | None = None) -> None:
    runner = runner or _default_runner
    for cmd in plan.uninstall_commands:
        runner(cmd)  # best effort: the service may already be stopped
    for path in plan.files:
        target = Path(str(root) + str(path)) if root else path
        target.unlink(missing_ok=True)
