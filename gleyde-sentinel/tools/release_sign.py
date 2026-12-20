"""Offline release signing: the update-signing half of the release pipeline (docs/SIGNING.md, docs/RELEASE_PROCESS.md).

Code signing (Windows Authenticode, macOS codesign + notarization) happens in CI once the certificates are stored
as GitHub secrets. THIS tool is the other half: it signs what you publish with the release key, and it runs on
the OFFLINE signing machine only, never in CI. Nothing here is switched on until a release key exists.

    # once, on the offline machine: make the release key (passphrase asked twice on the terminal)
    python tools/release_sign.py generate-key --out /media/usb/update-signing.key
    #   -> prints the PUBLIC key line to add to sentinel/data/update_keys.txt (commit that, then build)

    # every release: sign the CI archives you downloaded (each with its .sha256 from the build job)
    python tools/release_sign.py sign --key /media/usb/update-signing.key --version 0.2.0 \
        --base-url https://downloads.example.com/sentinel/0.2.0/ --out release/ dist/*.tar.gz dist/*.zip

    # any time, anywhere: the whole flow with a throwaway key and fake archives, nothing kept
    python tools/release_sign.py rehearse

`sign` writes, into --out: manifest.json + manifest.json.sig (what `sentinel update` verifies), SHA256SUMS +
SHA256SUMS.sig (for people downloading by hand; check with tools/verify_release.py). Before writing anything it
checks every archive against its CI .sha256 file, then verifies its own output with the same code the product
uses. It refuses to sign with a key whose public half is not in update_keys.txt (installed copies would reject the
update) unless you pass --allow-unlisted-key for a staging run.
"""

from __future__ import annotations

import argparse
import base64
import getpass
import hashlib
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey  # noqa: E402

PLATFORM = re.compile(r"gleyde-sentinel-(?P<ver>\d+\.\d+\.\d+)-(?P<tag>[a-z]+-[a-z0-9_]+)\.(tar\.gz|zip)$")
MIN_PASSPHRASE = 12


class ReleaseError(Exception):
    pass


Ask = Callable[[str], str]


def public_line(pub: Ed25519PublicKey) -> str:
    """The update_keys.txt form: base64 of the raw 32-byte public key."""
    raw = pub.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return base64.b64encode(raw).decode()


def generate_key(out: Path, ask: Ask = getpass.getpass) -> str:
    if out.exists():
        raise ReleaseError(f"{out} already exists: refusing to overwrite a release key")
    pw = ask("new release key passphrase: ")
    if len(pw) < MIN_PASSPHRASE:
        raise ReleaseError(f"passphrase must be at least {MIN_PASSPHRASE} characters")
    if ask("same passphrase again: ") != pw:
        raise ReleaseError("passphrases did not match")
    key = Ed25519PrivateKey.generate()
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.BestAvailableEncryption(pw.encode()))
    fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(pem)
    return public_line(key.public_key())


def load_key(path: Path, ask: Ask = getpass.getpass) -> Ed25519PrivateKey:
    data = path.read_bytes()
    pw = ask("release key passphrase: ").encode() or None
    try:
        key = serialization.load_pem_private_key(data, password=pw)
    except (ValueError, TypeError) as e:
        raise ReleaseError(f"could not open the release key (wrong passphrase?): {e}") from None
    if not isinstance(key, Ed25519PrivateKey):
        raise ReleaseError("the release key must be an Ed25519 key")
    return key


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def check_archives(archives: list[Path], version: str, require_ci_sums: bool = True) -> dict[str, dict]:
    """Every archive must be named for this version, and match the .sha256 the CI build wrote next to it."""
    found: dict[str, dict] = {}
    if not archives:
        raise ReleaseError("no archives given")
    for p in archives:
        m = PLATFORM.search(p.name)
        if not m or m["ver"] != version:
            raise ReleaseError(f"{p.name}: not a gleyde-sentinel-{version}-<platform> archive")
        if m["tag"] in found:
            raise ReleaseError(f"two archives for platform {m['tag']}")
        digest = sha256_file(p)
        stem = p.name[: -len(".tar.gz")] if p.name.endswith(".tar.gz") else p.name[: -len(".zip")]
        sums = p.with_name(stem + ".sha256")  # not with_suffix: the version's dots would be eaten
        if sums.exists():
            want = sums.read_text(encoding="ascii").split()[0].lower()
            if want != digest:
                raise ReleaseError(f"{p.name}: SHA-256 does not match {sums.name} from the CI build "
                                   "(corrupted or swapped download): not signing")
        elif require_ci_sums:
            raise ReleaseError(f"{p.name}: no {sums.name} next to it (download it from the same CI run), "
                               "or pass --no-ci-sums")
        found[m["tag"]] = {"path": p, "sha256": digest, "size": p.stat().st_size}
    return found


def build_manifest(found: dict[str, dict], version: str, base_url: str, expires_days: int,
                   now: datetime | None = None) -> bytes:
    if not base_url.startswith("https://"):
        raise ReleaseError("--base-url must be https://")
    if not 1 <= expires_days <= 365:
        raise ReleaseError("--expires-days must be 1-365")
    now = (now or datetime.now(timezone.utc)).replace(microsecond=0)
    artifacts = {tag: {"url": base_url.rstrip("/") + "/" + a["path"].name, "sha256": a["sha256"],
                       "size": a["size"]} for tag, a in sorted(found.items())}
    manifest = {"schema": 1, "product": "gleyde-sentinel", "version": version, "released": now.isoformat(),
                "expires": (now + timedelta(days=expires_days)).isoformat(), "artifacts": artifacts}
    return json.dumps(manifest, indent=1, sort_keys=True).encode()


def listed_keys(keys_file: Path | None = None) -> list[str]:
    from sentinel import update

    path = keys_file or update.KEYS_FILE
    return [public_line(k) for k in update.trusted_keys(path)]


def sign_release(key: Ed25519PrivateKey, archives: list[Path], version: str, base_url: str, out: Path,
                 expires_days: int = 75, allow_unlisted: bool = False, keys_file: Path | None = None,
                 require_ci_sums: bool = True) -> list[str]:
    """Check, sign, self-verify, then write. Returns the platforms signed."""
    from sentinel import update

    pub = key.public_key()
    if not allow_unlisted and public_line(pub) not in listed_keys(keys_file):
        raise ReleaseError("this key's public half is not in sentinel/data/update_keys.txt, so installed copies "
                           "would reject the update. Add it (and ship a build with it) first, or pass "
                           "--allow-unlisted-key for a staging run.")
    found = check_archives(archives, version, require_ci_sums)
    body = build_manifest(found, version, base_url, expires_days)
    sig = base64.b64encode(key.sign(body))
    sums = "".join(f"{a['sha256']}  {a['path'].name}\n" for _, a in sorted(found.items())).encode()
    sums_sig = base64.b64encode(key.sign(sums))
    for tag in found:  # verify with the product's own code before anything is written
        update.verify_manifest(body, sig, keys=[pub], tag=tag)
    pub.verify(base64.b64decode(sums_sig), sums)
    out.mkdir(parents=True, exist_ok=True)
    (out / "manifest.json").write_bytes(body)
    (out / "manifest.json.sig").write_bytes(sig)
    (out / "SHA256SUMS").write_bytes(sums)
    (out / "SHA256SUMS.sig").write_bytes(sums_sig)
    return sorted(found)


def rehearse(work: Path | None = None) -> list[str]:
    """The whole flow with a throwaway key and fake archives. Proves the tooling, not a real release."""
    from tools.verify_release import verify_release

    log: list[str] = []
    with tempfile.TemporaryDirectory(prefix="gs-rehearse-") as tmp:
        w = work or Path(tmp)
        pw = "rehearsal-only-passphrase"  # pragma: allowlist secret - throwaway key, deleted with the temp folder
        keyfile = w / "throwaway.key"
        line = generate_key(keyfile, ask=lambda _p: pw)
        log.append(f"generated throwaway key (public {line[:12]}...)")
        keys_file = w / "update_keys.txt"
        keys_file.write_text(line + "\n", encoding="ascii")
        dist = w / "dist"
        dist.mkdir()
        archives = []
        for tag, ext in (("linux-x86_64", "tar.gz"), ("windows-x86_64", "zip"), ("macos-arm64", "tar.gz")):
            p = dist / f"gleyde-sentinel-9.9.9-{tag}.{ext}"
            p.write_bytes(os.urandom(4096))
            stem = p.name[: -len(f".{ext}")]
            (dist / f"{stem}.sha256").write_text(f"{sha256_file(p)}  {p.name}\n", encoding="ascii")
            archives.append(p)
        key = load_key(keyfile, ask=lambda _p: pw)
        out = w / "release"
        tags = sign_release(key, archives, "9.9.9", "https://downloads.invalid/9.9.9/", out, keys_file=keys_file)
        log.append(f"signed manifest + SHA256SUMS for {', '.join(tags)}")
        for r in verify_release(out, dist, keys_file=keys_file):
            log.append(f"verify: {r}")
        tampered = archives[0].read_bytes() + b"x"
        archives[0].write_bytes(tampered)
        try:
            verify_release(out, dist, keys_file=keys_file)
        except ReleaseError as e:
            log.append(f"tampered archive rejected as expected: {e}")
        else:
            raise ReleaseError("rehearsal: a tampered archive was NOT rejected")
    return log


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    g = sub.add_parser("generate-key", help="make the release key (offline machine only)")
    g.add_argument("--out", required=True, type=Path)
    s = sub.add_parser("sign", help="sign a release's archives (offline machine only)")
    s.add_argument("--key", required=True, type=Path)
    s.add_argument("--version", required=True)
    s.add_argument("--base-url", required=True)
    s.add_argument("--expires-days", type=int, default=75)
    s.add_argument("--out", type=Path, default=Path("release"))
    s.add_argument("--allow-unlisted-key", action="store_true", help="staging only: key not in update_keys.txt")
    s.add_argument("--no-ci-sums", action="store_true", help="archives have no CI .sha256 files next to them")
    s.add_argument("archives", nargs="+", type=Path)
    sub.add_parser("rehearse", help="the full flow with a throwaway key; nothing is kept")
    a = ap.parse_args(argv)
    try:
        if a.cmd == "generate-key":
            line = generate_key(a.out)
            print(f"Release key written to {a.out} (mode 600). Keep it OFFLINE; back it up on a second USB key.")
            print("Add this PUBLIC key line to sentinel/data/update_keys.txt, commit it, and build a release:")
            print(line)
        elif a.cmd == "sign":
            key = load_key(a.key)
            tags = sign_release(key, a.archives, a.version, a.base_url, a.out, a.expires_days,
                                allow_unlisted=a.allow_unlisted_key, require_ci_sums=not a.no_ci_sums)
            print(f"signed {a.version} for {', '.join(tags)} -> {a.out}/manifest.json(.sig), SHA256SUMS(.sig)")
            print("Next: python tools/verify_release.py", a.out, "<folder with the archives>")
        else:
            for line in rehearse():
                print(line)
            print("rehearsal passed (throwaway key; this proves the tooling, not a real release)")
    except ReleaseError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    # Run the importable copy so ReleaseError is one class whether raised here or in tools/verify_release.py.
    from tools.release_sign import main as _main

    sys.exit(_main())
