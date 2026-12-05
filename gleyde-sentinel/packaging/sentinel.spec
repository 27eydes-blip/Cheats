# PyInstaller spec for the standalone Gleyde Sentinel build. Run through packaging/build.py.
# One folder (not one file): starts fast (the services start it often), nothing is unpacked to a
# temp folder on every run, and antivirus products flag self-extracting one-file builds more often.
import os
import sys

from PyInstaller.utils.hooks import collect_data_files, collect_submodules, copy_metadata

ROOT = os.path.dirname(SPECPATH)  # editable installs hide the package from the analysis; add it
sys.path.insert(0, ROOT)

hidden = (collect_submodules("sentinel") + collect_submodules("uvicorn") + collect_submodules("keyring.backends")
          + ["yara"])
datas = collect_data_files("sentinel", includes=["**/*.html", "**/*.yar", "**/*.json", "**/*.txt", "**/*.md",
                                                 "**/*.css"])
for dist in ("keyring", "gleyde-sentinel"):
    try:
        datas += copy_metadata(dist)  # keyring finds its OS backends through package metadata
    except Exception:
        pass

a = Analysis(["entry.py"], pathex=[ROOT], binaries=[], datas=datas, hiddenimports=hidden, hookspath=[],
             runtime_hooks=[], excludes=["weasyprint", "pytest", "tkinter", "IPython", "matplotlib"],
             noarchive=False)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="sentinel", console=True, upx=False,
          disable_windowed_traceback=False)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="gleyde-sentinel")
