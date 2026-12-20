"""Cut this computer off the network (response level 4) and put it back.

Each platform uses its own firewall, with rules that only Sentinel adds and that are removed by name,
so ``restore`` undoes exactly what ``isolate`` did:

* Linux: an nftables table ``inet gleyde_isolate`` that drops everything but loopback.
* Windows: two Windows Firewall rules ("Gleyde Sentinel isolation in/out") that block all traffic.
  Block rules win over allow rules there; loopback traffic is not filtered by Windows Firewall.
* macOS: pf rules loaded into the ``com.apple/gleyde_isolate`` anchor (Apple's stock pf.conf
  evaluates ``com.apple/*`` anchors), and pf enabled with a reference token released on restore.

Loopback stays open, so the local dashboard keeps working. Alerts cannot leave the computer while it
is isolated: the engine sends its alert first. All of this needs administrator rights.

What is still unproven: these commands have only been run through a stand-in runner in the tests
(and the Linux ruleset checked with ``nft -c``). They have never been run on a real office PC.
"""

from __future__ import annotations

import json
import os
import subprocess  # nosec B404 - fixed argument lists, no shell
import sys
from pathlib import Path
from typing import Callable

from sentinel.config import Config
from sentinel.db import utcnow

Runner = Callable[[list[str]], "tuple[int, str]"]

NFT_TABLE = "gleyde_isolate"
WIN_RULE = "Gleyde Sentinel isolation"
PF_ANCHOR = "com.apple/gleyde_isolate"

NFT_RULESET = f"""table inet {NFT_TABLE} {{
  chain out {{ type filter hook output priority -100; policy drop; oif "lo" accept; }}
  chain in {{ type filter hook input priority -100; policy drop; iif "lo" accept; }}
}}
"""
PF_RULES = "block drop all\npass quick on lo0 all\n"


class IsolationError(Exception):
    pass


def run(cmd: list[str]) -> tuple[int, str]:
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)  # nosec B603
    except (OSError, subprocess.SubprocessError) as exc:
        return 127, str(exc)
    return p.returncode, (p.stdout + p.stderr).strip()[:500]


def state_path(cfg: Config) -> Path:
    return cfg.data_dir / "response" / "isolation.json"


def is_isolated(cfg: Config) -> dict | None:
    try:
        return json.loads(state_path(cfg).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def platform_key(platform: str | None = None) -> str:
    p = platform or sys.platform
    return "linux" if p.startswith("linux") else "macos" if p == "darwin" else "windows" if p in ("win32", "cygwin") else p


def plan(cfg: Config, platform: str | None = None) -> tuple[list[list[str]], list[list[str]]]:
    """(apply commands, restore commands) for this platform. Writes the rules file it needs."""
    plat = platform_key(platform)
    d = cfg.data_dir / "response"
    if plat == "linux":
        f = d / "nft-isolate.conf"
        return ([["nft", "-f", str(f)]], [["nft", "delete", "table", "inet", NFT_TABLE]])
    if plat == "windows":
        return ([["netsh", "advfirewall", "firewall", "add", "rule", f"name={WIN_RULE} out", "dir=out",
                  "action=block", "enable=yes", "profile=any"],
                 ["netsh", "advfirewall", "firewall", "add", "rule", f"name={WIN_RULE} in", "dir=in",
                  "action=block", "enable=yes", "profile=any"]],
                [["netsh", "advfirewall", "firewall", "delete", "rule", f"name={WIN_RULE} out"],
                 ["netsh", "advfirewall", "firewall", "delete", "rule", f"name={WIN_RULE} in"]])
    if plat == "macos":
        f = d / "pf-isolate.conf"
        return ([["pfctl", "-a", PF_ANCHOR, "-f", str(f)], ["pfctl", "-E"]],
                [["pfctl", "-a", PF_ANCHOR, "-F", "all"]])
    raise IsolationError(f"network isolation is not supported on {plat}")


def _write_rules(cfg: Config, plat: str) -> None:
    d = cfg.data_dir / "response"
    d.mkdir(parents=True, exist_ok=True)
    if plat == "linux":
        (d / "nft-isolate.conf").write_text(NFT_RULESET, encoding="utf-8")
    elif plat == "macos":
        (d / "pf-isolate.conf").write_text(PF_RULES, encoding="utf-8")


def isolate(cfg: Config, runner: Runner | None = None, platform: str | None = None) -> dict:
    """Apply the isolation rules. Returns the saved state. On a failed step, undoes what was applied
    and raises IsolationError (with the command output)."""
    runner = runner or run
    plat = platform_key(platform)
    if is_isolated(cfg):
        return {**(is_isolated(cfg) or {}), "already": True}
    apply_cmds, restore_cmds = plan(cfg, plat)
    _write_rules(cfg, plat)
    outputs = []
    for cmd in apply_cmds:
        rc, out = runner(cmd)
        outputs.append({"cmd": cmd, "rc": rc, "output": out})
        if rc != 0:
            for r in restore_cmds:
                runner(r)
            raise IsolationError(f"{' '.join(cmd[:3])} failed (exit {rc}): {out or 'no output'}"
                                 + (" - administrator rights are needed" if rc in (1, 5, 126) else ""))
    token = None
    if plat == "macos":
        # "pfctl -E" prints "Token : 1234..."; releasing it on restore leaves pf as it was.
        for o in outputs:
            if o["cmd"][-1] == "-E":
                for line in o["output"].splitlines():
                    if line.lower().startswith("token"):
                        token = line.split(":", 1)[-1].strip()
        if token:
            restore_cmds = restore_cmds + [["pfctl", "-X", token]]
    state = {"at": utcnow(), "platform": plat, "restore": restore_cmds, "applied": [o["cmd"] for o in outputs]}
    p = state_path(cfg)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(state), encoding="utf-8")
    os.replace(tmp, p)
    return state


def restore(cfg: Config, runner: Runner | None = None) -> dict:
    """Undo ``isolate``. Returns {"restored": bool, "steps": [...]}; the state file is removed only when
    every step worked (a rule that is already gone counts as removed)."""
    runner = runner or run
    state = is_isolated(cfg)
    if not state:
        return {"restored": False, "steps": [], "reason": "this computer is not isolated by Sentinel"}
    steps, ok = [], True
    for cmd in state.get("restore", []):
        rc, out = runner(cmd)
        gone = rc != 0 and any(w in out.lower() for w in ("no such file", "no rules match", "does not exist",
                                                          "not found"))
        steps.append({"cmd": cmd, "rc": rc, "output": out, "ok": rc == 0 or gone})
        ok = ok and (rc == 0 or gone)
    if ok:
        try:
            state_path(cfg).unlink()
        except OSError:
            pass
    return {"restored": ok, "steps": steps, "since": state.get("at")}
