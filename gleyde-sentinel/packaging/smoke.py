"""Smoke-test a built bundle: --version, doctor --json, and a scan that finds EICAR.

    python packaging/smoke.py dist/gleyde-sentinel/sentinel[.exe]

Uses a throw-away data folder and config. EICAR is written at run time (it is not malware).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

EICAR = (b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")


def run(exe: str, *args: str, env: dict, cwd: str) -> subprocess.CompletedProcess:
    r = subprocess.run([exe, *args], capture_output=True, text=True, env=env, cwd=cwd, timeout=300)
    print(f"$ sentinel {' '.join(args)}  -> exit {r.returncode}")
    return r


def main(exe: str) -> int:
    from cryptography.fernet import Fernet

    exe = str(Path(exe).resolve())
    failures = []
    with tempfile.TemporaryDirectory() as tmp:
        t = Path(tmp)
        (t / "sentinel.toml").write_text(f'data_dir = "{(t / "state").as_posix()}"\n[scanner]\nodd_locations = []\n')
        env = {**os.environ, "GLEYDE_ALERTS_DRY_RUN": "1", "GLEYDE_QUARANTINE_KEY": Fernet.generate_key().decode(),
               "GLEYDE_SENTINEL_CONFIG": str(t / "sentinel.toml")}
        r = run(exe, "--version", env=env, cwd=tmp)
        if r.returncode != 0 or "sentinel" not in r.stdout.lower():
            failures.append(f"--version: {r.stdout} {r.stderr}")
        r = run(exe, "doctor", "--json", env=env, cwd=tmp)
        try:
            data = json.loads(r.stdout)
            assert data["schema"] == 1 and data["checks"], "no checks"
            assert r.returncode in (0, 1)
            print(f"  doctor: {data['counts']}")
        except Exception as exc:  # noqa: BLE001
            failures.append(f"doctor --json: {exc}: {r.stdout[:500]} {r.stderr[:500]}")
        target = t / "inbox"
        target.mkdir()
        (target / "eicar.com").write_bytes(EICAR)
        (target / "notes.txt").write_text("quarterly notes\n")
        r = run(exe, "scan", str(target), "--json", env=env, cwd=tmp)
        try:
            data = json.loads(r.stdout)
            hits = [f for f in data.get("flagged", data.get("results", [])) if "eicar" in json.dumps(f).lower()]
            assert r.returncode == 3, f"exit {r.returncode} (3 = threats found)"
            assert hits, "EICAR not reported"
            assert not (target / "eicar.com").exists() or (target / "eicar.com").read_bytes() != EICAR, \
                "EICAR was not quarantined"
            print("  scan: EICAR found and quarantined")
        except Exception as exc:  # noqa: BLE001
            failures.append(f"scan: {exc}: {r.stdout[:800]} {r.stderr[:800]}")
        r = run(exe, "key", "status", env=env, cwd=tmp)
        print("  " + r.stdout.strip().replace("\n", "\n  "))
    for f in failures:
        print(f"SMOKE FAIL: {f}", file=sys.stderr)
    print("SMOKE OK" if not failures else "SMOKE FAILED")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
