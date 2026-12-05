"""Build the standalone bundle for this platform and write its SHA-256 file.

    python packaging/build.py            -> dist/gleyde-sentinel-<version>-<platform>.(zip|tar.gz)
                                            dist/gleyde-sentinel-<version>-<platform>.sha256

    python packaging/build.py --no-archive   -> only the PyInstaller folder dist/gleyde-sentinel/
    python packaging/build.py --archive-only -> only the archive and SHA-256 from that folder

The two halves exist so CI can code-sign the executables in between (docs/SIGNING.md); the checksum then
covers the signed files. This script itself never signs or publishes anything. The archive holds one folder,
gleyde-sentinel/, with the `sentinel` executable (sentinel.exe on Windows) and its libraries.
"""
from __future__ import annotations

import hashlib
import platform
import shutil
import subprocess
import sys
import tarfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DIST = ROOT / "dist"


def plat() -> str:
    machine = platform.machine().lower().replace("amd64", "x86_64").replace("aarch64", "arm64")
    system = {"win32": "windows", "darwin": "macos"}.get(sys.platform, "linux")
    return f"{system}-{machine}"


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    sys.path.insert(0, str(ROOT))
    from sentinel import __version__

    work = ROOT / "build" / "pyinstaller"
    folder = DIST / "gleyde-sentinel"
    if "--archive-only" not in sys.argv:
        shutil.rmtree(folder, ignore_errors=True)
        subprocess.run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--distpath", str(DIST),
                        "--workpath", str(work), str(HERE / "sentinel.spec")], check=True, cwd=HERE)
        for extra in ("install.sh", "install.ps1"):
            shutil.copy2(HERE / extra, folder / extra)
        shutil.copy2(ROOT / "docs" / "INSTALL.md", folder / "INSTALL.md")
        if "--no-archive" in sys.argv:
            print(folder)
            return 0
    if not folder.is_dir():
        print(f"error: {folder} does not exist; run without --archive-only first", file=sys.stderr)
        return 1
    name = f"gleyde-sentinel-{__version__}-{plat()}"
    if sys.platform == "win32":
        archive = DIST / f"{name}.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zf:
            for p in sorted(folder.rglob("*")):
                zf.write(p, p.relative_to(DIST))
    else:
        archive = DIST / f"{name}.tar.gz"
        def as_root(ti: tarfile.TarInfo) -> tarfile.TarInfo:
            # Never ship the build machine's uid (CI: 1001 on Linux, 501 on macOS, the first account on
            # most Macs): a root install that kept it would let that local account replace the program
            # the root services run (security review, release candidate, finding 2).
            ti.uid = ti.gid = 0
            ti.uname = ti.gname = "root"
            return ti

        with tarfile.open(archive, "w:gz") as tf:
            tf.add(folder, arcname="gleyde-sentinel", filter=as_root)
    digest = sha256(archive)
    (DIST / f"{name}.sha256").write_text(f"{digest}  {archive.name}\n", encoding="ascii")
    for extra in ("install.sh", "install.ps1"):  # shipped next to the archive, too
        shutil.copy2(HERE / extra, DIST / extra)
    print(f"{archive}\n{digest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
