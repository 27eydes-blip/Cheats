"""Check a signed release before (or after) publishing it.

    python tools/verify_release.py release/ dist/            # keys from sentinel/data/update_keys.txt
    python tools/verify_release.py release/ dist/ --pubkey BASE64

Verifies manifest.json.sig and SHA256SUMS.sig against the trusted public key(s), that the manifest passes the same
checks `sentinel update` applies (for every platform it lists), and that each archive in the archives folder has
the size and SHA-256 the signed files promise. Exit code 0 only if everything matches.
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from cryptography.exceptions import InvalidSignature  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey  # noqa: E402

from tools.release_sign import ReleaseError, sha256_file  # noqa: E402


def _keys(keys_file: Path | None, pubkey: str | None) -> list[Ed25519PublicKey]:
    from sentinel import update

    if pubkey:
        return [Ed25519PublicKey.from_public_bytes(base64.b64decode(pubkey))]
    keys = update.trusted_keys(keys_file or update.KEYS_FILE)
    if not keys:
        raise ReleaseError("no trusted public key: update_keys.txt is empty (no release key exists yet)")
    return keys


def verify_release(release: Path, archives: Path, keys_file: Path | None = None,
                   pubkey: str | None = None) -> list[str]:
    from sentinel import update

    keys = _keys(keys_file, pubkey)
    out: list[str] = []
    body = (release / "manifest.json").read_bytes()
    sig = (release / "manifest.json.sig").read_bytes()
    d = json.loads(body)
    for tag, art in sorted(d.get("artifacts", {}).items()):
        try:
            update.verify_manifest(body, sig, keys=keys, tag=tag)
        except update.UpdateError as e:
            raise ReleaseError(f"manifest: {e}") from None
        p = archives / art["url"].rsplit("/", 1)[-1]
        if not p.exists():
            raise ReleaseError(f"{p.name}: listed in the manifest but not in {archives}")
        if p.stat().st_size != art["size"] or sha256_file(p) != art["sha256"]:
            raise ReleaseError(f"{p.name}: does not match the signed manifest")
        out.append(f"{tag}: {p.name} matches the signed manifest")
    sums = (release / "SHA256SUMS").read_bytes()
    ssig = base64.b64decode((release / "SHA256SUMS.sig").read_bytes())
    for k in keys:
        try:
            k.verify(ssig, sums)
            break
        except InvalidSignature:
            continue
    else:
        raise ReleaseError("SHA256SUMS.sig does not verify")
    for line in sums.decode("ascii").splitlines():
        digest, name = line.split(None, 1)
        p = archives / name.strip()
        if not p.exists() or sha256_file(p) != digest:
            raise ReleaseError(f"{name.strip()}: does not match the signed SHA256SUMS")
    out.append(f"SHA256SUMS signature OK ({len(sums.splitlines())} files), expires {d.get('expires')}")
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("release", type=Path, help="folder with manifest.json(.sig) and SHA256SUMS(.sig)")
    ap.add_argument("archives", type=Path, help="folder with the archives")
    ap.add_argument("--pubkey", help="base64 Ed25519 public key (default: sentinel/data/update_keys.txt)")
    a = ap.parse_args(argv)
    try:
        for line in verify_release(a.release, a.archives, pubkey=a.pubkey):
            print("OK  " + line)
    except (ReleaseError, OSError, ValueError) as e:
        print(f"FAIL {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
