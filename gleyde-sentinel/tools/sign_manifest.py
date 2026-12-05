"""Write and sign an update manifest OFFLINE with the real release key (docs/RELEASE_PROCESS.md).

    python tools/sign_manifest.py --key /media/usb/update-signing.key --version 0.2.0 \
        --base-url https://downloads.example.com/sentinel/0.2.0/ dist/*.tar.gz dist/*.zip

Writes manifest.json and manifest.json.sig into --out (default: the current folder). The key's passphrase is
asked for on the terminal (never on the command line, never from an environment variable). Run this on the
offline signing machine, never in CI: the private key must not touch a networked build system.
"""

from __future__ import annotations

import argparse
import base64
import getpass
import hashlib
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

PLATFORM = re.compile(r"gleyde-sentinel-(?P<ver>\d+\.\d+\.\d+)-(?P<tag>[a-z]+-[a-z0-9_]+)\.(tar\.gz|zip)$")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--key", required=True, help="PEM private key (PKCS8, passphrase-protected)")
    ap.add_argument("--version", required=True)
    ap.add_argument("--base-url", required=True, help="https:// folder the archives are published in")
    ap.add_argument("--expires-days", type=int, default=75)
    ap.add_argument("--out", default=".")
    ap.add_argument("archives", nargs="+")
    a = ap.parse_args()
    if not a.base_url.startswith("https://"):
        sys.exit("--base-url must be https://")
    from cryptography.hazmat.primitives import serialization

    artifacts = {}
    for name in a.archives:
        p = Path(name)
        m = PLATFORM.search(p.name)
        if not m or m["ver"] != a.version:
            sys.exit(f"{p.name}: not a gleyde-sentinel-{a.version}-<platform> archive")
        data = p.read_bytes()
        artifacts[m["tag"]] = {"url": a.base_url.rstrip("/") + "/" + p.name,
                               "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)}
    now = datetime.now(timezone.utc).replace(microsecond=0)
    manifest = {"schema": 1, "product": "gleyde-sentinel", "version": a.version, "released": now.isoformat(),
                "expires": (now + timedelta(days=a.expires_days)).isoformat(), "artifacts": artifacts}
    body = json.dumps(manifest, indent=1, sort_keys=True).encode()
    pw = getpass.getpass("release key passphrase: ").encode() or None
    key = serialization.load_pem_private_key(Path(a.key).read_bytes(), password=pw)
    sig = base64.b64encode(key.sign(body))
    out = Path(a.out)
    (out / "manifest.json").write_bytes(body)
    (out / "manifest.json.sig").write_bytes(sig)
    print(f"signed manifest for {a.version}: {', '.join(sorted(artifacts))}; expires {manifest['expires']}")
    print("Check it before publishing: sentinel update check (on a test machine pointed at a staging URL).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
