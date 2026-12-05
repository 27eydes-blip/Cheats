"""Install the canary watcher (and, optionally, the real-time file watcher) as background services.

* Linux: systemd unit (system-wide when run as root, else a user unit)
* macOS: launchd LaunchDaemon (root) or LaunchAgent (user)
* Windows: Task Scheduler task (SYSTEM at boot when elevated, else at logon),
  started with ``pythonw.exe`` so no console window ever appears.

Every definition restarts the watcher if it exits, discards its output (it is
silent anyway), and runs ``python -P -m sentinel [--config ...] canary watch`` with
a fixed working directory (the data directory, or its parent). ``-P`` and the fixed folder mean code in
the folder the installer happened to run from is never imported (security review #5).
"""

from __future__ import annotations

import os
import plistlib
import subprocess  # nosec B404 - fixed argv lists, never a shell
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Sequence
from xml.sax.saxutils import escape  # nosec B406 - escape() is used to escape output, nothing is parsed

SERVICE_NAME = "gleyde-sentinel-watcher"
LAUNCHD_LABEL = "com.gleyde.sentinel.watcher"
WINDOWS_TASK = "GleydeSentinelWatcher"
# The optional second service: real-time scanning (`sentinel watch-files`).
FILES_SERVICE_NAME = "gleyde-sentinel-files"
FILES_LAUNCHD_LABEL = "com.gleyde.sentinel.files"
FILES_WINDOWS_TASK = "GleydeSentinelFiles"
# The optional third service: scheduled scans and alert checks (`sentinel schedule daemon`).
SCHED_SERVICE_NAME = "gleyde-sentinel-scheduler"
SCHED_LAUNCHD_LABEL = "com.gleyde.sentinel.scheduler"
SCHED_WINDOWS_TASK = "GleydeSentinelScheduler"
NAMES = {"canary": (SERVICE_NAME, LAUNCHD_LABEL, WINDOWS_TASK, "Gleyde Sentinel canary watcher"),
         "files": (FILES_SERVICE_NAME, FILES_LAUNCHD_LABEL, FILES_WINDOWS_TASK, "Gleyde Sentinel real-time file scanner"),
         "scheduler": (SCHED_SERVICE_NAME, SCHED_LAUNCHD_LABEL, SCHED_WINDOWS_TASK,
                       "Gleyde Sentinel scheduled scans and alerts")}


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
    kind: str = "canary"  # canary | files | scheduler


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


def is_frozen() -> bool:
    """True inside the standalone build (PyInstaller): there is no Python to run -m with."""
    return bool(getattr(sys, "frozen", False))


def watcher_command(python: str, config_path: str | None, kind: str = "canary",
                    watch_paths: Sequence[str] = (), frozen: bool | None = None) -> list[str]:
    frozen = is_frozen() if frozen is None else frozen
    # -P: the working directory is NOT put on sys.path, so a root service never imports a planted
    # ./sentinel package from wherever setup happened to be run (security review, finding 5).
    cmd = [python] if frozen else [python, "-P", "-m", "sentinel"]
    if config_path:
        cmd += ["--config", config_path]
    if kind == "files":
        return cmd + ["watch-files", *watch_paths]
    if kind == "scheduler":
        return cmd + ["schedule", "daemon"]
    return cmd + ["canary", "watch"]


def _windowless_python(python: str) -> str:
    p = Path(python)
    candidate = p.with_name("pythonw.exe")
    return str(candidate) if p.name.lower() == "python.exe" and candidate.exists() else python


# ---- systemd -------------------------------------------------------------------
def _systemd_quote(arg: str) -> str:
    return '"' + arg.replace("\\", "\\\\").replace('"', '\\"').replace("%", "%%") + '"'


def plan_systemd(cmd: Sequence[str], workdir: str, system: bool, home: Path, kind: str = "canary") -> ServicePlan:
    name, _, _, description = NAMES[kind]
    unit_dir = Path("/etc/systemd/system") if system else home / ".config/systemd/user"
    unit = f"""[Unit]
Description={description}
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
    plan = ServicePlan("linux", "system" if system else "user", {unit_dir / f"{name}.service": unit.encode()},
                       kind=kind)
    plan.install_commands = [ctl + ["daemon-reload"], ctl + ["enable", "--now", f"{name}.service"]]
    plan.uninstall_commands = [ctl + ["disable", "--now", f"{name}.service"], ctl + ["daemon-reload"]]
    if not system:
        plan.notes.append("User services stop at logout unless lingering is enabled: "
                          "sudo loginctl enable-linger $USER")
        plan.notes.append("Without root the watcher cannot use fanotify or see other users' processes.")
    return plan


# ---- launchd -------------------------------------------------------------------
def plan_launchd(cmd: Sequence[str], workdir: str, system: bool, home: Path, uid: int,
                 kind: str = "canary") -> ServicePlan:
    label = NAMES[kind][1]
    target = (Path("/Library/LaunchDaemons") if system else home / "Library/LaunchAgents") / f"{label}.plist"
    plist = plistlib.dumps({
        "Label": label,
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
    plan = ServicePlan("macos", "system" if system else "user", {target: plist}, kind=kind)
    plan.install_commands = [["launchctl", "bootstrap", domain, str(target)]]
    plan.uninstall_commands = [["launchctl", "bootout", f"{domain}/{label}"]]
    if kind == "canary":
        plan.notes.append("macOS has no open/read events for watchdog: the watcher polls access times "
                      "(only as precise as the volume's atime updates).")
    return plan


# ---- Windows Task Scheduler ---------------------------------------------------
def plan_windows(cmd: Sequence[str], workdir: str, system: bool, task_dir: Path, kind: str = "canary") -> ServicePlan:
    _, _, task, description = NAMES[kind]
    exe, args = cmd[0], subprocess.list2cmdline(list(cmd[1:]))
    if system:
        trigger = "<BootTrigger><Enabled>true</Enabled></BootTrigger>"
        principal = ("<Principal id=\"Author\"><UserId>S-1-5-18</UserId>"
                     "<RunLevel>HighestAvailable</RunLevel></Principal>")
    else:
        trigger = "<LogonTrigger><Enabled>true</Enabled></LogonTrigger>"
        principal = ("<Principal id=\"Author\"><LogonType>InteractiveToken</LogonType>"
                     "<RunLevel>LeastPrivilege</RunLevel></Principal>")
    # Task Scheduler's RestartOnFailure does NOT restart a process that was killed or crashed after it
    # started (seen on a real Windows runner, Phase 3D): the task just ends. A one-minute repeating
    # trigger with IgnoreNew starts it again when it is not running and is a no-op while it runs.
    trigger += ("<TimeTrigger><Repetition><Interval>PT1M</Interval><StopAtDurationEnd>false</StopAtDurationEnd>"
                "</Repetition><StartBoundary>2024-01-01T00:00:00</StartBoundary><Enabled>true</Enabled></TimeTrigger>")
    xml = f"""<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>{escape(description)}</Description></RegistrationInfo>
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
    xml_path = task_dir / f"{task}.xml"
    plan = ServicePlan("windows", "system" if system else "user", {xml_path: xml.encode("utf-16")}, kind=kind)
    plan.install_commands = [
        ["schtasks", "/Create", "/TN", task, "/XML", str(xml_path), "/F"],
        ["schtasks", "/Run", "/TN", task],
    ]
    plan.uninstall_commands = [["schtasks", "/End", "/TN", task],
                               ["schtasks", "/Delete", "/TN", task, "/F"]]
    if kind == "canary":
        plan.notes.append("Windows has no open/read events for watchdog: the watcher polls access times. "
                      "NTFS last-access updates may be disabled (fsutil behavior query disablelastaccess).")
    return plan


def _abs_config(config_path: str, platform: str) -> str:
    """Absolute config path in the target platform's form. A path that is already absolute
    for the target is kept as given (a plan for another OS must not get this host's drive)."""
    import ntpath
    import posixpath

    host = current_platform()
    if platform == "windows":
        if ntpath.isabs(config_path) and (host != "windows" or ntpath.splitdrive(config_path)[0]):
            return ntpath.normpath(config_path)
    elif posixpath.isabs(config_path.replace("\\", "/")) and host == "windows":
        return posixpath.normpath(config_path.replace("\\", "/"))
    return str(Path(config_path).resolve())


def build_plan(config_path: str | None, data_dir: Path, *, platform: str | None = None,
               system: bool | None = None, python: str | None = None, workdir: str | None = None,
               home: Path | None = None, kind: str = "canary", watch_paths: Sequence[str] = ()) -> ServicePlan:
    platform = platform or current_platform()
    system = is_admin() if system is None else system
    python = python or sys.executable
    # Never the installer's current directory (a home folder, /tmp ...). The data folder is root-only; with no
    # config file the relative default data_dir is resolved against the working directory, so use its parent.
    workdir = workdir or str(data_dir if config_path else data_dir.parent)
    home = home or Path.home()
    if kind not in NAMES:
        raise ServiceError(f"unknown service kind: {kind}")
    cfg = _abs_config(config_path, platform) if config_path else None
    if platform == "linux":
        plan = plan_systemd(watcher_command(python, cfg, kind, watch_paths), workdir, system, home, kind)
    elif platform == "macos":
        uid = os.getuid() if hasattr(os, "getuid") else 0
        plan = plan_launchd(watcher_command(python, cfg, kind, watch_paths), workdir, system, home, uid, kind)
    elif platform == "windows":
        plan = plan_windows(watcher_command(_windowless_python(python), cfg, kind, watch_paths), workdir, system,
                            data_dir, kind)
    else:
        raise ServiceError(f"unknown platform: {platform}")
    if kind == "scheduler":
        plan.notes.append("Scheduled scans and alerts: runs due schedules (sentinel schedule list), once on wake "
                          "for runs missed while asleep. Check it with: sentinel status.")
    if kind == "files":
        plan.notes.append("Real-time scanning service: watches the given directories (or [realtime] paths) and "
                          "quarantines like `sentinel scan`. Check it with: sentinel service status.")
    return plan


Runner = Callable[[list[str]], int]


def _default_runner(cmd: list[str]) -> int:
    return subprocess.run(cmd, check=False).returncode  # nosec B603 - argv built in this module from fixed commands and our own paths; no shell


# launchctl bootout returns before launchd has finished removing the job; a bootstrap right after it fails
# with 5 (Input/output error) or 37 (operation already in progress). Seen on a real macOS runner during
# `update apply`: all three services stayed down. Retry those codes for a short while.
LAUNCHD_BUSY_CODES = (5, 37)
LAUNCHD_RETRY_SECONDS = 20.0


def install(plan: ServicePlan, runner: Runner | None = None, root: Path | None = None,
            sleep: Callable[[float], object] = time.sleep) -> None:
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
        waited = 0.0
        while (code in LAUNCHD_BUSY_CODES and plan.platform == "macos" and cmd[:2] == ["launchctl", "bootstrap"]
               and waited < LAUNCHD_RETRY_SECONDS):
            sleep(1.0)
            waited += 1.0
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
