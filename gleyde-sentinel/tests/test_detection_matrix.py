"""Item 7: detection test matrix.

Harmless synthetic fixtures only (EICAR and marker strings assembled at run time,
so this file matches nothing itself). A small community ruleset is promoted the way
`rules promote` leaves it, type groups included, and the files go through the same
scanner `sentinel scan` builds. Every tier, every file-type route, archives,
disguises, decoys that must stay quiet, and EICAR.
"""
from __future__ import annotations

import gzip
import io
import os
import time
import zipfile
from pathlib import Path

import pytest

yara = pytest.importorskip("yara")

from sentinel.config import Config  # noqa: E402
from sentinel.core import build_scanner  # noqa: E402
from sentinel.ruleset.groups import build_groups  # noqa: E402
from sentinel.scanner import engine as E  # noqa: E402
from sentinel.scanner.checks import EICAR  # noqa: E402
from tests.rulesrepo import make_active  # noqa: E402


def mark(*parts: str) -> str:
    return "-".join(["GLEYDE", "MATRIX", *parts])


HIGH, SUSP, INFO, ROUTE = mark("HIGH"), mark("SUSP"), mark("INFO"), mark("ROUTE")
MAGIC = {  # route -> (YARA gate, bytes that satisfy it)
    "pe": ("uint16(0) == 0x5A4D", b"MZ\x90\x00" + b"\x00" * 60),
    "elf": ("uint32(0) == 0x464C457F", b"\x7fELF\x02\x01\x01\x00" + b"\x00" * 56),
    "macho": ("uint32(0) == 0xFEEDFACF", b"\xcf\xfa\xed\xfe" + b"\x00" * 60),
    "ole": ("uint32(0) == 0xE011CFD0", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 56),
    "pdf": ("uint32(0) == 0x46445025", b"%PDF-1.7\n" + b" " * 55),
    "zip": ("uint32(0) == 0x04034B50", b"PK\x03\x04" + b"\x00" * 60),
    "rtf": ("uint32(0) == 0x74725C7B", b"{\\rtf1\\ansi " + b" " * 52),
}
OLD = time.time() - 90 * 86400


def ruleset() -> dict[str, str]:
    routes = "\n".join(
        f'rule MAL_Matrix_Route_{t.capitalize()} {{ meta: description = "{t} route" author = "tests" '
        f'strings: $m = "{ROUTE}" condition: {gate} and $m }}' for t, (gate, _) in MAGIC.items())
    return {
        "tiers.yar": f'''
rule MAL_Matrix_Family {{ meta: description = "high-confidence test family" author = "tests"
    strings: $a = "{HIGH}" condition: $a }}
rule SUSP_Matrix_Marker {{ meta: description = "suspicious test marker" author = "tests"
    strings: $a = "{SUSP}" condition: $a }}
rule PUA_Matrix_Tool {{ meta: description = "informational test marker" author = "tests"
    strings: $a = "{INFO}" condition: $a }}
''',
        "routes.yar": routes,
    }


@pytest.fixture
def scanner_cfg(cfg: Config) -> Config:
    act = make_active(cfg, ruleset())
    build_groups(act)
    cfg.scanner.workers = 0
    return cfg


def zip_of(members: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for n, d in members.items():
            zf.writestr(n, d)
    return buf.getvalue()


# name -> (bytes, expected checks that must be present, quarantine?)
POSITIVE: dict[str, tuple[bytes, set[str], bool]] = {
    # tiers
    "tier_high.txt": (f"x {HIGH} x".encode(), {"yara:MAL_Matrix_Family"}, True),
    "tier_suspicious_alone.txt": (f"x {SUSP} x".encode(), {"yara:SUSP_Matrix_Marker"}, False),
    "tier_suspicious_plus_signal.jpg": (MAGIC["pe"][1] + SUSP.encode(), {"yara:SUSP_Matrix_Marker", "type_mismatch"},
                                        True),
    "tier_info.txt": (f"x {INFO} x".encode(), {"yara:PUA_Matrix_Tool"}, False),
    # disguise: a strong signal (60) plus "new executable" (20, a different kind of signal) reaches quarantine
    "invoice.pdf": (MAGIC["pe"][1] + b"\x00" * 300, {"type_mismatch"}, True),
    # archives
    "bundle.zip": (zip_of({"docs/readme.txt": b"hello", "bin/x.txt": HIGH.encode()}),
                   {"archive:yara:MAL_Matrix_Family"}, True),
    # Phase 3B: an archive that just arrived carrying an executable gets the same "new executable" signal as
    # the loose file would, so a disguised PE in a fresh zip is quarantined like invoice.pdf above.
    "mail.zip": (zip_of({"invoice.pdf.exe": MAGIC["pe"][1]}), {"archive:double_extension", "recent_executable"},
                 True),
    "letter.docm": (zip_of({"[Content_Types].xml": b"<Types/>", "word/vbaProject.bin":
                            MAGIC["ole"][1] + "_VBA_PROJECT".encode("utf-16-le")}), {"office_macros"}, False),
    # EICAR, plain and wrapped
    "eicar.com": (EICAR, {"eicar"}, True),
    "eicar_in.zip": (zip_of({"t.com": EICAR}), {"archive:eicar"}, True),
    "eicar.txt.gz": (gzip.compress(EICAR), {"archive:eicar"}, True),
}
for _t, (_gate, _magic) in MAGIC.items():  # one file per file-type route
    POSITIVE[f"route_{_t}.bin"] = (_magic + ROUTE.encode(), {f"yara:MAL_Matrix_Route_{_t.capitalize()}"}, True)
POSITIVE["route_script.sh"] = (b"#!/bin/sh\n# " + HIGH.encode() + b"\n", {"yara:MAL_Matrix_Family"}, True)

DECOYS: dict[str, bytes] = {
    "route_marker_without_magic.txt": f"no magic here {ROUTE}".encode(),
    "route_marker_wrong_magic.bin": MAGIC["elf"][1].replace(b"\x7fELF", b"\x7fELG") + ROUTE.encode(),
    "split_marker.txt": (HIGH[:10] + "\n" + HIGH[10:]).encode(),
    "mentions_mz_and_elf.txt": b"MZ headers and ELF files are discussed here; also %PDF and PK.\n",
    "mz_initials.csv": b"MZ,Mark Zed,2026\nAB,Anna Bee,2025\n",
    "photo.png": b"\x89PNG\r\n\x1a\n" + os.urandom(2000),
    "report.pdf": b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n",
    "report.docx": zip_of({"[Content_Types].xml": b"<Types/>", "word/document.xml": b"<w:document/>"}),
    "plain.zip": zip_of({"a.txt": b"just text", "b/c.txt": b"more text"}),
    "logs.tar.gz": gzip.compress(b"log line\n" * 1000),
    "tool": MAGIC["elf"][1] + b"\x00" * 500,
    "build.sh": b"#!/bin/sh\nmake all\n",
    "app.js": b"console.log('hello');\n",
    "data.json": b'{"MZ": 1, "ELF": 2}\n',
}


@pytest.fixture
def matrix_dir(tmp_path: Path) -> Path:
    d = tmp_path / "matrix"
    d.mkdir()
    for name, (data, _, _) in POSITIVE.items():
        (d / name).write_bytes(data)
    for name, data in DECOYS.items():
        p = d / name
        p.write_bytes(data)
        os.utime(p, (OLD, OLD))  # decoys are old: recency must not be what keeps them quiet or loud
    return d


def scan(cfg: Config, d: Path, workers: int = 0) -> dict[str, object]:
    sc = build_scanner(cfg, use_cache=False, workers=workers)
    assert sc.yara is not None and sc.yara.community is not None and sc.yara.community.groups
    return {Path(r.path).name: r for r in sc.scan(d)}


def checks(r) -> set[str]:
    return {f.check for f in r.findings if f.points > 0 or f.check.startswith(("yara:", "archive:", "office"))}


@pytest.mark.parametrize("name", sorted(POSITIVE))
def test_positive(scanner_cfg: Config, matrix_dir: Path, name: str):
    res = scan(scanner_cfg, matrix_dir)[name]
    _, expected, quarantine = POSITIVE[name]
    assert expected <= checks(res), (name, res.reasons)
    assert (res.score >= scanner_cfg.quarantine.threshold) == quarantine, (name, res.score, res.reasons)


@pytest.mark.parametrize("name", sorted(DECOYS))
def test_decoys_stay_quiet(scanner_cfg: Config, matrix_dir: Path, name: str):
    res = scan(scanner_cfg, matrix_dir)[name]
    assert res.score <= 5, (name, res.reasons)  # 5 = "compressed container, high entropy is expected" note
    assert not any(c.startswith(("yara:", "archive:")) or c in ("type_mismatch", "office_macros", "eicar")
                   for c in checks(res)), (name, res.reasons)


def test_each_route_matches_only_its_own_rule(scanner_cfg: Config, matrix_dir: Path):
    results = scan(scanner_cfg, matrix_dir)
    for t in MAGIC:
        yara_hits = {c for c in checks(results[f"route_{t}.bin"]) if c.startswith("yara:MAL_Matrix_Route_")}
        assert yara_hits == {f"yara:MAL_Matrix_Route_{t.capitalize()}"}, (t, yara_hits)


def test_tiers_are_reported(scanner_cfg: Config, matrix_dir: Path):
    results = scan(scanner_cfg, matrix_dir)
    tiers = {m["rule"]: m["tier"] for name in ("tier_high.txt", "tier_suspicious_alone.txt", "tier_info.txt")
             for m in results[name].yara_matches}
    assert tiers == {"MAL_Matrix_Family": "high", "SUSP_Matrix_Marker": "suspicious", "PUA_Matrix_Tool": "informational"}
    info = results["tier_info.txt"]
    assert info.score == 0 and info.yara_matches[0]["points"] == 0
    for m in results["tier_high.txt"].yara_matches:
        assert m["source"] == "testsrc" and m["reason"]


def test_pool_and_pruning_give_the_same_matrix(scanner_cfg: Config, matrix_dir: Path, monkeypatch):
    seq = scan(scanner_cfg, matrix_dir)
    monkeypatch.setattr(E, "POOL_MIN_FILES", 1)
    par = scan(scanner_cfg, matrix_dir, workers=2)
    assert {n: (r.score, sorted(checks(r))) for n, r in seq.items()} == \
           {n: (r.score, sorted(checks(r))) for n, r in par.items()}
    # without type groups (one compiled set) the matrix is identical too
    (scanner_cfg.rulesets_dir / "active" / "groups.json").unlink()
    sc = build_scanner(scanner_cfg, use_cache=False, workers=0)
    assert not sc.yara.community.groups
    flat = {Path(r.path).name: r for r in sc.scan(matrix_dir)}
    assert {n: (r.score, sorted(checks(r))) for n, r in seq.items()} == \
           {n: (r.score, sorted(checks(r))) for n, r in flat.items()}
