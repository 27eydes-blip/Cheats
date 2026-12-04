"""Individual detection checks.

Every check works on bytes and file metadata only. Nothing here executes,
imports, parses-as-code or opens a file in any mode other than ``"rb"``.
"""

from __future__ import annotations

import math
import re
import stat
import time
from dataclasses import dataclass
from importlib import resources
from pathlib import Path

# The EICAR test string, assembled from two halves so this source file is not
# itself detected by anti-virus software on a developer's machine.
EICAR = (r"X5O!P%@AP[4\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*").encode("ascii")
EICAR_SHA256 = "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f"

# ---- scoring weights -----------------------------------------------------
SCORE_BLOCKLIST = 100
SCORE_EICAR = 100
SCORE_DOUBLE_EXT = 60
SCORE_SCR = 50
SCORE_SCRIPT_EXT = 15
SCORE_DROPPER_MARKER = 15
SCORE_DROPPER_MAX = 60
SCORE_HIGH_ENTROPY = 25
SCORE_HIGH_ENTROPY_CONTAINER = 5
SCORE_RECENT_EXEC = 20

# Extensions that make the final suffix "something that runs".
EXEC_EXTENSIONS = {
    ".exe", ".dll", ".scr", ".com", ".bat", ".cmd", ".pif", ".msi", ".ps1",
    ".js", ".jse", ".vbs", ".vbe", ".wsf", ".hta", ".lnk", ".jar", ".sh",
}
# Extensions that make a file look like a harmless document or media file.
DECOY_EXTENSIONS = {
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".rtf", ".csv",
    ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".mp3", ".mp4", ".mov", ".avi", ".wav",
    ".zip", ".rar", ".7z", ".html", ".htm", ".odt",
}
# Windows Script Host / JScript dropper family.
SCRIPT_DROPPER_EXTENSIONS = {".js", ".jse", ".vbs", ".vbe", ".wsf", ".hta"}
# Byte patterns (lower-case) commonly found in script droppers. Matched as bytes only.
DROPPER_MARKERS = (
    b"wscript.shell", b"activexobject", b"shell.application", b"scripting.filesystemobject",
    b"adodb.stream", b"msxml2.xmlhttp", b"winhttp.winhttprequest", b"powershell",
    b"cmd.exe", b"fromcharcode",
)

# Executable file-format magic numbers.
EXEC_MAGIC = (
    (b"MZ", "PE/DOS executable"),
    (b"\x7fELF", "ELF executable"),
    (b"\xfe\xed\xfa\xce", "Mach-O executable"),
    (b"\xfe\xed\xfa\xcf", "Mach-O executable"),
    (b"\xce\xfa\xed\xfe", "Mach-O executable"),
    (b"\xcf\xfa\xed\xfe", "Mach-O executable"),
    (b"\xca\xfe\xba\xbe", "Mach-O universal binary"),
)
# Formats that are high-entropy by nature (compressed / media containers).
CONTAINER_MAGIC = (
    b"PK\x03\x04", b"\x1f\x8b", b"\xff\xd8\xff", b"\x89PNG", b"GIF8", b"7z\xbc\xaf\x27\x1c",
    b"Rar!", b"\xfd7zXZ", b"BZh", b"OggS", b"ID3", b"RIFF", b"%PDF", b"\x28\xb5\x2f\xfd",
)

_HEX64 = re.compile(r"^[0-9a-f]{64}$")


@dataclass(frozen=True)
class Finding:
    check: str
    points: int
    reason: str


# ---- blocklist -----------------------------------------------------------
def parse_blocklist(text: str) -> set[str]:
    hashes: set[str] = set()
    for line in text.splitlines():
        token = line.split("#", 1)[0].strip().lower()
        if not token:
            continue
        token = token.split()[0]
        if _HEX64.match(token):
            hashes.add(token)
    return hashes


def load_blocklist(extra_path: str | Path | None = None) -> set[str]:
    """Bundled blocklist plus an optional local file."""
    text = resources.files("sentinel").joinpath("data/blocklist.txt").read_text(encoding="utf-8")
    hashes = parse_blocklist(text)
    if extra_path:
        p = Path(extra_path)
        if p.is_file():
            hashes |= parse_blocklist(p.read_text(encoding="utf-8", errors="replace"))
    return hashes


def check_blocklist(sha256: str, blocklist: set[str]) -> Finding | None:
    if sha256 in blocklist:
        return Finding("blocklist", SCORE_BLOCKLIST, "SHA-256 matches local blocklist")
    return None


# ---- EICAR ---------------------------------------------------------------
def check_eicar(sample: bytes) -> Finding | None:
    if EICAR in sample:
        return Finding("eicar", SCORE_EICAR, "contains EICAR anti-virus test string")
    return None


# ---- extensions ----------------------------------------------------------
def _suffixes(name: str) -> list[str]:
    # Path.suffixes, but tolerant of padding tricks like "invoice.pdf   .exe".
    parts = name.lower().split(".")
    return ["." + p.strip() for p in parts[1:] if p.strip()]


def check_extensions(path: Path, sample: bytes) -> list[Finding]:
    findings: list[Finding] = []
    sufs = _suffixes(path.name)
    if not sufs:
        return findings
    last = sufs[-1]
    if len(sufs) >= 2 and sufs[-2] in DECOY_EXTENSIONS and last in EXEC_EXTENSIONS:
        findings.append(
            Finding("double_extension", SCORE_DOUBLE_EXT,
                    f"double extension disguises executable ({sufs[-2]}{last})")
        )
    if last == ".scr":
        findings.append(Finding("scr", SCORE_SCR, "Windows screensaver (.scr) is a PE executable"))
    if last in SCRIPT_DROPPER_EXTENSIONS:
        findings.append(Finding("script_ext", SCORE_SCRIPT_EXT, f"script host file ({last})"))
        lowered = sample.lower()
        hits = [m.decode() for m in DROPPER_MARKERS if m in lowered]
        if hits:
            pts = min(SCORE_DROPPER_MAX, SCORE_DROPPER_MARKER * len(hits))
            findings.append(
                Finding("dropper_markers", pts, "script dropper markers: " + ", ".join(hits))
            )
    return findings


# ---- entropy -------------------------------------------------------------
def shannon_entropy(data: bytes) -> float:
    if not data:
        return 0.0
    counts = [0] * 256
    for b in data:
        counts[b] += 1
    n = len(data)
    ent = 0.0
    for c in counts:
        if c:
            p = c / n
            ent -= p * math.log2(p)
    return ent


def is_container(sample: bytes) -> bool:
    if any(sample.startswith(m) for m in CONTAINER_MAGIC):
        return True
    return len(sample) > 12 and sample[4:8] == b"ftyp"  # MP4/MOV/HEIC


def check_entropy(sample: bytes, size: int, threshold: float, min_size: int) -> Finding | None:
    if size < min_size or len(sample) < min_size:
        return None
    ent = shannon_entropy(sample)
    if ent < threshold:
        return None
    if is_container(sample):
        return Finding("high_entropy", SCORE_HIGH_ENTROPY_CONTAINER,
                       f"high entropy {ent:.2f} bits/byte (compressed/media container, expected)")
    return Finding("high_entropy", SCORE_HIGH_ENTROPY,
                   f"high entropy {ent:.2f} bits/byte (packed, encrypted or obfuscated?)")


# ---- executables ---------------------------------------------------------
def executable_kind(path: Path, sample: bytes, mode: int) -> str | None:
    for magic, label in EXEC_MAGIC:
        if sample.startswith(magic):
            return label
    if mode & (stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH):
        return "script with shebang" if sample.startswith(b"#!") else "file with execute permission"
    sufs = _suffixes(path.name)
    if sufs and sufs[-1] in EXEC_EXTENSIONS:
        return f"{sufs[-1]} file"
    return None


def check_recent_executable(path: Path, sample: bytes, mode: int, mtime: float,
                            recent_days: int, now: float | None = None) -> Finding | None:
    kind = executable_kind(path, sample, mode)
    if kind is None:
        return None
    now = time.time() if now is None else now
    age_days = (now - mtime) / 86400
    if age_days <= recent_days:
        return Finding("recent_executable", SCORE_RECENT_EXEC,
                       f"{kind} modified {max(age_days, 0):.1f} days ago (within {recent_days}d)")
    return None
