"""Behaviour patterns in scripts (Phase 3B item 3).

A script is read as text, lightly de-obfuscated, and checked for what it would *do*:

* ``download_execute``  fetches something from the network AND runs code
* ``encoded_launch``    starts PowerShell with an encoded command, or decodes base64 and runs it
* ``persistence``       makes itself start again (Run keys, scheduled tasks, services, launchd, cron)
* ``backup_deletion``   deletes shadow copies, backup catalogs or recovery options
* ``credential_theft``  credential-dumping tool commands, LSASS dumps, SAM hive export
* ``defense_evasion``   turns off Defender features, adds exclusions, clears event logs
* ``memory_load``       loads code straight into memory: .NET Assembly.Load / AppDomain.Load of bytes,
                        RWX memory plus a thread or function-pointer call, BinaryFormatter
                        ``Deserialize_2`` (DotNetToJScript), Linux ``memfd_create`` plus exec (Phase 3C)

Loading code into memory also counts as *running* it for ``download_execute``: a script that downloads
bytes and loads them in memory has downloaded and run code, without ever writing an .exe to disk.

Each behaviour found is one finding (category ``behavior``). One behaviour alone flags a
script. Two different behaviours, or a behaviour plus a suspicious YARA match, count as two
independent signals (see ``checks.gate_score``).

Only script files are analysed: script extensions, or a ``#!`` first line. Nothing here
runs, imports or evaluates the text. Every pattern is assembled from pieces at import time,
so this source file does not itself match the YARA rules that look for the same commands.
"""

from __future__ import annotations

import bisect
import re
from pathlib import Path

from sentinel.scanner.checks import BEHAVIOR, Finding

SCORE_BEHAVIOR = 35

# PowerShell, batch, Windows Script Host, HTML application, Unix shells. Not Python, Ruby
# or Perl: their ordinary programs download and run things all the time.
# Not .psd1: a PowerShell data file is a restricted-language hashtable (module manifests list the commands a
# module exports, such as New-Service and Clear-EventLog) and cannot run commands (seen on real Windows: the
# built-in Microsoft.PowerShell.Management manifest matched persistence and defence evasion).
SCRIPT_EXTENSIONS = {".ps1", ".psm1", ".bat", ".cmd", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh",
                     ".hta", ".sh", ".bash", ".zsh", ".command", ".ksh"}
MAX_TEXT = 2 * 1024 * 1024


def _j(*parts: str) -> str:
    return "".join(parts)


def _rx(*alternatives: str) -> re.Pattern[str]:
    return re.compile("|".join(f"(?:{a})" for a in alternatives), re.IGNORECASE | re.DOTALL)


_EXE = r"(?:\.exe)?"
_DOWNLOAD = _rx(
    _j("download", "(?:string|file|data)"), _j("invoke-", "webrequest"), r"\biwr\b", _j("invoke-", "restmethod"),
    r"\birm\b\s+['\"]?https?:", _j("net\\.", "web", "client"), _j("msxml2\\.", "(?:server)?", "xmlhttp"),
    _j("winhttp\\.", "winhttp", "request"), _j("bits", "admin") + _EXE + r"\s[^\n]*/transfer", _j("start-", "bits", "transfer"),
    _j("cert", "util") + _EXE + r"\s[^\n]*-url" + "cache", r"\bcurl\b[^\n]*https?://", r"\bwget\b[^\n]*https?://",
    _j("system\\.net\\.", "http\\.", "httpclient"), r"\bfetch\(\s*['\"]https?://",
)
_EXECUTE = _rx(
    _j("invoke-", "expression"), r"(?<![\w-])i" r"ex\b", _j("start-", "process"), r"\.ru" r"n\s*\(",
    _j("shell", "execute"), r"\bcmd" + _EXE + r"\s+/[ck]\b", r"\|\s*(?:ba|z|k)?sh\b", _j("rundll", "32"),
    _j("regsvr", "32"), _j("ms", "hta"), r"\bchmod\s+\+x\b[^\n]*&&",
)
# In-memory loading. Assembly.Load / AppDomain.Load only when the argument is NOT a string literal: loading a
# framework assembly by name (Load("System.Web, Version=...")) is ordinary admin scripting, and so are
# LoadWithPartialName and Add-Type, which these patterns do not match.
_MEMORY = _rx(
    _j("assembly\\]::", "load") + r"\s*\(\s*(?!['\"])",
    _j("current", "domain\\.", "load") + r"\s*\(\s*(?!['\"])",
    r"\A(?=[\s\S]*\b" + _j("virtual", "alloc") + r"(?:ex)?\b)(?=[\s\S]*\b(?:" + _j("create", "(?:remote)?", "thread")
    + "|" + _j("getdelegatefor", "functionpointer") + "|" + _j("rtlmove", "memory") + "|" + _j("queueuser", "apc")
    + r")\b)",
    r"\b" + _j("deserialize", "_2") + r"\b",
    _j("memfd", "_create") + r"[\s\S]{0,800}?(?:/proc/self/fd/|\bfexecve\b|\bexecv)",
    _j("invoke-", "reflective", "pe", "injection"),
)
_RUN = _rx(_EXECUTE.pattern, _MEMORY.pattern)  # running code: launched, or loaded into memory
_ENCODED = _rx(
    r"\b(?:power" r"shell|pwsh)" + _EXE + r"\b[^\n]{0,200}?\s[-/]e(?:c|nc|nco|ncod|ncode|ncoded|ncodedc|"
    r"ncodedco|ncodedcom|ncodedcomm|ncodedcomma|ncodedcomman|ncodedcommand)?\s+['\"]?[a-z0-9+/=]{40,}",
    _j("from", "base64", "string") + r"[^\n]{0,300}(?:\bi" r"ex\b|" + _j("invoke-", "expression") + ")",
    r"(?:\bi" r"ex\b|" + _j("invoke-", "expression") + r")[^\n]{0,300}" + _j("from", "base64", "string"),
    r"\bbase64\s+(?:-d|--decode|-D)\b[^\n]*\|\s*(?:ba|z)?sh\b",
)
_PERSISTENCE = _rx(
    _j("current", "version") + r"\\run(?:once)?\b", _j("sch", "tasks") + _EXE + r"\s+/create",
    _j("register-", "scheduled", "task"), _j("new-", "scheduled", "task", "action"),
    r"\bsc" + _EXE + r"\s+create\b", _j("new-", "service") + r"\b", _j("__event", "filter"),
    _j("commandline", "event", "consumer"), r"\\start menu\\programs\\startup\\",
    r"/library/launch(?:agents|daemons)/", r"\blaunchctl\s+(?:load|bootstrap)\b", r"\|\s*crontab\s+-(?:\s|$)", r"/etc/cron\.", r"\bsystemctl\s+enable\b", _j("winlogon", r"\\", "userinit"),
)
_BACKUP = _rx(
    _j("vss", "admin") + _EXE + r"\s+(?:delete\s+shadows|resize\s+shadowstorage)",
    _j("wmic") + _EXE + r"\s+shadowcopy\s+delete", _j("win32_", "shadow", "copy") + r"[^\n]{0,200}\bdelete\b",
    _j("wb", "admin") + _EXE + r"\s+delete\s+(?:catalog|systemstatebackup|backup)",
    _j("bcd", "edit") + _EXE + r"[^\n]{0,80}recoveryenabled\s+no",
    _j("bcd", "edit") + _EXE + r"[^\n]{0,80}bootstatuspolicy\s+ignoreallfailures",
    _j("disk", "shadow") + r"[^\n]{0,200}delete\s+shadows", r"\btmutil\s+delete\b",
)
_CREDENTIAL = _rx(
    _j("sekur", "lsa::"), _j("lsa", "dump::"), _j("invoke-", "mimi", "katz"), _j("kerberos::", "(?:golden|ptt)"),
    _j("coms", "vcs") + r"(?:\.dll)?[,\s]+(?:#24|minidump)", _j("proc", "dump") + r"(?:64)?" + _EXE + r"\s[^\n]*lsass",
    _j("reg") + _EXE + r"\s+save\s+hklm\\(?:sam|security)\b",
)
_EVASION = _rx(
    _j("set-", "mp", "preference") + r"[^\n]*-disable(?:realtimemonitoring|behaviormonitoring|ioavprotection|"
    r"scriptscanning)\s+(?:\$true|1)",
    _j("add-", "mp", "preference") + r"[^\n]*-exclusion(?:path|process|extension)",
    _j("amsi", "init", "failed"), _j("amsi", "utils"), _j("wev", "tutil") + _EXE + r"\s+cl\b",
    _j("clear-", "event", "log"),
)

BEHAVIOURS: dict[str, tuple[str, list[re.Pattern[str]]]] = {
    "download_execute": ("downloads from the network and runs code", [_DOWNLOAD, _RUN]),
    "encoded_launch": ("launches an encoded or base64-decoded command", [_ENCODED]),
    "persistence": ("sets itself up to start again (autorun, scheduled task, service, launchd or cron)",
                    [_PERSISTENCE]),
    "backup_deletion": ("deletes shadow copies, backup catalogs or recovery options", [_BACKUP]),
    "credential_theft": ("credential-dumping commands (LSASS, SAM, credential tools)", [_CREDENTIAL]),
    "defense_evasion": ("turns off security features or clears logs", [_EVASION]),
    "memory_load": ("loads code straight into memory (reflection, executable memory, memfd)", [_MEMORY]),
}

# Obfuscation that does not change what a script does: cmd's ^ escapes, PowerShell back-ticks,
# string concatenation ("Down"+"loadString"), and runs of whitespace.
_CONCAT = re.compile(r"""(['"])\s*\+\s*\1""")
_WS = re.compile(r"[ \t]+")


def is_script(name: str, sample: bytes) -> bool:
    suffix = Path(name).suffix.lower()
    return suffix in SCRIPT_EXTENSIONS or sample.startswith(b"#!")


def normalise(sample: bytes) -> str | None:
    """The script's text with trivial obfuscation removed, or None if it is not text."""
    head = sample[:MAX_TEXT]
    if not head or head.count(b"\x00") > len(head) // 20:  # UTF-16 or binary
        try:
            if head[:2] in (b"\xff\xfe", b"\xfe\xff"):
                head = head.decode("utf-16").encode("utf-8")
            else:
                return None
        except UnicodeDecodeError:
            return None
    text = head.decode("utf-8", errors="replace")
    text = text.replace("^", "").replace("`", "")
    text = _CONCAT.sub("", text)
    return _WS.sub(" ", text)


# Co-location (Phase 3D, from real clean systems). A behaviour made of several steps (download AND run)
# counts only when the steps are near each other: a dropper downloads and runs within a few lines, while a
# bundled JavaScript library has a download in one module and an unrelated process launch in another.
# Offsets are in the normalised text.
STEP_WINDOW = 2048
MAX_POSITIONS = 64


def _positions(pattern: re.Pattern[str], text: str) -> list[int] | None:
    """Start offsets of the pattern's matches; None means "anywhere" (a whole-file lookahead matched)."""
    out: list[int] = []
    for m in pattern.finditer(text):
        if m.end() == m.start():
            return None
        out.append(m.start())
        if len(out) >= MAX_POSITIONS:
            break
    return out


def _near(a: list[int], b: list[int], window: int) -> list[int]:
    """The offsets in ``a`` that have an offset of ``b`` within ``window``."""
    out = []
    for x in a:
        i = bisect.bisect_left(b, x - window)
        if i < len(b) and b[i] <= x + window:
            out.append(x)
    return out


def analyse(name: str, sample: bytes) -> list[Finding]:
    """Behaviour findings for a script (empty for anything that is not a script)."""
    if not is_script(name, sample):
        return []
    text = normalise(sample)
    if text is None:
        return []
    out = []
    for kind, (what, patterns) in BEHAVIOURS.items():
        at: list[int] | None = None
        ok = True
        for p in patterns:
            pos = _positions(p, text)
            if pos == []:
                ok = False
                break
            if pos is None:  # matched anywhere: no constraint on where the other steps are
                continue
            at = pos if at is None else _near(at, pos, STEP_WINDOW)
            if not at:
                ok = False
                break
        if ok:
            out.append(Finding(f"behavior:{kind}", SCORE_BEHAVIOR, f"script behaviour: {what}", BEHAVIOR,
                               info={"behavior": kind, "at": at[:16] if at else None}))
    return out
