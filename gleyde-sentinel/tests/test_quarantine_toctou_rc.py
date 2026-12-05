"""Release-candidate security review, findings 1 and 3: quarantine and restore run as root on files in folders
that ordinary users own. A user who swaps the folder for a symlink (to /etc, /etc/cron.d, ...) at the right
moment used to make root delete, replace or write a file in the folder the link points to.

The swap is made deterministic here by doing it at the vault's own chaos points (the PoC also won a real race
from a user thread 29 times in 30 before the fix, 0 in 30 after). No root needed: the "protected" folder
stands in for /etc, and what matters is that nothing in it changes.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import sys
from pathlib import Path

import pytest

from sentinel.config import Config
from sentinel.quarantine import QuarantineError, QuarantineVault
from sentinel.quarantine import vault as V

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="symlinks need privileges on Windows runners")

ORIGINAL = b"root-owned important config\n"


def layout(tmp_path: Path) -> tuple[Path, Path, Path]:
    protected = tmp_path / "etc"
    protected.mkdir()
    (protected / "victim.conf").write_bytes(ORIGINAL)
    user_dir = tmp_path / "home" / "dl"
    user_dir.mkdir(parents=True)
    bad = user_dir / "victim.conf"
    bad.write_bytes(b"X5O!P%@AP flagged content")
    return protected, user_dir, bad


def swap_to_link(user_dir: Path, protected: Path) -> None:
    os.rename(user_dir, user_dir.with_name("dl.moved"))
    os.symlink(protected, user_dir)


@pytest.mark.parametrize("at", ["quarantine.after_vault", "quarantine.after_record"])
def test_folder_swapped_during_quarantine_never_touches_the_link_target(cfg: Config, db, tmp_path: Path,
                                                                         monkeypatch, at: str):
    protected, user_dir, bad = layout(tmp_path)
    v = QuarantineVault(cfg, db)
    monkeypatch.setattr(V.chaos, "point", lambda name: swap_to_link(user_dir, protected) if name == at else None)
    try:
        v.quarantine(bad, 90, ["test"])
    except QuarantineError:
        pass  # refusing is fine; touching the protected folder is not
    assert (protected / "victim.conf").read_bytes() == ORIGINAL
    assert sorted(p.name for p in protected.iterdir()) == ["victim.conf"]


def test_file_that_changed_since_the_scan_is_refused(cfg: Config, db, tmp_path: Path):
    _, _, bad = layout(tmp_path)
    scanned = hashlib.sha256(b"what the scanner saw").hexdigest()
    with pytest.raises(QuarantineError, match="not the file that was scanned"):
        QuarantineVault(cfg, db).quarantine(bad, 90, ["test"], expected_sha256=scanned)
    assert bad.read_bytes().startswith(b"X5O!P")  # left alone
    assert db.query("SELECT * FROM quarantine") == []


def test_symlink_anywhere_on_the_path_is_refused(cfg: Config, db, tmp_path: Path):
    protected, user_dir, bad = layout(tmp_path)
    folder = V._Dir(Path(os.path.realpath(user_dir)))
    folder.close()
    swap_to_link(user_dir, protected)
    if V.DIR_FD:
        with pytest.raises(OSError):
            V._Dir(user_dir)  # not canonical any more: a component is a link
    assert (protected / "victim.conf").read_bytes() == ORIGINAL


def test_restore_into_a_swapped_folder_is_refused(cfg: Config, db, tmp_path: Path):
    protected, user_dir, bad = layout(tmp_path)
    v = QuarantineVault(cfg, db)
    item = v.quarantine(bad, 90, ["test"])
    (protected / "victim.conf").unlink()  # the attacker wants a new file there, as root
    shutil.rmtree(user_dir)
    os.symlink(protected, user_dir)
    with pytest.raises(QuarantineError, match="a link was put in its place"):
        v.restore(item.id)
    assert list(protected.iterdir()) == []
    # the file is still safe in the vault and can be restored where the operator chooses
    out = v.restore(item.id, to=tmp_path / "safe" / "victim.conf")
    assert out.read_bytes().startswith(b"X5O!P")


def test_restore_replaces_a_symlink_at_the_name_instead_of_following_it(cfg: Config, db, tmp_path: Path):
    protected, user_dir, bad = layout(tmp_path)
    v = QuarantineVault(cfg, db)
    item = v.quarantine(bad, 90, ["test"])
    bad.unlink()  # the placeholder
    os.symlink(protected / "victim.conf", bad)
    with pytest.raises(QuarantineError, match="not the Sentinel placeholder"):
        v.restore(item.id)
    v.restore(item.id, force=True)  # even forced, the link is replaced, its target is not written
    assert (protected / "victim.conf").read_bytes() == ORIGINAL
    assert not bad.is_symlink() and bad.read_bytes().startswith(b"X5O!P")
