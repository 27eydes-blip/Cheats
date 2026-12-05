"""Release archives with links (seen on real Linux and macOS runners: PyInstaller bundles carry
shared-library aliases and the macOS ``Python`` framework link; the updater refused every link and so
could not apply a real release). Links inside the release folder are kept; anything leaving it is refused."""

from __future__ import annotations

import io
import os
import sys
import tarfile

import pytest

from sentinel.update import UpdateError, extract

pytestmark = pytest.mark.skipif(sys.platform.startswith("win"), reason="symlinks need privileges on Windows")


def _tar(entries):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        for name, kind, extra in entries:
            ti = tarfile.TarInfo(name)
            if kind == "file":
                ti.size = len(extra)
                ti.mode = 0o755
                t.addfile(ti, io.BytesIO(extra))
            elif kind == "dir":
                ti.type = tarfile.DIRTYPE
                t.addfile(ti)
            elif kind == "sym":
                ti.type, ti.linkname = tarfile.SYMTYPE, extra
                t.addfile(ti)
            elif kind == "hard":
                ti.type, ti.linkname = tarfile.LNKTYPE, extra
                t.addfile(ti)
            elif kind == "fifo":
                ti.type = tarfile.FIFOTYPE
                t.addfile(ti)
    return buf.getvalue()


def test_pyinstaller_style_links_are_kept(tmp_path):
    data = _tar([("gs/_internal/libXau.so.6.0.0", "file", b"ELF"),
                 ("gs/_internal/libXau.so.6", "sym", "libXau.so.6.0.0"),
                 ("gs/_internal/Python.framework/Versions/3.12/Python", "file", b"MACHO"),
                 ("gs/_internal/Python", "sym", "Python.framework/Versions/3.12/Python"),
                 ("gs/_internal/copy.so", "hard", "gs/_internal/libXau.so.6.0.0"),
                 ("gs/sentinel", "file", b"#!exe")])
    extract(data, tmp_path / "x", 10_000)
    base = tmp_path / "x" / "gs" / "_internal"
    assert os.readlink(base / "libXau.so.6") == "libXau.so.6.0.0"
    assert (base / "Python").read_bytes() == b"MACHO"
    assert (base / "copy.so").read_bytes() == b"ELF" and not (base / "copy.so").is_symlink()


@pytest.mark.parametrize("link", ["/etc/passwd", "../../outside", "../..", "..", "C:/Windows", "a/../../.."])
def test_links_out_of_the_folder_are_refused(tmp_path, link):
    with pytest.raises(UpdateError):
        extract(_tar([("gs/a", "file", b"x"), ("gs/l", "sym", link)]), tmp_path / "x", 10_000)


def test_a_chain_of_inside_links_that_leaves_is_refused(tmp_path):
    data = _tar([("a/b/c/f", "file", b"x"), ("c/f", "file", b"x"),
                 ("a/b/s", "sym", "../../c"),          # text says inside, resolves to c
                 ("a/b/t", "sym", "s/../../../x")])    # text says a/b/s/../../../x = x; really c/../../../x
    with pytest.raises(UpdateError):
        extract(data, tmp_path / "x", 10_000)
    assert not (tmp_path / "x" / "x").exists()


def test_hard_link_out_and_devices_refused(tmp_path):
    with pytest.raises(UpdateError):
        extract(_tar([("gs/h", "hard", "../../etc/passwd")]), tmp_path / "x1", 10_000)
    with pytest.raises(UpdateError):
        extract(_tar([("gs/h", "hard", "/etc/passwd")]), tmp_path / "x2", 10_000)
    with pytest.raises(UpdateError):
        extract(_tar([("gs/p", "fifo", None)]), tmp_path / "x3", 10_000)


def test_no_file_is_written_through_a_link(tmp_path):
    outside = tmp_path / "victim"
    outside.mkdir()
    # the link comes first in the archive, then a file "through" it: links are made last, so the file
    # lands in a real folder and the link then collides and is refused
    data = _tar([("gs/d", "sym", "e"), ("gs/e/keep", "file", b"k"), ("gs/d/f", "file", b"x")])
    with pytest.raises(UpdateError):
        extract(data, tmp_path / "x", 10_000)
    assert not any(outside.iterdir())
