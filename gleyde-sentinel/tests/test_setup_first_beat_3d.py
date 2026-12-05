"""Setup's closing health check waits for the first heartbeat of services it just started (seen on a real
Ubuntu runner: the file watcher had not beaten yet, so setup showed a FAIL that fixed itself seconds later)."""

from __future__ import annotations

from types import SimpleNamespace

from sentinel import cli, doctor


def _fail():
    return doctor.Check("service.files", "Real-time file watcher service", doctor.FAIL,
                        "not running: real-time scanning is configured but the file watcher has never run")


def _ok():
    return doctor.Check("service.files", "Real-time file watcher service", doctor.PASS, "running")


def test_waits_for_first_heartbeat(monkeypatch):
    seq = iter([[_fail()], [_fail()], [_ok()]])
    monkeypatch.setattr(doctor, "run", lambda cfg: next(seq))
    slept = []
    steps = [SimpleNamespace(name="files service", ok=True, detail="installed (linux, system)")]
    out = cli._doctor_after_setup(None, steps, wait=30, sleep=slept.append, clock=lambda: 0.0)
    assert out[0].status == doctor.PASS and len(slept) == 2


def test_gives_up_after_the_wait(monkeypatch):
    monkeypatch.setattr(doctor, "run", lambda cfg: [_fail()])
    t = iter(range(0, 1000, 10))
    steps = [SimpleNamespace(name="files service", ok=True, detail="installed (linux, system)")]
    out = cli._doctor_after_setup(None, steps, wait=30, sleep=lambda s: None, clock=lambda: float(next(t)))
    assert out[0].status == doctor.FAIL


def test_no_wait_without_installed_services_or_for_a_stale_service(monkeypatch):
    calls = []
    monkeypatch.setattr(doctor, "run", lambda cfg: calls.append(1) or [_fail()])
    cli._doctor_after_setup(None, [SimpleNamespace(name="schedules", ok=True, detail="added")], wait=30,
                            sleep=lambda s: None, clock=lambda: 0.0)
    assert len(calls) == 1
    stale = doctor.Check("service.files", "x", doctor.FAIL, "not running: last file-watcher heartbeat 10 min ago")
    calls.clear()
    monkeypatch.setattr(doctor, "run", lambda cfg: calls.append(1) or [stale])
    steps = [SimpleNamespace(name="files service", ok=True, detail="installed (linux, system)")]
    cli._doctor_after_setup(None, steps, wait=30, sleep=lambda s: None, clock=lambda: 0.0)
    assert len(calls) == 1
