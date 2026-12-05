"""Update path end-to-end on a real installed build (Phase 3D item 4). Run by CI on Linux, Windows and macOS.

    python packaging/update_e2e.py prepare --work DIR          throwaway Ed25519 release key (private key in
                                                               DIR, never in the repository), its public key
                                                               into sentinel/data/update_keys.txt of THIS CI
                                                               checkout only, and a throwaway TLS CA + cert
    python packaging/update_e2e.py bump                         0.1.0 -> 0.1.1 in sentinel/__init__.py
    python packaging/update_e2e.py publish --work DIR --archive A   signed manifest for archive A in DIR/www
    python packaging/update_e2e.py run --work DIR --exe E --config C --prefix P [--launcher L]
          (as root / Administrator, after the OLD build was installed with its services)

``run`` serves DIR/www over HTTPS on localhost with the throwaway certificate and drives the installed build:
``update check`` -> ``update apply`` -> the new version runs (CLI and services) -> ``update rollback`` -> the old
version runs again -> a tampered manifest is refused. Every step goes into DIR/update-e2e.json.

Nothing is signed with a real key and nothing is published. The throwaway key dies with the runner.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import functools
import hashlib
import http.server
import ipaddress
import json
import os
import re
import ssl
import subprocess  # nosec B404 - runs the installed sentinel with a fixed argv
import sys
import threading
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
PORT = 8443


# ---- prepare ------------------------------------------------------------------------------------
def prepare(work: Path) -> None:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.x509.oid import NameOID

    work.mkdir(parents=True, exist_ok=True)
    sk = Ed25519PrivateKey.generate()
    (work / "release-key.pem").write_bytes(sk.private_bytes(serialization.Encoding.PEM,
                                                            serialization.PrivateFormat.PKCS8,
                                                            serialization.NoEncryption()))
    pub = base64.b64encode(sk.public_key().public_bytes(serialization.Encoding.Raw,
                                                        serialization.PublicFormat.Raw)).decode()
    keys = ROOT / "sentinel" / "data" / "update_keys.txt"
    keys.write_text(keys.read_text(encoding="utf-8") + f"# THROWAWAY CI key (update e2e), never committed\n{pub}\n",
                    encoding="utf-8")

    def name(cn: str) -> x509.Name:
        return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])

    now = dt.datetime.now(dt.timezone.utc)
    ca_key, key = ec.generate_private_key(ec.SECP256R1()), ec.generate_private_key(ec.SECP256R1())

    def cert(subject, pub_key, ca: bool, sans=None):
        b = (x509.CertificateBuilder().subject_name(name(subject)).issuer_name(name("Throwaway Update CA"))
             .public_key(pub_key).serial_number(x509.random_serial_number())
             .not_valid_before(now - dt.timedelta(minutes=5)).not_valid_after(now + dt.timedelta(days=2))
             .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True)
             .add_extension(x509.SubjectKeyIdentifier.from_public_key(pub_key), critical=False)
             .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False))
        if ca:
            b = b.add_extension(x509.KeyUsage(True, False, False, False, False, True, True, False, False), True)
        if sans:
            b = b.add_extension(x509.SubjectAlternativeName(sans), critical=False)
        return b.sign(ca_key, hashes.SHA256())

    ca = cert("Throwaway Update CA", ca_key.public_key(), True)
    leaf = cert("localhost", key.public_key(), False,
                [x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))])
    (work / "ca.pem").write_bytes(ca.public_bytes(serialization.Encoding.PEM))
    (work / "tls.pem").write_bytes(leaf.public_bytes(serialization.Encoding.PEM))
    (work / "tls.key").write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                                     serialization.NoEncryption()))
    print(f"prepared {work}: release public key {pub[:12]}..., throwaway TLS CA")


def bump() -> str:
    init = ROOT / "sentinel" / "__init__.py"
    text = init.read_text(encoding="utf-8")
    m = re.search(r'__version__ = "(\d+)\.(\d+)\.(\d+)"', text)
    assert m, "no __version__"
    new = f"{m.group(1)}.{m.group(2)}.{int(m.group(3)) + 1}"
    init.write_text(text.replace(m.group(0), f'__version__ = "{new}"'), encoding="utf-8")
    print(f"version {m.group(1)}.{m.group(2)}.{m.group(3)} -> {new}")
    return new


def publish(work: Path, archive: Path, version: str, tag: str) -> None:
    from cryptography.hazmat.primitives import serialization

    www = work / "www"
    www.mkdir(parents=True, exist_ok=True)
    data = archive.read_bytes()
    (www / archive.name).write_bytes(data)
    now = dt.datetime.now(dt.timezone.utc)
    manifest = {"schema": 1, "product": "gleyde-sentinel", "version": version, "released": now.isoformat(),
                "expires": (now + dt.timedelta(days=7)).isoformat(),
                "artifacts": {tag: {"url": f"https://localhost:{PORT}/{archive.name}",
                                    "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)}}}
    body = json.dumps(manifest, indent=1).encode()
    sk = serialization.load_pem_private_key((work / "release-key.pem").read_bytes(), password=None)
    (www / "manifest.json").write_bytes(body)
    (www / "manifest.json.sig").write_bytes(base64.b64encode(sk.sign(body)))
    print(f"published {version} for {tag}: {archive.name} ({len(data)} bytes)")


# ---- run ------------------------------------------------------------------------------------------
report: dict[str, Any] = {"steps": [], "ok": True}


def step(name: str, ok: bool, detail: str) -> None:
    report["steps"].append({"step": name, "status": "pass" if ok else "FAIL", "detail": detail})
    report["ok"] &= ok
    print(f"[{'pass' if ok else 'FAIL'}] {name}: {detail}", flush=True)


def serve(www: Path, work: Path) -> http.server.ThreadingHTTPServer:
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(www))
    handler.log_message = lambda *a, **k: None  # type: ignore[assignment]
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(str(work / "tls.pem"), str(work / "tls.key"))
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def heartbeats(config: Path) -> dict[str, dict[str, Any]]:
    import sqlite3
    import tomllib

    cfg = tomllib.loads(config.read_text(encoding="utf-8"))
    data = Path(cfg.get("data_dir", ".sentinel"))
    db = (data if data.is_absolute() else config.parent / data) / "sentinel.db"
    try:
        con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=10)
        con.row_factory = sqlite3.Row
        try:
            return {r["name"]: dict(r) for r in con.execute("SELECT * FROM heartbeats")}
        finally:
            con.close()
    except sqlite3.Error:
        return {}


def proc_exe(pid: int) -> str:
    try:
        import psutil

        return psutil.Process(pid).exe()
    except Exception as exc:  # noqa: BLE001
        return f"? ({type(exc).__name__})"


def wait_services_on(config: Path, folder: Path, since: float, timeout: float = 240) -> tuple[bool, str]:
    """Every service heartbeats from a process whose executable lives in ``folder`` (not in releases/ below it
    unless folder IS a release)."""
    end = time.monotonic() + timeout
    detail = ""
    want = str(folder.resolve()).lower()
    while time.monotonic() < end:
        hbs = heartbeats(config)
        rows = []
        good = 0
        for n in ("canary-watcher", "scheduler", "file-watcher"):
            h = hbs.get(n) or {}
            exe = proc_exe(int(h["pid"])) if h.get("pid") else "-"
            parent = str(Path(exe).resolve().parent).lower() if exe and not exe.startswith(("?", "-")) else ""
            fresh = (h.get("updated_epoch") or 0) >= since and not h.get("stopped_at")
            ok = fresh and parent == want
            good += ok
            rows.append(f"{n}: pid {h.get('pid')} {exe}{'' if ok else ' (not yet)'}")
        detail = "; ".join(rows)
        if good == 3:
            return True, detail
        time.sleep(5)
    return False, detail


def run(args: argparse.Namespace) -> int:
    work, exe, config = Path(args.work), Path(args.exe), Path(args.config)
    prefix = Path(args.prefix).resolve()
    env = {k: v for k, v in os.environ.items() if not k.startswith("GLEYDE_")}
    env["SSL_CERT_FILE"] = str(work / "ca.pem")  # trust the throwaway TLS CA (httpx honours it)

    def sentinel(*a: str, timeout: float = 600) -> subprocess.CompletedProcess:
        r = subprocess.run([str(exe), "--config", str(config), *a], env=env, capture_output=True, text=True,
                           timeout=timeout, check=False)  # nosec B603
        print(f"$ sentinel {' '.join(a)} -> {r.returncode}\n{(r.stdout + r.stderr).strip()[-1500:]}", flush=True)
        return r

    old, new = args.old_version, args.new_version
    srv = serve(work / "www", work)
    try:
        r = sentinel("--version")
        step("installed version", old in r.stdout + r.stderr, (r.stdout + r.stderr).strip())

        r = sentinel("update", "check", "--json")
        try:
            chk = json.loads(r.stdout)
        except ValueError:
            chk = {}
        step("update check (signed manifest over TLS)", r.returncode == 0 and chk.get("available") is True
             and chk.get("latest") == new, f"exit {r.returncode}: {chk or (r.stdout + r.stderr)[-300:]}")

        t_apply = time.time()
        r = sentinel("update", "apply", "--yes")
        step("update apply (verify, unpack, switch, restart services)", r.returncode == 0,
             (r.stdout + r.stderr).strip()[-600:])
        rel = prefix / "releases" / new
        step("release unpacked next to the base", (rel / exe.name).is_file(), str(rel))

        r = sentinel("--version")
        step("the base executable now runs the new release", new in r.stdout + r.stderr,
             (r.stdout + r.stderr).strip())
        if args.launcher:
            lr = subprocess.run([args.launcher, "--version"], env=env, capture_output=True, text=True,
                                timeout=120, check=False)  # nosec B603
            step("the launcher on PATH runs the new release", new in lr.stdout + lr.stderr,
                 (lr.stdout + lr.stderr).strip())
        ok, detail = wait_services_on(config, rel, t_apply)
        step("services restarted on the new release", ok, detail)
        r = sentinel("doctor", "--json")
        try:
            fails = [c["id"] for c in json.loads(r.stdout)["checks"] if c["status"] == "FAIL"]
        except (ValueError, KeyError):
            fails = ["(no JSON)"]
        step("doctor on the new release", not fails, f"FAIL: {fails}")

        t_rb = time.time()
        r = sentinel("update", "rollback")
        step("update rollback", r.returncode == 0, (r.stdout + r.stderr).strip()[-600:])
        r = sentinel("--version")
        step("the old version runs again", old in r.stdout + r.stderr and new not in r.stdout + r.stderr,
             (r.stdout + r.stderr).strip())
        ok, detail = wait_services_on(config, prefix, t_rb)
        step("services restarted on the old release", ok, detail)

        # a tampered manifest (one byte of the version changed after signing) must be refused
        m = work / "www" / "manifest.json"
        body = m.read_bytes()
        m.write_bytes(body.replace(new.encode(), (new + "9").encode(), 1))
        r = sentinel("update", "check")
        step("tampered manifest refused", r.returncode != 0 and "signature" in (r.stdout + r.stderr).lower(),
             (r.stdout + r.stderr).strip()[-300:])
        m.write_bytes(body)
        # no trusted CA for the update server: refused at TLS, nothing fetched
        env_no_ca = {k: v for k, v in env.items() if k != "SSL_CERT_FILE"}
        r = subprocess.run([str(exe), "--config", str(config), "update", "check"], env=env_no_ca,
                           capture_output=True, text=True, timeout=120, check=False)  # nosec B603
        step("untrusted update server refused", r.returncode != 0, (r.stdout + r.stderr).strip()[-300:])
    except Exception as exc:  # noqa: BLE001 - recorded, so the report shows where it broke
        step("harness", False, f"{type(exc).__name__}: {exc}")
    finally:
        srv.shutdown()
    (work / "update-e2e.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(f"update e2e: {'OK' if report['ok'] else 'FAILED'}")
    return 0 if report["ok"] else 1


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("action", choices=["prepare", "bump", "publish", "run"])
    ap.add_argument("--work")
    ap.add_argument("--archive")
    ap.add_argument("--exe")
    ap.add_argument("--config")
    ap.add_argument("--prefix")
    ap.add_argument("--launcher")
    ap.add_argument("--old-version")
    ap.add_argument("--new-version")
    a = ap.parse_args()
    if a.action == "prepare":
        prepare(Path(a.work))
    elif a.action == "bump":
        bump()
    elif a.action == "publish":
        from sentinel import __version__
        from sentinel.update import platform_tag

        publish(Path(a.work), Path(a.archive), a.new_version or __version__, platform_tag())
    else:
        return run(a)
    return 0


if __name__ == "__main__":
    sys.exit(main())
