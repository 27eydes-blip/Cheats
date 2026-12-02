"""run_locked_oos_test refusal/logging (sandboxed, injected runner; never touches real
locked data), robustness perturbations, run registry, freeze #2 config continuity."""

from __future__ import annotations

import hashlib
import json
import shutil

import pytest
import yaml

from src.backtest import freeze as fz
from src.backtest.locked import LockedTestRefused, locked_call_count, run_locked_oos_test
from src.backtest.phase4 import COMBINED, RunRegistry
from src.backtest.robustness import perturbed_values, policy_perturbations, strategy_perturbations
from src.config import load_config
from src.logging_utils.audit_log import AuditLog

CFG = load_config()


@pytest.fixture
def sandbox(tmp_path):
    root = tmp_path / "proj"
    for d in fz.FROZEN_CODE_DIRS:
        shutil.copytree(fz.PROJECT_ROOT / d, root / d, ignore=shutil.ignore_patterns("__pycache__"))
    for f in fz.FROZEN_CODE_FILES:
        (root / f).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(fz.PROJECT_ROOT / f, root / f)
    cfg = root / "settings.yaml"
    shutil.copy(fz.DEFAULT_CONFIG_PATH, cfg)
    paths = {"config_path": cfg, "root": root}
    return {"paths": paths, "freeze_log": root / "freeze.json", "log": root / "locked.json"}


def call(sb, reason, runner=None, audit=None):
    calls = []

    def fake_runner(cfg):
        calls.append(cfg)
        return {"ok": True}
    out = run_locked_oos_test(reason, cfg=CFG, runner=runner or fake_runner, freeze_log=sb["freeze_log"],
                              log_path=sb["log"], audit=audit, **sb["paths"])
    return out, calls


def test_refuses_without_reason_and_logs(sandbox):
    fz.freeze("f", log_path=sandbox["freeze_log"], **sandbox["paths"])
    for bad in ("", "   "):
        with pytest.raises(LockedTestRefused, match="written reason"):
            call(sandbox, bad)
    assert locked_call_count(sandbox["log"]) == {"calls": 2, "ran": 0}


def test_refuses_without_freeze(sandbox):
    with pytest.raises(LockedTestRefused, match="no freeze"):
        call(sandbox, "final evaluation")
    assert locked_call_count(sandbox["log"])["calls"] == 1


@pytest.mark.parametrize("change", ["config", "code"])
def test_refuses_after_change_and_never_calls_runner(sandbox, change):
    fz.freeze("f", log_path=sandbox["freeze_log"], **sandbox["paths"])
    if change == "config":
        p = sandbox["paths"]["config_path"]
        p.write_text(p.read_text().replace("min_long_votes: 4", "min_long_votes: 3"))
    else:
        f = sandbox["paths"]["root"] / "src/risk/risk_engine.py"
        f.write_text(f.read_text() + "\n# tweak\n")
    ran = []
    with pytest.raises(LockedTestRefused, match="changed since the latest freeze"):
        call(sandbox, "final evaluation", runner=lambda c: ran.append(1))
    assert not ran
    rec = json.loads(sandbox["log"].read_text())[-1]
    assert rec["outcome"] == "refused"
    assert rec["details"]["config_changed"] is (change == "config")


def test_runs_when_frozen_and_logs_every_call(sandbox):
    fz.freeze("f", log_path=sandbox["freeze_log"], **sandbox["paths"])
    audit = AuditLog(":memory:")
    out, calls = call(sandbox, "final evaluation after client approval", audit=audit)
    assert out["call_number"] == 1 and len(calls) == 1 and out["result"] == {"ok": True}
    out2, _ = call(sandbox, "second look requested by client", audit=audit)
    assert out2["record"]["previous_calls"] == 1 and out2["record"]["previous_runs"] == 1
    assert locked_call_count(sandbox["log"]) == {"calls": 2, "ran": 2}
    assert list(audit.events()["event"]) == ["locked_test_run", "locked_test_run"]


def test_real_locked_log_shows_no_runs():
    """The locked test has never been run in this project."""
    assert locked_call_count()["ran"] == 0


def test_freeze2_config_equals_freeze1_except_walk_forward():
    """Client rule: freeze #2's config must match freeze #1's; the only approved difference
    is the walk_forward entry added after freeze #1."""
    log = fz.load_freeze_log()
    v = yaml.safe_load(fz.DEFAULT_CONFIG_PATH.read_text())
    v.pop("walk_forward")
    assert hashlib.sha256(json.dumps(v, sort_keys=True, default=str).encode()).hexdigest() == log[0]["config_hash"]
    if len(log) >= 2:
        assert log[1]["config_hash"] == fz.config_hash()


def test_perturbed_values():
    assert perturbed_values(50) == [(0.8, 40), (0.9, 45), (1.1, 55), (1.2, 60)]
    assert perturbed_values(2) == [(0.8, 1), (0.9, 1), (1.1, 3), (1.2, 3)]     # moved by >= 1
    assert perturbed_values(0.0) == []
    assert perturbed_values(True) == []
    assert [round(v, 6) for _, v in perturbed_values(0.05)] == [0.04, 0.045, 0.055, 0.06]


def test_strategy_perturbations_one_at_a_time():
    out = list(strategy_perturbations(CFG, "ma_crossover"))
    assert {p for p, *_ in out} == {"fast", "slow", "strength_scale"} and len(out) == 12
    for param, f, new, c in out:
        diff = {k for k in CFG["strategies"]["ma_crossover"] if c["strategies"]["ma_crossover"][k] != CFG["strategies"]["ma_crossover"][k]}
        assert diff == {param}
    assert CFG["strategies"]["ma_crossover"]["fast"] == 50                 # original untouched
    vol = {p for p, *_ in strategy_perturbations(CFG, "volume")}
    assert "require_close_above_open" not in vol and "min_return" not in vol   # bool / zero skipped


def test_policy_perturbations():
    out = list(policy_perturbations(CFG))
    assert len(out) == 8
    assert CFG["decision_policy"]["entry"]["min_long_votes"] == 4


def test_run_registry_counts_distinct_parameter_sets():
    reg = RunRegistry()
    reg.add("main", "rsi", CFG, "development", True)
    reg.add("main", "rsi", CFG, "validation", False)
    for _, _, _, c in list(strategy_perturbations(CFG, "rsi"))[:3]:
        reg.add("robustness", "rsi", c, "development", True)
    reg.add("main", COMBINED, CFG, "development", True)
    reg.add("benchmark", "buy_and_hold_GOOG", CFG, "development", None)
    s = reg.summary()
    assert s["backtests_total"] == 7 and s["distinct_strategy_parameter_sets"] == 5
