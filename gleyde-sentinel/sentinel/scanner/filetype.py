"""File typing by magic bytes, and name/content mismatch signals.

Types: pe, elf, macho, script, office, pdf, archive, other. Only the first
bytes are looked at; nothing is parsed beyond fixed offsets and nothing is run.

A mismatch between what the name promises and what the bytes are is a strong
signal when an executable hides behind a document, media or archive extension
("invoice.pdf" that starts with MZ). Other mismatches are reported but score 0.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import PurePath

from sentinel.scanner.checks import Finding

PE, ELF, MACHO, SCRIPT, OFFICE, PDF, ARCHIVE, OTHER = "pe", "elf", "macho", "script", "office", "pdf", "archive", "other"
KINDS = (PE, ELF, MACHO, SCRIPT, OFFICE, PDF, ARCHIVE, OTHER)
EXECUTABLE_KINDS = {PE, ELF, MACHO}
TYPE = "type"  # finding category: the content contradicts the name

SCORE_EXEC_DISGUISED = 60
SCORE_SCRIPT_DISGUISED = 30

OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
SCRIPT_EXTENSIONS = {".sh", ".bash", ".zsh", ".py", ".pl", ".rb", ".php", ".ps1", ".psm1", ".bat", ".cmd",
                     ".js", ".jse", ".vbs", ".vbe", ".wsf", ".hta", ".lua", ".applescript", ".command"}
# What each extension promises. Extensions not listed promise nothing.
_DOC_EXT = {".pdf": {PDF}, ".rtf": {OFFICE},
            ".doc": {OFFICE}, ".xls": {OFFICE}, ".ppt": {OFFICE}, ".msg": {OFFICE}, ".pub": {OFFICE},
            ".docx": {OFFICE}, ".xlsx": {OFFICE}, ".pptx": {OFFICE}, ".docm": {OFFICE}, ".xlsm": {OFFICE},
            ".pptm": {OFFICE}, ".dotx": {OFFICE}, ".dotm": {OFFICE}, ".xltx": {OFFICE}, ".xltm": {OFFICE},
            ".odt": {ARCHIVE, OFFICE}, ".ods": {ARCHIVE, OFFICE}, ".odp": {ARCHIVE, OFFICE}}
_MEDIA_EXT = {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".tif", ".tiff", ".webp", ".ico", ".heic", ".svg",
              ".mp3", ".mp4", ".mov", ".avi", ".wav", ".mkv", ".flac", ".ogg", ".m4a", ".webm"}
_ARCHIVE_EXT = {".zip", ".rar", ".7z", ".gz", ".tgz", ".tar", ".bz2", ".xz", ".zst"}
_TEXT_EXT = {".txt", ".csv", ".md", ".log", ".json", ".xml", ".html", ".htm", ".ini", ".cfg", ".yaml", ".yml"}
DECOY_EXTENSIONS = set(_DOC_EXT) | _MEDIA_EXT | _ARCHIVE_EXT | _TEXT_EXT
EXPECTED: dict[str, set[str]] = {
    **_DOC_EXT,
    **{e: {OTHER} for e in _MEDIA_EXT},
    **{e: {ARCHIVE} for e in _ARCHIVE_EXT},
    **{e: {OTHER, SCRIPT} for e in _TEXT_EXT},
    ".exe": {PE}, ".dll": {PE}, ".scr": {PE}, ".sys": {PE}, ".cpl": {PE}, ".ocx": {PE}, ".efi": {PE},
}
# Office Open XML documents are zip files until the archive inspector looks inside.
_ZIP_IS_FINE = {".docx", ".xlsx", ".pptx", ".docm", ".xlsm", ".pptm", ".dotx", ".dotm", ".xltx", ".xltm",
                ".odt", ".ods", ".odp"}


@dataclass(frozen=True)
class FileType:
    kind: str
    detail: str
    container: str | None = None  # zip, tar, gzip, ole: something the inspector can open


def _textual(head: bytes) -> bool:
    return b"\x00" not in head[:4096]


def sniff(head: bytes, name: str = "") -> FileType:
    """Type from the first bytes (give at least 512 for tar detection)."""
    ext = PurePath(name).suffix.lower() if name else ""
    if head[:2] == b"MZ":
        # "MZ" alone is two letters of text: require the PE signature where e_lfanew points,
        # or at least binary content (a DOS-only MZ executable).
        lfanew = int.from_bytes(head[0x3C:0x40], "little") if len(head) >= 0x40 else -1
        if 0x40 <= lfanew <= len(head) - 4 and head[lfanew:lfanew + 4] == b"PE\x00\x00":
            return FileType(PE, "PE executable")
        if not _textual(head[:512]):
            return FileType(PE, "MZ/DOS executable")
    if head[:4] == b"\x7fELF":
        return FileType(ELF, "ELF executable")
    if head[:4] in (b"\xfe\xed\xfa\xce", b"\xfe\xed\xfa\xcf", b"\xce\xfa\xed\xfe", b"\xcf\xfa\xed\xfe"):
        return FileType(MACHO, "Mach-O executable")
    if head[:4] == b"\xca\xfe\xba\xbe":
        # Shared with Java class files: Mach-O fat headers hold a small arch count there.
        if len(head) >= 8 and int.from_bytes(head[4:8], "big") < 45:
            return FileType(MACHO, "Mach-O universal binary")
        return FileType(OTHER, "Java class file")
    if head[:8] == OLE_MAGIC:
        return FileType(OFFICE, "OLE2 compound document (legacy Office)", "ole")
    if head[:5] == b"{\\rtf":
        return FileType(OFFICE, "RTF document")
    if head[:4] == b"%PDF" or (b"%PDF-" in head[:1024] and ext == ".pdf"):
        return FileType(PDF, "PDF document")
    if head[:4] in (b"PK\x03\x04", b"PK\x05\x06"):
        return FileType(ARCHIVE, "zip archive", "zip")
    if head[:2] == b"\x1f\x8b":
        return FileType(ARCHIVE, "gzip data", "gzip")
    if len(head) >= 262 and head[257:262] == b"ustar":
        return FileType(ARCHIVE, "tar archive", "tar")
    for magic, label in ((b"7z\xbc\xaf\x27\x1c", "7-Zip archive"), (b"Rar!\x1a\x07", "RAR archive"),
                         (b"\xfd7zXZ\x00", "xz data"), (b"BZh", "bzip2 data"), (b"\x28\xb5\x2f\xfd", "zstd data")):
        if head.startswith(magic):
            return FileType(ARCHIVE, label)
    if head[:2] == b"#!":
        return FileType(SCRIPT, "script with shebang")
    if ext in SCRIPT_EXTENSIONS and _textual(head):
        return FileType(SCRIPT, f"{ext} script")
    return FileType(OTHER, "text" if head and _textual(head) else "data")


def check_mismatch(name: str, ft: FileType) -> Finding | None:
    """A finding when the extension promises a different type than the bytes."""
    ext = PurePath(name).suffix.lower()
    expected = EXPECTED.get(ext)
    if not expected or ft.kind in expected:
        return None
    if ft.kind == ARCHIVE and ft.container == "zip" and ext in _ZIP_IS_FINE:
        return None
    info = {"extension": ext, "detected": ft.kind, "detail": ft.detail}
    if ft.kind in EXECUTABLE_KINDS and ext in DECOY_EXTENSIONS:
        return Finding("type_mismatch", SCORE_EXEC_DISGUISED,
                       f"{ft.detail} disguised as {ext} (name and content disagree)", TYPE, info=info)
    if ft.kind == SCRIPT and ft.detail.startswith("script with shebang") and ext in (set(_DOC_EXT) | _MEDIA_EXT):
        return Finding("type_mismatch", SCORE_SCRIPT_DISGUISED,
                       f"script disguised as {ext} (name and content disagree)", TYPE, info=info)
    if ext in (".txt", ".csv", ".md", ".log", ".json", ".xml", ".ini", ".cfg", ".yaml", ".yml") and ft.kind != PE:
        return None  # text-ish names on data are too common to report
    return Finding("type_mismatch", 0, f"{ext} file is actually {ft.detail}", "info", info=info)
