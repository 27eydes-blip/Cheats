"""Individual detection checks.

Every check works on bytes and file metadata only. Nothing here executes,
imports, parses-as-code or opens a file in any mode other than ``"rb"``.
"""

from __future__ import annotations

from typing import Any

import fnmatch
import math
import os
import re
import stat
import sys
import time
from dataclasses import dataclass, field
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
SCORE_DROPPER_MARKER = 20
SCORE_DROPPER_MAX = 60
SCORE_HIGH_ENTROPY = 25
SCORE_HIGH_ENTROPY_CONTAINER = 5
SCORE_RECENT_EXEC = 20
SCORE_ODD_LOCATION = 15

# Signal categories. Without a decisive finding (hash match, EICAR, or a YARA rule
# marked decisive), a score only reaches the quarantine threshold when at least
# two different categories fired: e.g. a suspicious name AND recent modification.
DECISIVE = "decisive"
NAME = "name"
CONTENT = "content"
LOCATION = "location"
RECENCY = "recency"
BEHAVIOR = "behavior"  # what a script would do (scanner/behavior.py)

# Extensions that make the final suffix "something that runs".
EXEC_EXTENSIONS = {
    ".exe", ".dll", ".scr", ".com", ".bat", ".cmd", ".pif", ".msi", ".ps1",
    ".js", ".jse", ".vbs", ".vbe", ".wsf", ".hta", ".lnk", ".jar", ".sh",
}
# Final extensions that Windows hides/runs, so "report.pdf<ext>" is a disguise.
# (.sh is deliberately absent: "notes.txt.sh" is not a Windows extension trick.)
DOUBLE_EXT_TARGETS = {
    ".exe", ".scr", ".com", ".bat", ".cmd", ".pif", ".msi", ".ps1",
    ".js", ".jse", ".vbs", ".vbe", ".wsf", ".hta", ".lnk", ".jar",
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
# Written as split literals (joined by Python at compile time) so this source file
# does not itself match the bundled Suspicious_Script_Dropper rule.
DROPPER_MARKERS = (
    b"wscript" b".shell", b"activex" b"object", b"shell" b".application", b"scripting" b".filesystemobject",
    b"adodb" b".stream", b"msxml2" b".xmlhttp", b"winhttp" b".winhttprequest", b"power" b"shell",
    b"cmd" b".exe", b"fromchar" b"code",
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
    category: str = CONTENT
    # Structured detail for reports (YARA: rule, tier, source, family). Not part of equality.
    info: dict[str, Any] | None = field(default=None, compare=False, hash=False)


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
        return Finding("blocklist", SCORE_BLOCKLIST, "SHA-256 matches local blocklist", DECISIVE)
    return None


# ---- EICAR ---------------------------------------------------------------
def check_eicar(sample: bytes) -> Finding | None:
    if EICAR in sample:
        return Finding("eicar", SCORE_EICAR, "contains EICAR anti-virus test string", DECISIVE)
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
    if len(sufs) >= 2 and sufs[-2] in DECOY_EXTENSIONS and last in DOUBLE_EXT_TARGETS:
        findings.append(
            Finding("double_extension", SCORE_DOUBLE_EXT,
                    f"double extension disguises executable ({sufs[-2]}{last})", NAME)
        )
    if last == ".scr":
        findings.append(Finding("scr", SCORE_SCR, "Windows screensaver (.scr) is a PE executable", NAME))
    # A script extension on its own scores nothing: only its content can.
    if last in SCRIPT_DROPPER_EXTENSIONS:
        hits = dropper_marker_cluster(sample.lower())
        if hits:
            pts = min(SCORE_DROPPER_MAX, SCORE_DROPPER_MARKER * len(hits))
            findings.append(
                Finding("dropper_markers", pts, "script dropper markers: " + ", ".join(hits), CONTENT)
            )
    return findings


DROPPER_WINDOW = 4096


def dropper_marker_cluster(lowered: bytes, window: int = DROPPER_WINDOW) -> list[str]:
    """The largest set of different dropper markers found within ``window`` bytes of each other.

    A dropper's markers sit together (create the shell object, fetch, write, run). A bundled JavaScript
    library mentions cmd.exe in its child-process code and fromCharCode in its string decoder, hundreds of
    kilobytes apart (seen on a real clean system: a 1 MB workflow bundle). Markers far apart count once.
    """
    found: list[tuple[int, bytes]] = []
    for m in DROPPER_MARKERS:
        i = lowered.find(m)
        n = 0
        while i >= 0 and n < 64:
            found.append((i, m))
            n += 1
            i = lowered.find(m, i + 1)
    found.sort()
    best: list[bytes] = []
    lo = 0
    for hi in range(len(found)):
        while found[hi][0] - found[lo][0] > window:
            lo += 1
        distinct = list(dict.fromkeys(m for _, m in found[lo:hi + 1]))
        if len(distinct) > len(best):
            best = distinct
    order = {m: k for k, m in enumerate(DROPPER_MARKERS)}
    return [m.decode() for m in sorted(best, key=order.__getitem__)]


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
                       f"{kind} modified {max(age_days, 0):.1f} days ago (within {recent_days}d)", RECENCY)
    return None


def check_recent_delivery(findings: list[Finding], mtime: float, recent_days: int,
                          now: float | None = None) -> Finding | None:
    """An archive that recently arrived carrying an executable or script: the same recency signal
    as the loose file would get (the member was dropped when the archive was)."""
    member = next((f for f in findings if f.check == "archive:executable_member"), None)
    if member is None:
        return None
    now = time.time() if now is None else now
    age_days = (now - mtime) / 86400
    if age_days <= recent_days:
        name = (member.info or {}).get("member", "member")
        return Finding("recent_executable", SCORE_RECENT_EXEC,
                       f"archive modified {max(age_days, 0):.1f} days ago delivers an executable or script "
                       f"({name})", RECENCY)
    return None


# ---- odd locations -------------------------------------------------------
def _posix_lower(path: str) -> str:
    return path.replace("\\", "/").lower()


def check_odd_location(path: Path, sample: bytes, mode: int, fragments: list[str]) -> Finding | None:
    """Executables and scripts living in temp, download or autostart folders."""
    if not fragments or executable_kind(path, sample, mode) is None:
        return None
    p = _posix_lower(str(path))
    for frag in fragments:
        f = _posix_lower(frag)
        if f and f in p:
            return Finding("odd_location", SCORE_ODD_LOCATION,
                           f"executable in an unusual location ({frag.strip('/')})", LOCATION)
    return None


# ---- protected install locations -----------------------------------------
# Folders under %SystemRoot% that ordinary users can write to (temp space, scheduled-task and spool folders,
# crypto key stores, tracing): never treated as protected.
_WIN_USER_WRITABLE = ("\\temp\\", "\\tasks\\", "\\tracing\\", "\\debug\\", "\\registration\\crmlog\\",
                      "\\spool\\", "\\microsoft\\crypto\\", "\\fxstmp\\", "\\com\\dmp\\", "\\pla\\",
                      "\\serviceprofiles\\", "\\appreadiness\\", "\\logs\\", "\\downloaded program files\\")
_POSIX_ROOTS = ("/usr/", "/bin/", "/sbin/", "/lib/", "/lib32/", "/lib64/", "/libx32/", "/opt/", "/snap/", "/boot/",
                "/System/", "/Library/", "/Applications/")


def _win_roots() -> list[str]:
    out = []
    for var, default in (("SystemRoot", "C:\\Windows"), ("ProgramFiles", "C:\\Program Files"),
                         ("ProgramFiles(x86)", "C:\\Program Files (x86)"), ("ProgramW6432", "")):
        v = os.environ.get(var, default)
        if v:
            out.append(v.rstrip("\\/").lower() + "\\")
    return out


def protected_location(path: str, platform: str | None = None) -> bool:
    """True when ``path`` is in an operating-system or program install folder that only an administrator (or
    root) can write. Windows: under %SystemRoot% or Program Files, minus the user-writable folders inside
    Windows. Linux and macOS: under a system root, AND the file and its folder are owned by root with no
    group or other write permission (so /usr/local made user-writable by a package manager does not count)."""
    platform = platform or sys.platform
    if platform.startswith("win"):
        p = path.replace("/", "\\").lower()
        if not any(p.startswith(r) for r in _win_roots()):
            return False
        return not any(w in p for w in _WIN_USER_WRITABLE)
    if not path.startswith(_POSIX_ROOTS):
        return False
    try:
        for st in (os.stat(path), os.stat(os.path.dirname(path) or "/")):
            if st.st_uid != 0 or st.st_mode & 0o022:
                return False
    except OSError:
        return False
    return True


# ---- second-signal gate --------------------------------------------------
def independent_signals(findings: list[Finding]) -> list[str]:
    """Strong signals from independent sources, one entry per source.

    Strong: a HIGH or SUSPICIOUS YARA match (on the file or an archive member), or a script
    behaviour. Sources: all YARA matches together are ONE source (several generic rules on one
    file are not several pieces of evidence: the tier cap already limits them), and each
    behaviour kind (download-and-execute, persistence, backup deletion, ...) is its own source.
    """
    keys: set[str] = set()
    where: dict[str, list[int] | None] = {}
    for f in findings:
        if f.points <= 0:
            continue
        info = f.info or {}
        if info.get("tier") in ("high", "suspicious"):
            keys.add("yara")
        elif f.category == BEHAVIOR and info.get("behavior"):
            key = "behavior:" + str(info["behavior"])
            keys.add(key)
            where[key] = info.get("at")
    # Two behaviours (and no YARA match) are one payload's work only when they are near each other. A large
    # admin module that installs an agent in one function and registers a scheduled task in another, 15 KB
    # away, is not a dropper (seen on a real clean system: Az.StackHCI's stackhci.ps1). A YARA match covers
    # the whole file, so it combines with a behaviour anywhere. Findings without offsets (older cache
    # entries, archive members, whole-file patterns) keep the old rule.
    if "yara" not in keys and len(where) >= 2 and all(where.values()):
        names = sorted(where)
        linked: set[str] = set()
        for i, a in enumerate(names):
            for b in names[i + 1:]:
                if _any_within(where[a] or [], where[b] or [], BEHAVIOR_COMBINE_WINDOW):
                    linked |= {a, b}
        keys -= set(names) - (linked or {names[0]})
    return sorted(keys)


BEHAVIOR_COMBINE_WINDOW = 8192


def _any_within(a: list[int], b: list[int], window: int) -> bool:
    return any(abs(x - y) <= window for x in a for y in b)


def gate_score(findings: list[Finding], threshold: int, protected: bool = False) -> tuple[int, str | None]:
    """Total score, capped just below ``threshold`` when only one kind of signal fired.

    Two strong, independent signals (``independent_signals``) are decisive together: the score
    is raised to at least ``threshold`` whatever their points add up to.

    ``protected``: the file is in an operating-system or program install folder that only an administrator
    can write (``protected_location``). There, weak heuristics (a lure-style name, a recent change, high
    entropy, dropper words in a script) describe ordinary installed software as often as malware, so they
    may flag a file for review but never quarantine it: only a decisive finding or two strong independent
    signals can. Found on real clean systems in CI: Windows screensavers in System32, icon files in the
    Windows Installer cache, Microsoft AJAX libraries and Visual Studio wizards, all updated days before.
    """
    total = min(100, sum(f.points for f in findings))
    scoring = [f for f in findings if f.points > 0]  # 0-point findings (informational) are never a signal
    if len(independent_signals(scoring)) >= 2:
        return max(total, threshold), None
    if total < threshold or any(f.category == DECISIVE for f in scoring):
        return total, None
    if protected:
        return threshold - 1, ("in a system install folder only an administrator can write: weak signals "
                               f"alone do not quarantine here; needs two strong independent signals to reach {threshold}")
    categories = {f.category for f in scoring}
    if len(categories) >= 2:
        return total, None
    only = next(iter(categories))
    return threshold - 1, (f"only one kind of signal ({only}); needs a second signal "
                           f"(entropy, location, recent change, hash match) to reach {threshold}")


# ---- allowlist -----------------------------------------------------------
class Allowlist:
    """Trusted hashes and paths.

    File format, one entry per line (``#`` starts a comment)::

        sha256:<64 hex>            trusted file content (bare 64-hex also works)
        path:/opt/vendor/tool      exact file, or a glob such as path:/opt/vendor/*.so
        path:/opt/vendor/          trailing slash: that directory and everything below it

    Hash entries never override the blocklist. Path entries are not even opened,
    so prefer hashes: anything dropped into an allowlisted path is ignored.
    """

    def __init__(self, hashes: set[str] | None = None, globs: list[str] | None = None,
                 prefixes: list[str] | None = None) -> None:
        self.hashes = hashes or set()
        self.globs = globs or []
        self.prefixes = prefixes or []

    @classmethod
    def parse(cls, text: str) -> "Allowlist":
        al = cls()
        for line in text.splitlines():
            entry = line.split("#", 1)[0].strip()
            if not entry:
                continue
            kind, _, value = entry.partition(":")
            if kind.lower() == "sha256" and _HEX64.match(value.strip().lower()):
                al.hashes.add(value.strip().lower())
            elif kind.lower() == "path" and value.strip():
                v = value.strip()
                if v.endswith(("/", "\\")):
                    al.prefixes.append(os.path.normcase(os.path.abspath(v)))
                else:
                    # Anchored entries (/srv/*.bin, C:\\tools\\*.exe) get the drive on Windows, like the
                    # paths they are matched against; a bare pattern (*.tmp) matches anywhere.
                    anchored = os.path.isabs(v) or v.startswith(("/", "\\"))
                    al.globs.append(os.path.normcase(os.path.abspath(v) if anchored else v))
            elif _HEX64.match(entry.lower()):
                al.hashes.add(entry.lower())
        return al

    @classmethod
    def load(cls, path: str | Path | None) -> "Allowlist":
        if path and Path(path).is_file():
            return cls.parse(Path(path).read_text(encoding="utf-8", errors="replace"))
        return cls()

    def match_dir(self, path: str | Path) -> str | None:
        p = os.path.normcase(os.path.abspath(path))
        for pre in self.prefixes:
            if p == pre or p.startswith(pre.rstrip(os.sep) + os.sep):
                return "path:" + pre + os.sep
        return None

    def match_path(self, path: str | Path) -> str | None:
        hit = self.match_dir(path)
        if hit:
            return hit
        p = os.path.normcase(os.path.abspath(path))
        for g in self.globs:
            if fnmatch.fnmatchcase(p, g):
                return "path:" + g
        return None
