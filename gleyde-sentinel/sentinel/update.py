"""Signed update manifests (Phase 3C item 4).

``sentinel update check`` fetches a manifest and its detached Ed25519 signature, and reports whether a newer
version exists. It never installs anything.

``sentinel update apply`` does all the checks again on a fresh download:
- the signature;
- the version (no downgrade, no expired manifest);
- the artifact's size and SHA-256.

It then unpacks the new release next to the current one (``<install_dir>/releases/<version>``) and switches
the ``current`` pointer. The previous release stays on disk.

``sentinel update rollback`` switches the pointer back.

Trust: only the public keys in ``sentinel/data/update_keys.txt``, bundled in the app, are trusted. A
manifest signed by anything else is rejected, whatever the network says. The file ships **empty**: no
release signing key exists yet (see docs/SIGNING.md). Until a maintainer adds one, ``update check`` says
updates are not configured.

Manifest (JSON, signed byte-for-byte as served)::

    {"schema": 1, "product": "gleyde-sentinel", "version": "0.2.0", "released": "2026-12-01T00:00:00+00:00",
     "expires": "2027-03-01T00:00:00+00:00",
     "artifacts": {"linux-x86_64": {"url": "https://.../x.tar.gz", "sha256": "<hex>", "size": 123}}}

The signature file is ``<manifest_url>.sig``: the base64 of the 64-byte Ed25519 signature.

Why the manifest has an ``expires`` field: without it, an attacker who can serve old files could replay an
old, validly signed manifest for ever and hide newer releases (a freeze attack).
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import posixpath
import platform
import re
import shutil
import stat
import sys
import tarfile
import tempfile
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any, Callable

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from sentinel import __version__
from sentinel.config import Config

PRODUCT = "gleyde-sentinel"
KEYS_FILE = Path(__file__).parent / "data" / "update_keys.txt"
MANIFEST_MAX = 64 * 1024
SIG_MAX = 1024
_VERSION = re.compile(r"^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$")
_HEX64 = re.compile(r"^[0-9a-f]{64}$")

Fetch = Callable[[str, int], bytes]


class UpdateError(Exception):
    """Any reason not to trust or not to install an update. The message is safe to show."""


# ---- keys and versions ----------------------------------------------------------------------------
def trusted_keys(path: Path | None = None) -> list[Ed25519PublicKey]:
    """Public keys from the bundled file: one base64 raw 32-byte key per line, '#' comments."""
    keys = []
    try:
        text = (path or KEYS_FILE).read_text(encoding="utf-8")
    except OSError:
        return []
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        try:
            raw = base64.b64decode(line, validate=True)
            if len(raw) == 32:
                keys.append(Ed25519PublicKey.from_public_bytes(raw))
        except (ValueError, TypeError):
            continue  # a broken line trusts nothing
    return keys


def parse_version(v: Any) -> tuple[int, int, int]:
    m = _VERSION.match(v) if isinstance(v, str) else None
    if not m:
        raise UpdateError(f"not a valid version: {str(v)[:40]!r}")
    return int(m.group(1)), int(m.group(2)), int(m.group(3))


def platform_tag() -> str:
    machine = platform.machine().lower()
    machine = {"amd64": "x86_64", "x64": "x86_64", "aarch64": "arm64"}.get(machine, machine)
    osname = {"win32": "windows", "darwin": "macos"}.get(sys.platform, "linux" if sys.platform.startswith("linux")
                                                          else sys.platform)
    return f"{osname}-{machine}"


# ---- network --------------------------------------------------------------------------------------
def http_fetch(url: str, limit: int) -> bytes:
    """HTTPS GET with a hard size limit (streamed, so a huge response is cut off rather than buffered)."""
    import httpx

    if not url.lower().startswith("https://"):
        raise UpdateError("update URLs must use https://")
    buf = bytearray()
    try:
        with httpx.stream("GET", url, timeout=30.0, follow_redirects=True) as r:
            if r.status_code != 200:
                raise UpdateError(f"download failed: HTTP {r.status_code}")
            if not str(r.url).lower().startswith("https://"):
                raise UpdateError("update download was redirected away from https")
            for chunk in r.iter_bytes():
                buf += chunk
                if len(buf) > limit:
                    raise UpdateError(f"download larger than the {limit} byte limit")
    except httpx.HTTPError as exc:
        raise UpdateError(f"download failed: {type(exc).__name__}") from None
    return bytes(buf)


# ---- manifest -----------------------------------------------------------------------------------------
@dataclass
class Manifest:
    version: str
    released: str
    expires: str
    artifact: dict[str, Any]
    raw: dict[str, Any] = field(repr=False, default_factory=dict)


def verify_manifest(body: bytes, sig_b64: bytes, keys: list[Ed25519PublicKey] | None = None,
                    now: datetime | None = None, tag: str | None = None) -> Manifest:
    """Signature first, then contents. Raises UpdateError on anything unexpected."""
    keys = trusted_keys() if keys is None else keys
    if not keys:
        raise UpdateError("no update signing key is bundled with this build: updates are not configured "
                          "(see docs/SIGNING.md)")
    if len(body) > MANIFEST_MAX:
        raise UpdateError("manifest too large")
    try:
        sig = base64.b64decode(sig_b64.strip(), validate=True)
    except (ValueError, TypeError):
        raise UpdateError("signature is not valid base64") from None
    if len(sig) != 64:
        raise UpdateError("signature has the wrong length")
    for k in keys:
        try:
            k.verify(sig, body)
            break
        except InvalidSignature:
            continue
    else:
        raise UpdateError("manifest signature does not verify against the bundled key(s): rejected")
    try:
        d = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise UpdateError("manifest is not valid JSON") from None
    if not isinstance(d, dict) or d.get("schema") != 1 or d.get("product") != PRODUCT:
        raise UpdateError("manifest is not a gleyde-sentinel schema 1 manifest")
    parse_version(d.get("version"))
    now = now or datetime.now(timezone.utc)
    try:
        expires = datetime.fromisoformat(str(d.get("expires")))
        if expires.tzinfo is None:
            raise ValueError
    except ValueError:
        raise UpdateError("manifest has no valid 'expires' time") from None
    if expires <= now:
        raise UpdateError(f"manifest expired at {expires.isoformat()} (replayed old manifest?)")
    arts = d.get("artifacts")
    tag = tag or platform_tag()
    art = arts.get(tag) if isinstance(arts, dict) else None
    if not isinstance(art, dict):
        raise UpdateError(f"manifest has no build for this platform ({tag})")
    if not isinstance(art.get("url"), str) or not art["url"].lower().startswith("https://"):
        raise UpdateError("artifact URL must use https://")
    if not isinstance(art.get("sha256"), str) or not _HEX64.match(art["sha256"]):
        raise UpdateError("artifact sha256 missing or malformed")
    if not isinstance(art.get("size"), int) or isinstance(art.get("size"), bool) or art["size"] <= 0:
        raise UpdateError("artifact size missing or malformed")
    return Manifest(version=d["version"], released=str(d.get("released", "")), expires=str(d["expires"]),
                    artifact=art, raw=d)


def _manifest_url(cfg: Config) -> str:
    url = (cfg.update.manifest_url or "").strip()
    if not url:
        raise UpdateError("no update.manifest_url configured")
    if not url.lower().startswith("https://"):
        raise UpdateError("update.manifest_url must use https://")
    return url


def fetch_manifest(cfg: Config, fetch: Fetch = http_fetch, keys: list[Ed25519PublicKey] | None = None,
                   now: datetime | None = None, tag: str | None = None) -> Manifest:
    url = _manifest_url(cfg)
    keys = trusted_keys() if keys is None else keys
    if not keys:  # say so before touching the network: nothing fetched could be trusted
        raise UpdateError("no update signing key is bundled with this build: updates are not configured "
                          "(see docs/SIGNING.md)")
    body = fetch(url, MANIFEST_MAX)
    sig = fetch(url + ".sig", SIG_MAX)
    return verify_manifest(body, sig, keys=keys, now=now, tag=tag)


@dataclass
class CheckResult:
    current: str
    latest: str | None
    available: bool
    message: str

    def as_dict(self) -> dict[str, Any]:
        return {"current": self.current, "latest": self.latest, "available": self.available, "message": self.message}


def check(cfg: Config, fetch: Fetch = http_fetch, keys: list[Ed25519PublicKey] | None = None,
          now: datetime | None = None, current: str = __version__, tag: str | None = None) -> CheckResult:
    """Report only. Raises UpdateError when the manifest cannot be trusted."""
    m = fetch_manifest(cfg, fetch, keys, now, tag)
    newer = parse_version(m.version) > parse_version(current)
    if newer:
        return CheckResult(current, m.version, True, f"version {m.version} is available (installed: {current}); "
                           "run 'sentinel update apply' to install it")
    if parse_version(m.version) < parse_version(current):
        return CheckResult(current, m.version, False, f"the manifest offers {m.version}, older than the installed "
                           f"{current}: ignored (downgrades are refused)")
    return CheckResult(current, m.version, False, f"up to date ({current})")


# ---- install layout ------------------------------------------------------------------------------------
STATE = "update-state.json"


def bundle_root() -> Path | None:
    """The installed bundle's folder when running as the standalone build (Phase 3D: the installers' layout
    IS the update layout, so no config is needed). ``<root>/sentinel[.exe]`` is the release the installer put
    there (the "base"); updates go to ``<root>/releases/<version>/``; ``<root>/current`` names the active one."""
    if not getattr(sys, "frozen", False):
        return None
    exe_dir = Path(sys.executable).resolve().parent
    return exe_dir.parent.parent if exe_dir.parent.name == "releases" else exe_dir


def _exe_name() -> str:
    return "sentinel.exe" if sys.platform.startswith("win") else "sentinel"


def release_exe(cfg: Config) -> Path | None:
    """The executable of the release the pointer names now (None when not a bundle install)."""
    try:
        root = _install_dir(cfg)
    except UpdateError:
        return None
    state = read_state(root)
    cur = state.get("current")
    folder = root / "releases" / str(cur) if cur else root
    if not folder.is_dir():
        folder = root
    exe = folder / _exe_name()
    return exe if exe.is_file() else None


def dispatch_target(argv0: str | None = None) -> Path | None:
    """For the base executable only: the executable of the release ``<root>/current`` names, if that is an
    applied update. The installers' launcher, PATH entry and services all start the base executable; this
    hands the run over to the active release. Only folders under ``<root>/releases`` are ever followed."""
    if not getattr(sys, "frozen", False) or os.environ.get("GLEYDE_NO_DISPATCH"):
        return None
    exe = Path(argv0 or sys.executable).resolve()
    root = exe.parent
    if root.parent.name == "releases":
        return None  # already a release
    try:
        target = Path((root / "current").read_text(encoding="utf-8").strip()).resolve()
    except (OSError, ValueError):
        return None
    releases = (root / "releases").resolve()
    if target == root or target.parent != releases:
        return None
    cand = target / exe.name
    return cand if cand.is_file() else None


def _install_dir(cfg: Config) -> Path:
    d = (cfg.update.install_dir or "").strip() or str(bundle_root() or "")
    if not d:
        raise UpdateError("update.install_dir is not set: 'update apply' works only for the standalone bundle "
                          "(a pip install updates with pip)")
    p = Path(d)
    if not p.is_dir():
        raise UpdateError(f"update.install_dir {p} does not exist")
    return p


def read_state(root: Path) -> dict[str, Any]:
    try:
        d = json.loads((root / STATE).read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_state(root: Path, state: dict[str, Any]) -> None:
    fd, tmp = tempfile.mkstemp(prefix=".update-state-", dir=str(root))
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(state, fh, indent=1)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, root / STATE)
    # The pointer the base executable follows: one line, the active release folder (the root itself for
    # the release the installer put there).
    folder = root / "releases" / state["current"]
    if not folder.is_dir() and state["current"] == state.get("base"):
        folder = root
    fd, tmp = tempfile.mkstemp(prefix=".current-", dir=str(root))
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(str(folder) + "\n")
    os.replace(tmp, root / "current")


def _inside_link_target(name: str, linkname: str) -> str | None:
    """The archive path a link entry points at, if it stays inside the release folder; else None.
    PyInstaller bundles for Linux and macOS carry such links (shared-library aliases, the macOS
    ``Python`` framework link); the updater refused them all and could not apply a real release."""
    if not linkname or "\x00" in linkname or linkname.startswith(("/", "\\")) or re.match(r"^[A-Za-z]:", linkname):
        return None
    joined = posixpath.normpath(posixpath.join(posixpath.dirname(name.replace("\\", "/")), linkname))
    if joined in (".", "..") or joined.startswith("../") or posixpath.isabs(joined):
        return None
    return joined


def _safe_members(names_and_kinds: list[tuple], limit: int) -> None:
    """Entries are (name, kind, size) or (name, kind, size, linkname). Kinds: file, dir, symlink and
    hardlink (only to a path inside the release folder), anything else (devices, fifos) is refused."""
    total = 0
    for entry in names_and_kinds:
        name, kind, size = entry[:3]
        pp = PurePosixPath(name.replace("\\", "/"))
        if pp.is_absolute() or ".." in pp.parts or re.match(r"^[A-Za-z]:", name) or "\x00" in name:
            raise UpdateError(f"archive entry escapes the release folder: {name[:80]!r}")
        if kind in ("symlink", "hardlink"):
            linkname = entry[3] if len(entry) > 3 else ""
            target = linkname.replace("\\", "/") if kind == "hardlink" else linkname
            ok = (_inside_link_target("x", target) if kind == "hardlink" else _inside_link_target(name, target))
            if ok is None:
                raise UpdateError(f"archive link points outside the release folder: {name[:80]!r}")
        elif kind not in ("file", "dir"):
            raise UpdateError(f"archive entry is a link or device: {name[:80]!r}")
        total += max(size, 0)
        if total > limit:
            raise UpdateError("archive expands beyond the size limit")


def extract(data: bytes, dest: Path, limit: int) -> None:
    """Unpack a .zip or .tar.gz release with every entry checked first (no absolute paths, '..', links that
    point outside the release folder, devices, or more than ``limit`` bytes in total). Every failure is an
    UpdateError (security review, finding 14: raw OSErrors such as two entries for one path escaped)."""
    try:
        _extract(data, dest, limit)
    except UpdateError:
        raise
    except (OSError, zipfile.BadZipFile) as exc:
        raise UpdateError(f"release archive cannot be unpacked ({type(exc).__name__})") from None


def _extract(data: bytes, dest: Path, limit: int) -> None:
    dest.mkdir(parents=True)
    if data[:4] == b"PK\x03\x04":
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            infos = z.infolist()
            kinds = []
            for i in infos:
                mode = (i.external_attr >> 16) & 0o170000
                kind = "dir" if i.is_dir() else ("file" if mode in (0, stat.S_IFREG) else "link")
                kinds.append((i.filename, kind, i.file_size))
            _safe_members(kinds, limit)
            for i in infos:
                target = dest / i.filename
                if i.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                with z.open(i) as src, open(target, "wb") as out:
                    shutil.copyfileobj(src, out)
                if (i.external_attr >> 16) & 0o111:
                    target.chmod(0o755)
        return
    try:
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:*") as t:
            members = t.getmembers()

            def kind(m: tarfile.TarInfo) -> str:
                return ("dir" if m.isdir() else "file" if m.isfile() else "symlink" if m.issym()
                        else "hardlink" if m.islnk() else "other")

            _safe_members([(m.name, kind(m), m.size, m.linkname) for m in members], limit)
            links = []
            for m in members:
                target = dest / m.name
                if m.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                if m.issym() or m.islnk():
                    links.append(m)  # made after every regular file, so no file is written through a link
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                if target.is_symlink():
                    raise UpdateError(f"archive entry would be written through a link: {m.name[:80]!r}")
                src = t.extractfile(m)
                if src is None:
                    raise UpdateError(f"unreadable archive entry {m.name[:80]!r}")
                with src, open(target, "wb") as out:
                    shutil.copyfileobj(src, out)
                if m.mode & 0o111:
                    target.chmod(0o755)
            for m in links:
                target = dest / m.name
                target.parent.mkdir(parents=True, exist_ok=True)
                if target.exists() or target.is_symlink():
                    raise UpdateError(f"archive link entry repeats a path: {m.name[:80]!r}")
                if m.issym():
                    os.symlink(m.linkname, target)
                else:  # hard link: a copy of an entry already unpacked (never a link to outside)
                    srcf = dest / m.linkname
                    if not srcf.is_file() or srcf.is_symlink():
                        raise UpdateError(f"archive hard link to a missing entry: {m.name[:80]!r}")
                    shutil.copy2(srcf, target)
            # Each link was checked on its own text; a chain of links can still leave the folder
            # (a/b/s -> ../../c, then a/b/t -> s/../../../x). Resolve them for real and refuse.
            root = dest.resolve()
            for m in links:
                if m.issym():
                    real = Path(os.path.realpath(dest / m.name))
                    if real != root and root not in real.parents:
                        raise UpdateError(f"archive link resolves outside the release folder: {m.name[:80]!r}")
    except (tarfile.TarError, EOFError, zlib_error()) as exc:
        raise UpdateError(f"release archive is damaged ({type(exc).__name__})") from None


def zlib_error() -> type[Exception]:
    import zlib

    return zlib.error


@dataclass
class ApplyResult:
    version: str
    path: Path
    previous: str | None


def apply(cfg: Config, fetch: Fetch = http_fetch, keys: list[Ed25519PublicKey] | None = None,
          now: datetime | None = None, current: str = __version__, tag: str | None = None,
          db: Any = None, actor: str = "cli") -> ApplyResult:
    root = _install_dir(cfg)
    m = fetch_manifest(cfg, fetch, keys, now, tag)  # fresh download and full signature check
    state = read_state(root)
    installed = state.get("current") or current
    base = state.get("base") or (installed if not state else None)
    if parse_version(m.version) <= parse_version(installed):
        raise UpdateError(f"refusing to install {m.version}: not newer than the installed {installed} "
                          "(downgrade or reinstall)")
    limit = max(1, cfg.update.max_download_mb) * 1024 * 1024
    if m.artifact["size"] > limit:
        raise UpdateError(f"the release is {m.artifact['size']} bytes, over update.max_download_mb")
    data = fetch(m.artifact["url"], m.artifact["size"])
    if len(data) != m.artifact["size"]:
        raise UpdateError(f"download is {len(data)} bytes, the signed manifest says {m.artifact['size']}: "
                          "corrupted or tampered download rejected")
    digest = hashlib.sha256(data).hexdigest()
    if digest != m.artifact["sha256"]:
        raise UpdateError("download checksum does not match the signed manifest: corrupted or tampered "
                          "download rejected")
    releases = root / "releases"
    releases.mkdir(exist_ok=True)
    final = releases / m.version
    if final.exists():
        raise UpdateError(f"{final} already exists; remove it or roll back first")
    staging = Path(tempfile.mkdtemp(prefix=".staging-", dir=str(releases)))
    try:
        extract(data, staging / "x", limit * 4)
        # The build's archives hold one top folder, gleyde-sentinel/: the release folder is its content,
        # so <root>/releases/<version>/sentinel sits where the base's <root>/sentinel does.
        inner = list((staging / "x").iterdir())
        src = inner[0] if len(inner) == 1 and inner[0].is_dir() and inner[0].name == PRODUCT else staging / "x"
        os.replace(src, final)
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    previous = state.get("current") or (current if (releases / current).exists() or current == base else None)
    _write_state(root, {"current": m.version, "previous": previous, "base": base, "sha256": digest,
                        "applied_at": datetime.now(timezone.utc).isoformat(timespec="seconds")})
    if db is not None:
        from sentinel import audit

        audit.record(db, "update_apply", actor, version=m.version, previous=previous, sha256=digest)
    return ApplyResult(m.version, final, previous)


def rollback(cfg: Config, db: Any = None, actor: str = "cli") -> str:
    root = _install_dir(cfg)
    state = read_state(root)
    prev = state.get("previous")
    base = state.get("base")
    if not prev or not isinstance(prev, str) or not ((root / "releases" / prev).is_dir() or prev == base):
        raise UpdateError("no previous release to roll back to")
    parse_version(prev)
    _write_state(root, {"current": prev, "previous": state.get("current"), "base": base,
                        "rolled_back_at": datetime.now(timezone.utc).isoformat(timespec="seconds")})
    if db is not None:
        from sentinel import audit

        audit.record(db, "update_rollback", actor, to=prev, from_=state.get("current"))
    return prev
