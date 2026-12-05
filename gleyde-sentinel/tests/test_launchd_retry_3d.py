"""launchctl bootout is asynchronous: a bootstrap right after it failed with 5 on a real macOS runner and
left every service down after `update apply`, which still exited 0."""

from __future__ import annotations

from pathlib import Path

import pytest

from sentinel.service import ServiceError, ServicePlan, install


def _plan(platform="macos"):
    p = ServicePlan(platform=platform, scope="system")
    p.install_commands = [["launchctl", "bootstrap", "system", "/Library/LaunchDaemons/x.plist"]]
    return p


def test_bootstrap_retried_while_launchd_is_busy(tmp_path):
    codes = iter([5, 37, 0])
    calls = []
    install(_plan(), runner=lambda c: calls.append(c) or next(codes), root=tmp_path, sleep=lambda s: None)
    assert len(calls) == 3


def test_bootstrap_gives_up_and_reports(tmp_path):
    calls = []
    with pytest.raises(ServiceError):
        install(_plan(), runner=lambda c: calls.append(c) or 5, root=tmp_path, sleep=lambda s: None)
    assert 10 < len(calls) < 30


def test_other_failures_and_platforms_not_retried(tmp_path):
    calls = []
    with pytest.raises(ServiceError):
        install(_plan(), runner=lambda c: calls.append(c) or 1, root=tmp_path, sleep=lambda s: None)
    assert len(calls) == 1
    calls.clear()
    with pytest.raises(ServiceError):
        install(_plan("linux"), runner=lambda c: calls.append(c) or 5, root=tmp_path, sleep=lambda s: None)
    assert len(calls) == 1


def test_update_apply_fails_when_services_do_not_restart(monkeypatch, tmp_path):
    import subprocess
    from types import SimpleNamespace

    from sentinel import cli

    monkeypatch.setattr(subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=1, stdout="", stderr="boom"))
    cfg = SimpleNamespace(source_path=None)
    assert cli._restart_on(cfg, Path("/x/sentinel")) == cli.EXIT_ERROR
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=0, stdout="ok", stderr=""))
    assert cli._restart_on(cfg, Path("/x/sentinel")) == cli.EXIT_OK
