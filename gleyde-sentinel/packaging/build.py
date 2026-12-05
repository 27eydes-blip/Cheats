"""Build the standalone bundle for this platform and write its SHA-256 file.

    python packaging/build.py            -> dist/gleyde-sentinel-<version>-<platform>.(zip|tar.gz)
                                            dist/gleyde-sentinel-<version>-<platform>.sha256

Nothing is signed or published. The archive holds one folder, gleyde-sentinel/, with the
`sentinel` executable (sentinel.exe on Windows) and its libraries.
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
    shutil.rmtree(DIST / "gleyde-sentinel", ignore_errors=True)
    subprocess.run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--distpath", str(DIST),
                    "--workpath", str(work), str(HERE / "sentinel.spec")], check=True, cwd=HERE)
    folder = DIST / "gleyde-sentinel"
    for extra in ("install.sh", "install.ps1"):
        shutil.copy2(HERE / extra, folder / extra)
    shutil.copy2(ROOT / "docs" / "INSTALL.md", folder / "INSTALL.md")
    name = f"gleyde-sentinel-{__version__}-{plat()}"
    if sys.platform == "win32":
        archive = DIST / f"{name}.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zf:
            for p in sorted(folder.rglob("*")):
                zf.write(p, p.relative_to(DIST))
    else:
        archive = DIST / f"{name}.tar.gz"
        with tarfile.open(archive, "w:gz") as tf:
            tf.add(folder, arcname="gleyde-sentinel")
    digest = sha256(archive)
    (DIST / f"{name}.sha256").write_text(f"{digest}  {archive.name}\n", encoding="ascii")
    for extra in ("install.sh", "install.ps1"):  # shipped next to the archive, too
        shutil.copy2(HERE / extra, DIST / extra)
    print(f"{archive}\n{digest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
