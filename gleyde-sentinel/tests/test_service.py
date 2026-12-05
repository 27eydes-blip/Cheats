from __future__ import annotations

import plistlib
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sentinel import cli
from sentinel.canary import CanaryWatcher, deploy, watcher_health
from sentinel.canary.health import HEARTBEAT_NAME
from sentinel.config import Config
from sentinel.service import (
    LAUNCHD_LABEL, SERVICE_NAME, WINDOWS_TASK, build_plan, install, uninstall,
)


# ---- heartbeat / health ------------------------------------------------------
def test_health_states(cfg: Config, db, tmp_path: Path):
    assert watcher_health(cfg, db).state == "not_deployed"
    deploy(cfg, db, tmp_path / "share")
    h = watcher_health(cfg, db)
    assert h.down and "never run" in h.message

    cfg.canary.heartbeat_interval = 0.1
    w = CanaryWatcher(cfg, db, attribute_processes=False)
    w.start()
    try:
        h = watcher_health(cfg, db)
        assert h.state == "up" and h.pid
        first = db.query_one("SELECT updated_epoch FROM heartbeats")["updated_epoch"]
        time.sleep(0.5)
        assert db.query_one("SELECT updated_epoch FROM heartbeats")["updated_epoch"] > first
        # Stale heartbeat (e.g. the watcher hung or was SIGKILLed) -> DOWN.
        later = time.time() + cfg.canary.heartbeat_stale_after + 1
        stale = watcher_health(cfg, db, now=later)
        assert stale.down and "last heartbeat" in stale.message
    finally:
        w.stop()
    h = watcher_health(cfg, db)
    assert h.down and "stopped" in h.message


def test_killed_watcher_goes_stale(cfg: Config, db, tmp_path: Path):
    deploy(cfg, db, tmp_path / "share")
    db.execute("INSERT INTO heartbeats(name, pid, host, mode, canaries, started_at, updated_at, updated_epoch)"
               " VALUES (?, 1, 'h', 'inotify', 3, 'x', 'x', ?)", (HEARTBEAT_NAME, time.time() - 600))
    h = watcher_health(cfg, db)
    assert h.down and "10 min ago" in h.message


def test_watcher_picks_up_new_canaries(cfg: Config, db, tmp_path: Path):
    deploy(cfg, db, tmp_path / "a", names=["passwords.xlsx"])
    w = CanaryWatcher(cfg, db, attribute_processes=False)
    w.start()
    try:
        deploy(cfg, db, tmp_path / "b", names=["wallet_backup.txt"])
        assert w.refresh_canaries() is True
        assert w.canary_count == 2
        assert w.refresh_canaries() is False
    finally:
        w.stop()


def test_cli_canary_status_exit_codes(cfg: Config, db, tmp_path: Path, monkeypatch, capsys):
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    assert cli.main(["canary", "status"]) == 0
    deploy(cfg, db, tmp_path / "share")
    assert cli.main(["canary", "status"]) == cli.EXIT_WATCHER_DOWN
    assert "WATCHER DOWN" in capsys.readouterr().out
    cli.main(["scan", str(tmp_path / "share"), "--no-quarantine"])
    assert "WATCHER DOWN" in capsys.readouterr().out


def test_dashboard_shows_watcher_down(cfg: Config, db, tmp_path: Path):
    from sentinel.dashboard.app import create_app
    from tests.test_dashboard import login
    deploy(cfg, db, tmp_path / "share")
    client = login(TestClient(create_app(cfg, db), base_url="http://127.0.0.1"), cfg, db)
    for url in ("/", "/scans", "/canary"):
        html = client.get(url).text
        assert 'class="watcher-down"' in html and "WATCHER DOWN" in html
    db.execute("INSERT INTO heartbeats(name, pid, host, mode, canaries, started_at, updated_at, updated_epoch)"
               " VALUES (?, 1, 'h', 'inotify', 3, 'x', 'x', ?)", (HEARTBEAT_NAME, time.time()))
    html = client.get("/").text
    assert 'class="watcher-down"' not in html and "WATCHER UP" in html


# ---- service definitions -------------------------------------------------------
CFG = "/opt/gleyde/sentinel.toml"


def test_systemd_system_unit(tmp_path: Path):
    plan = build_plan(CFG, tmp_path, platform="linux", system=True, python="/usr/bin/python3",
                      workdir="/opt/gleyde", home=tmp_path)
    (path, content), = plan.files.items()
    unit = content.decode()
    assert path == Path(f"/etc/systemd/system/{SERVICE_NAME}.service")
    assert 'ExecStart="/usr/bin/python3" "-P" "-m" "sentinel" "--config" "/opt/gleyde/sentinel.toml" "canary" "watch"' in unit
    assert "Restart=always" in unit and "StandardOutput=null" in unit and "WantedBy=multi-user.target" in unit
    assert plan.install_commands[-1] == ["systemctl", "enable", "--now", f"{SERVICE_NAME}.service"]


def test_systemd_user_unit(tmp_path: Path):
    plan = build_plan(None, tmp_path, platform="linux", system=False, python="/usr/bin/python3",
                      workdir="/home/u/w", home=Path("/home/u"))
    (path, content), = plan.files.items()
    assert path == Path(f"/home/u/.config/systemd/user/{SERVICE_NAME}.service")
    assert "--config" not in content.decode() and "WorkingDirectory=/home/u/w" in content.decode()
    assert plan.install_commands[0][:2] == ["systemctl", "--user"]
    assert any("linger" in n for n in plan.notes)


def test_launchd_plists(tmp_path: Path):
    for system, path, domain in ((True, Path(f"/Library/LaunchDaemons/{LAUNCHD_LABEL}.plist"), "system"),
                                 (False, Path(f"/Users/u/Library/LaunchAgents/{LAUNCHD_LABEL}.plist"), "gui/")):
        plan = build_plan(CFG, tmp_path, platform="macos", system=system, python="/usr/bin/python3",
                          workdir="/w", home=Path("/Users/u"))
        (p, content), = plan.files.items()
        data = plistlib.loads(content)
        assert p == path and data["KeepAlive"] is True and data["RunAtLoad"] is True
        assert data["ProgramArguments"][-2:] == ["canary", "watch"]
        assert data["StandardOutPath"] == "/dev/null"
        assert plan.install_commands[0][:3][2].startswith(domain)


def test_windows_task_xml(tmp_path: Path):
    plan = build_plan(r"C:\gleyde\sentinel.toml", tmp_path, platform="windows", system=True,
                      python=r"C:\Python311\python.exe", workdir=r"C:\gleyde")
    (p, content), = plan.files.items()
    xml = content.decode("utf-16")
    assert p == tmp_path / f"{WINDOWS_TASK}.xml"
    assert "<BootTrigger>" in xml and "S-1-5-18" in xml and "<Hidden>true</Hidden>" in xml
    assert "<RestartOnFailure>" in xml and "canary watch" in xml
    # restart after a kill: a repeating trigger (IgnoreNew makes it a no-op while the task runs)
    assert "<Interval>PT1M</Interval>" in xml and "<MultipleInstancesPolicy>IgnoreNew" in xml
    assert plan.install_commands[0][:4] == ["schtasks", "/Create", "/TN", WINDOWS_TASK]
    user = build_plan(None, tmp_path, platform="windows", system=False, python=r"C:\py\python.exe", workdir="C:\\")
    assert "<LogonTrigger>" in next(iter(user.files.values())).decode("utf-16")


def test_install_and_uninstall_with_fake_root(tmp_path: Path):
    ran: list[list[str]] = []
    plan = build_plan(CFG, tmp_path, platform="linux", system=True, python="/usr/bin/python3", workdir="/w")
    install(plan, runner=lambda c: ran.append(c) or 0, root=tmp_path / "root")
    unit = tmp_path / "root" / f"etc/systemd/system/{SERVICE_NAME}.service"
    assert unit.exists() and ran == plan.install_commands
    uninstall(plan, runner=lambda c: ran.append(c) or 0, root=tmp_path / "root")
    assert not unit.exists()


def test_install_reports_failed_command(tmp_path: Path):
    from sentinel.service import ServiceError
    plan = build_plan(CFG, tmp_path, platform="linux", system=True, python="/p", workdir="/w")
    with pytest.raises(ServiceError, match="daemon-reload"):
        install(plan, runner=lambda c: 1, root=tmp_path / "root")


def test_cli_service_dry_run(cfg: Config, monkeypatch, capsys):
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    assert cli.main(["service", "install", "--user", "--dry-run"]) == 0
    out = capsys.readouterr().out
    assert "dry run" in out and "canary" in out


def test_python_m_sentinel_entrypoint():
    import subprocess
    import sys
    r = subprocess.run([sys.executable, "-m", "sentinel", "--version"], capture_output=True, text=True)
    assert r.returncode == 0 and "sentinel" in r.stdout


def test_services_never_run_from_the_installers_directory(tmp_path: Path, monkeypatch):
    """Security review, finding 5: the unit's working directory was os.getcwd() at setup time (a home folder,
    /tmp), and `python -m` imports from it first, so a planted ./sentinel package ran as root."""
    elsewhere = tmp_path / "somewhere-writable"
    elsewhere.mkdir()
    monkeypatch.chdir(elsewhere)
    data = tmp_path / "data"
    plan = build_plan(CFG, data, platform="linux", system=True, python="/usr/bin/python3", home=tmp_path)
    unit = next(iter(plan.files.values())).decode()
    assert f"WorkingDirectory={data}" in unit and str(elsewhere) not in unit
    assert '"/usr/bin/python3" "-P" "-m" "sentinel"' in unit
