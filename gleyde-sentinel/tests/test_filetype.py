"""Item 5: magic-byte typing, name/content mismatch, bounded archive inspection, Office macros."""
from __future__ import annotations

import gzip
import io
import os
import tarfile
import zipfile
from pathlib import Path

import pytest

from sentinel.config import Config
from sentinel.scanner import archive as A
from sentinel.scanner import filetype as T
from sentinel.scanner.checks import DECISIVE, EICAR
from sentinel.scanner.engine import Scanner
from sentinel.scanner.filetype import FileType, check_mismatch, sniff

PE = b"MZ\x90\x00" + b"\x00" * 60 + b"PE\x00\x00" + bytes(range(256)) * 4
ELF = b"\x7fELF\x02\x01\x01" + b"\x00" * 300
VBA_MARK = "_VBA_PROJECT".encode("utf-16-le")


def zbytes(members: dict[str, bytes], compression: int = zipfile.ZIP_DEFLATED) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression) as zf:
        for n, d in members.items():
            # Fixed timestamp: these bytes end up in parametrize ids, which must not depend on the clock
            # (pytest-xdist workers collecting in different seconds otherwise disagree on the test list).
            zf.writestr(zipfile.ZipInfo(n, date_time=(2020, 1, 1, 0, 0, 0)), d, compress_type=compression)
    return buf.getvalue()


def tbytes(members: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for n, d in members.items():
            ti = tarfile.TarInfo(n)
            ti.size = len(d)
            tf.addfile(ti, io.BytesIO(d))
    return buf.getvalue()


def scan_one(cfg: Config, path: Path, **overrides):
    for k, v in overrides.items():
        setattr(cfg.scanner, k, v)
    sc = Scanner(cfg.scanner, blocklist=set(), mount_table={}, threshold=cfg.quarantine.threshold, workers=0)
    return sc.scan_file(path)


def checks_of(res) -> dict[str, int]:
    return {f.check: f.points for f in res.findings}


# ---- typing --------------------------------------------------------------------------
@pytest.mark.parametrize("head,name,kind", [
    (PE, "a.bin", "pe"), (ELF, "a", "elf"), (b"\xcf\xfa\xed\xfe" + b"\0" * 8, "a", "macho"),
    (b"\xca\xfe\xba\xbe\x00\x00\x00\x02", "a", "macho"), (b"\xca\xfe\xba\xbe\x00\x00\x00\x37", "A.class", "other"),
    (b"#!/bin/sh\necho hi\n", "x", "script"), (b"echo hi\n", "x.sh", "script"), (b"\x00\x01echo", "x.sh", "other"),
    (T.OLE_MAGIC + b"\0" * 100, "a.doc", "office"), (b"{\\rtf1\\ansi", "a.rtf", "office"),
    (b"%PDF-1.7\n", "a.pdf", "pdf"), (b"junk\n%PDF-1.4", "a.pdf", "pdf"),
    (zbytes({"a": b"x"}), "a.zip", "archive"), (gzip.compress(b"x", mtime=0), "a.gz", "archive"),
    (tbytes({"a": b"x"}), "a.tar", "archive"), (b"7z\xbc\xaf\x27\x1c\0\0", "a.7z", "archive"),
    (b"hello world\n", "a.txt", "other"), (b"", "empty", "other"),
    (b"MZ is how the notes start\n", "a.txt", "other"),
    (b"MZ" + b"\x00" * 58 + (0x80).to_bytes(4, "little") + b"\x00" * 64 + b"PE\x00\x00", "x", "pe"),
])
def test_sniff(head: bytes, name: str, kind: str):
    assert sniff(head, name).kind == kind


@pytest.mark.parametrize("head,name,points", [
    (PE, "invoice.pdf", 60), (PE, "photo.jpg", 60), (PE, "notes.txt", 60), (ELF, "song.mp3", 60),
    (PE, "backup.zip", 60), (b"#!/bin/sh\n", "cat.png", 30), (b"#!/bin/sh\n", "doc.pdf", 30),
    (b"%PDF-1.4", "report.docx", 0), (zbytes({"a": b"b"}), "report.pdf", 0),
])
def test_mismatch_scores(head: bytes, name: str, points: int):
    f = check_mismatch(name, sniff(head, name))
    assert f is not None and f.points == points
    assert f.category == (T.TYPE if points else "info")


@pytest.mark.parametrize("head,name", [
    (PE, "setup.exe"), (PE, "tool"), (PE, "lib.dll"), (PE, "payload.dat"), (ELF, "libfoo.so.1"),
    (zbytes({"a": b"b"}), "report.docx"), (zbytes({"a": b"b"}), "app.jar"), (b"plain text", "a.txt"),
    (b"\x00\x01\x02data", "a.json"), (b"%PDF-1.4", "a.pdf"), (b"#!/bin/sh\n", "notes.txt.sh"),
    (b"#!/usr/bin/env python\n", "script.txt"),
])
def test_no_mismatch(head: bytes, name: str):
    assert check_mismatch(name, sniff(head, name)) is None


def test_disguised_pe_end_to_end(cfg: Config, tmp_path: Path):
    p = tmp_path / "invoice.pdf"
    p.write_bytes(PE)
    res = scan_one(cfg, p)
    assert res.filetype == "pe"
    assert checks_of(res)["type_mismatch"] == 60


# ---- archives --------------------------------------------------------------------------
def test_eicar_inside_zip_is_found(cfg: Config, tmp_path: Path):
    p = tmp_path / "bundle.zip"
    p.write_bytes(zbytes({"readme.txt": b"hello", "docs/test.com": EICAR}))
    res = scan_one(cfg, p)
    f = next(f for f in res.findings if f.check == "archive:eicar")
    assert f.category == DECISIVE and "bundle.zip!/docs/test.com" in f.reason
    assert res.score == 100 and res.filetype == "archive"


def test_name_tricks_inside_archives(cfg: Config, tmp_path: Path):
    p = tmp_path / "mail.zip"
    p.write_bytes(zbytes({"invoice.pdf.exe": PE, "photo.jpg": PE}))
    res = scan_one(cfg, p)
    c = checks_of(res)
    # Each member is judged on its own; the archive carries the strongest one, and the other is listed
    # at 0 points (two disguised members are not added into one bigger score).
    assert (c.get("archive:double_extension") == 60) != (c.get("archive:type_mismatch") == 60)
    other = next(f for f in res.findings if f.check == "archive_other_members")
    assert other.points == 0 and ("photo.jpg" in other.reason or "invoice.pdf.exe" in other.reason)


def test_tar_gz_members_are_inspected(cfg: Config, tmp_path: Path):
    p = tmp_path / "logs.tar.gz"
    p.write_bytes(gzip.compress(tbytes({"a/report.pdf": PE, "a/ok.txt": b"fine"})))
    res = scan_one(cfg, p)
    f = next(f for f in res.findings if f.check == "archive:type_mismatch")
    assert "logs.tar!/a/report.pdf" in f.reason


def test_plain_gzip_member(cfg: Config, tmp_path: Path):
    p = tmp_path / "x.txt.gz"
    p.write_bytes(gzip.compress(EICAR))
    assert "archive:eicar" in checks_of(scan_one(cfg, p))


def test_nesting_depth_is_limited(cfg: Config, tmp_path: Path):
    inner = zbytes({"deep.com": EICAR})
    two = zbytes({"l2.zip": inner})
    p = tmp_path / "l1.zip"
    p.write_bytes(zbytes({"l1b.zip": two}))
    res = scan_one(cfg, p, archive_max_depth=2)
    assert "archive:eicar" not in checks_of(res)
    too_deep = [f for f in res.findings if f.check == "archive_too_deep"]
    assert too_deep and "deeper than 2" in too_deep[0].reason and too_deep[0].points == 20
    assert "archive:eicar" in checks_of(scan_one(cfg, p, archive_max_depth=3))


def test_zip_bomb_ratio_is_refused(cfg: Config, tmp_path: Path):
    p = tmp_path / "bomb.zip"
    p.write_bytes(zbytes({"zeros.bin": b"\0" * (20 * 1024 * 1024)}))
    assert os.path.getsize(p) < 100_000
    res = scan_one(cfg, p)
    notes = [f.reason for f in res.findings if f.check == "archive_note"]
    assert any("compression ratio" in n and "not decompressed" in n for n in notes)
    assert res.score == 0


def test_total_and_member_limits(cfg: Config, tmp_path: Path):
    data = os.urandom(300_000)
    p = tmp_path / "big.zip"
    p.write_bytes(zbytes({f"m{i}.bin": data for i in range(5)}, zipfile.ZIP_STORED))
    res = scan_one(cfg, p, archive_max_member=100_000, archive_max_total=250_000)
    notes = " | ".join(f.reason for f in res.findings if f.check == "archive_note")
    assert "only the first part inspected" in notes and "inspection stopped" in notes


def test_gzip_bomb_is_bounded(cfg: Config, tmp_path: Path):
    p = tmp_path / "z.gz"
    p.write_bytes(gzip.compress(b"\0" * (40 * 1024 * 1024)))
    res = scan_one(cfg, p, archive_max_member=1024 * 1024)
    assert any("ratio" in f.reason or "larger than" in f.reason for f in res.findings if f.check == "archive_note")


def test_entry_limit(cfg: Config, tmp_path: Path):
    p = tmp_path / "many.zip"
    p.write_bytes(zbytes({f"f{i}.txt": b"x" for i in range(50)}))
    res = scan_one(cfg, p, archive_max_entries=10)
    assert any("more than 10 archive entries" in f.reason for f in res.findings)


def test_corrupt_archive_does_not_raise(cfg: Config, tmp_path: Path):
    p = tmp_path / "broken.zip"
    p.write_bytes(b"PK\x03\x04" + os.urandom(2000))
    res = scan_one(cfg, p)
    assert res.error is None
    assert any("could not be fully read" in f.reason for f in res.findings if f.check == "archive_note")


def test_archive_too_large_is_not_opened(cfg: Config, tmp_path: Path):
    p = tmp_path / "large.zip"
    p.write_bytes(zbytes({"a.com": EICAR, "pad.bin": os.urandom(200_000)}, zipfile.ZIP_STORED))
    res = scan_one(cfg, p, archive_max_bytes=100_000)
    assert "archive:eicar" not in checks_of(res)
    assert any("not inspected" in f.reason for f in res.findings)


def test_inspection_never_writes_to_disk(cfg: Config, tmp_path: Path, monkeypatch):
    work = tmp_path / "cwd"
    work.mkdir()
    monkeypatch.chdir(work)
    p = tmp_path / "x.tar"
    p.write_bytes(tbytes({"../../escape.txt": b"nope", "/abs.txt": b"nope", "ok/a.com": EICAR}))
    before = sorted(str(q) for q in tmp_path.rglob("*"))
    res = scan_one(cfg, p)
    assert "archive:eicar" in checks_of(res)
    after = sorted(str(q) for q in tmp_path.rglob("*") if "state" not in q.parts)
    assert [q for q in after if q not in before] == []
    assert not (tmp_path.parent / "escape.txt").exists()


def test_inspect_can_be_disabled(cfg: Config, tmp_path: Path):
    p = tmp_path / "bundle.zip"
    p.write_bytes(zbytes({"t.com": EICAR}))
    assert "archive:eicar" not in checks_of(scan_one(cfg, p, archive_inspect=False))


def test_worst_member_counts_once(cfg: Config, tmp_path: Path):
    p = tmp_path / "many_bad.zip"
    p.write_bytes(zbytes({f"x{i}.pdf.exe": PE for i in range(20)}))
    res = scan_one(cfg, p)
    assert sum(f.check == "archive:double_extension" for f in res.findings) == 1


# ---- Office macros -------------------------------------------------------------------
def ooxml(extra: dict[str, bytes]) -> bytes:
    return zbytes({"[Content_Types].xml": b"<Types/>", "word/document.xml": b"<w:document/>", **extra})


def test_docm_with_macros(cfg: Config, tmp_path: Path):
    p = tmp_path / "letter.docm"
    p.write_bytes(ooxml({"word/vbaProject.bin": T.OLE_MAGIC + VBA_MARK}))
    res = scan_one(cfg, p)
    assert res.filetype == "office"
    assert checks_of(res)["office_macros"] == A.SCORE_MACROS
    assert res.score < cfg.quarantine.threshold  # a signal, never a verdict on its own


def test_macros_in_macro_free_extension_score_more(cfg: Config, tmp_path: Path):
    p = tmp_path / "letter.docx"
    p.write_bytes(ooxml({"word/vbaProject.bin": T.OLE_MAGIC + VBA_MARK}))
    assert checks_of(scan_one(cfg, p))["office_macros"] == A.SCORE_MACROS_HIDDEN


def test_docx_without_macros(cfg: Config, tmp_path: Path):
    p = tmp_path / "letter.docx"
    p.write_bytes(ooxml({}))
    res = scan_one(cfg, p)
    assert res.filetype == "office" and res.score == 0 and "office_macros" not in checks_of(res)


def test_legacy_ole_macros(cfg: Config, tmp_path: Path):
    p = tmp_path / "old.xls"
    p.write_bytes(T.OLE_MAGIC + b"\0" * 500 + VBA_MARK + b"\0" * 100)
    assert checks_of(scan_one(cfg, p))["office_macros"] == A.SCORE_MACROS
    q = tmp_path / "clean.xls"
    q.write_bytes(T.OLE_MAGIC + b"\0" * 600)
    assert "office_macros" not in checks_of(scan_one(cfg, q))


def test_ole_doc_inside_zip(cfg: Config, tmp_path: Path):
    p = tmp_path / "attach.zip"
    p.write_bytes(zbytes({"invoice.doc": T.OLE_MAGIC + VBA_MARK}))
    assert "archive:office_macros" in checks_of(scan_one(cfg, p))


# ---- cache and YARA routing --------------------------------------------------------
def test_filetype_survives_the_cache(cfg: Config, tmp_path: Path):
    from sentinel.scanner.cache import ScanCache

    d = tmp_path / "d"
    d.mkdir()
    (d / "invoice.pdf").write_bytes(PE)
    for _ in range(2):
        sc = Scanner(cfg.scanner, blocklist=set(), mount_table={}, cache=ScanCache(cfg.data_dir / "c.db"))
        res = sc.scan(d)[0]
    assert res.cached and res.filetype == "pe" and checks_of(res)["type_mismatch"] == 60


def test_filetype_external_reaches_community_rules(cfg: Config, tmp_path: Path):
    pytest.importorskip("yara")
    from sentinel.scanner.yara_rules import YaraEngine
    from tests.rulesrepo import make_active

    mark = "-".join(["GLEYDE", "TYPE", "ROUTE"])
    act = make_active(cfg, {"t.yar": f'rule Pe_Typed {{ strings: $a = "{mark}" condition: filetype == "pe" and $a }}'})
    eng = YaraEngine([], community_dir=act)
    d = tmp_path / "d"
    d.mkdir()
    (d / "a.bin").write_bytes(PE + mark.encode())
    (d / "b.bin").write_bytes(b"text " + mark.encode())
    sc = Scanner(cfg.scanner, blocklist=set(), mount_table={}, yara=eng)
    res = {Path(r.path).name: r for r in sc.scan(d)}
    assert "yara:Pe_Typed" in checks_of(res["a.bin"])
    assert "yara:Pe_Typed" not in checks_of(res["b.bin"])


def test_inspector_unit_limits():
    lim = A.Limits(max_entries=3)
    data = zbytes({f"f{i}": b"x" for i in range(10)})
    found, st, ft = A.inspect(data, FileType("archive", "zip archive", "zip"), "a.zip", lim, lambda n, b: [])
    assert st.members == 4 and any("more than 3" in n for n in st.notes)
