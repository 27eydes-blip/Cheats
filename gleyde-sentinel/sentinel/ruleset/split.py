"""Split YARA source into rules, and find magic-byte gates in rule conditions.

Used at promote time to (a) leave rules the false-positive gate disabled out of
the compiled set and (b) group rules by the file type their condition requires,
so a scanned file only runs the groups its first bytes can satisfy.

Both are only applied when they are provably lossless:
* a rule is assigned to a type group only if its condition is
  ``<magic check> and ...`` at the top level (no top-level ``or``), so it cannot
  match a file without that magic;
* every group is recompiled and verified; anything that fails to compile on its
  own (cross-rule references, globals) falls back to the ``any`` group.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_RULE_HEAD = re.compile(r"\b((?:(?:private|global)\s+)*)rule\s+([A-Za-z_][A-Za-z0-9_]*)")


@dataclass
class RuleText:
    name: str
    private: bool
    global_: bool
    text: str

    @property
    def condition(self) -> str:
        m = re.search(r"\bcondition\s*:", self.text)
        if not m:
            return ""
        return self.text[m.end():self.text.rfind("}")]


def _skip_string(src: str, i: int) -> int:
    i += 1
    while i < len(src):
        if src[i] == "\\":
            i += 2
            continue
        if src[i] == '"':
            return i + 1
        i += 1
    return i


def _skip_regex(src: str, i: int) -> int:
    i += 1
    in_class = False
    while i < len(src):
        c = src[i]
        if c == "\\":
            i += 2
            continue
        if c == "[":
            in_class = True
        elif c == "]":
            in_class = False
        elif c == "/" and not in_class:
            return i + 1
        elif c == "\n":
            return i  # not a regex after all
        i += 1
    return i


def _prev_token(src: str, i: int) -> str:
    j = i - 1
    while j >= 0 and src[j] in " \t\r\n":
        j -= 1
    if j < 0:
        return ""
    if src[j] in "=(,":
        return src[j]
    k = j
    while k >= 0 and (src[k].isalnum() or src[k] == "_"):
        k -= 1
    return src[k + 1:j + 1]


def split_rules(src: str) -> tuple[str, list[RuleText]]:
    """Return (header: imports/includes, [rules]). Raises ValueError if braces don't balance."""
    rules: list[RuleText] = []
    header_parts: list[str] = []
    i, n = 0, len(src)
    last_end = 0
    while i < n:
        c = src[i]
        if src.startswith("//", i):
            j = src.find("\n", i)
            i = n if j < 0 else j + 1
            continue
        if src.startswith("/*", i):
            j = src.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if c == '"':
            i = _skip_string(src, i)
            continue
        m = _RULE_HEAD.match(src, i)
        if m and (i == 0 or not (src[i - 1].isalnum() or src[i - 1] == "_")):
            between = src[last_end:i]
            header_parts += re.findall(r'^\s*(?:import|include)\s+"[^"]*"', between, re.MULTILINE)
            j = src.find("{", m.end())
            if j < 0:
                raise ValueError(f"rule {m.group(2)}: no body")
            end = _match_brace(src, j)
            mods = m.group(1)
            rules.append(RuleText(m.group(2), "private" in mods, "global" in mods, src[i:end]))
            i = last_end = end
            continue
        i += 1
    header_parts += re.findall(r'^\s*(?:import|include)\s+"[^"]*"', src[last_end:], re.MULTILINE)
    return "\n".join(h.strip() for h in header_parts), rules


def _match_brace(src: str, i: int) -> int:
    depth = 0
    n = len(src)
    while i < n:
        c = src[i]
        if src.startswith("//", i):
            j = src.find("\n", i)
            i = n if j < 0 else j + 1
            continue
        if src.startswith("/*", i):
            j = src.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if c == '"':
            i = _skip_string(src, i)
            continue
        if c == "/" and _prev_token(src, i) in ("=", "matches", "(", ","):
            i = _skip_regex(src, i)
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    raise ValueError("unbalanced braces")


# ---- magic-byte gates -----------------------------------------------------------------
_HEX = r"0x0*([0-9a-fA-F]+)"
GATES: dict[str, list[re.Pattern[str]]] = {
    "pe": [re.compile(rf"uint16\s*\(\s*0\s*\)\s*==\s*{_HEX}"), re.compile(rf"uint16be\s*\(\s*0\s*\)\s*==\s*{_HEX}"),
           re.compile(r"pe\s*\.\s*is_pe\b")],
    "elf": [re.compile(rf"uint32\s*\(\s*0\s*\)\s*==\s*{_HEX}"), re.compile(rf"uint32be\s*\(\s*0\s*\)\s*==\s*{_HEX}")],
}
# (function, little/big endian value) -> group. Exact first-bytes checks only.
MAGIC_VALUES = {
    ("uint16", 0x5A4D): "pe", ("uint16be", 0x4D5A): "pe",
    ("uint32", 0x464C457F): "elf", ("uint32be", 0x7F454C46): "elf",
    ("uint32", 0xFEEDFACE): "macho", ("uint32", 0xFEEDFACF): "macho",
    ("uint32", 0xCEFAEDFE): "macho", ("uint32", 0xCFFAEDFE): "macho",
    ("uint32be", 0xFEEDFACE): "macho", ("uint32be", 0xFEEDFACF): "macho",
    ("uint32be", 0xCEFAEDFE): "macho", ("uint32be", 0xCFFAEDFE): "macho",
    ("uint32", 0xE011CFD0): "ole", ("uint32be", 0xD0CF11E0): "ole",
    ("uint32", 0x46445025): "pdf", ("uint32be", 0x25504446): "pdf",
    ("uint32", 0x04034B50): "zip", ("uint32be", 0x504B0304): "zip",
    ("uint16", 0x4B50): "zip", ("uint16be", 0x504B): "zip",
    ("uint32", 0x74725C7B): "rtf", ("uint32be", 0x7B5C7274): "rtf",
}
GROUPS = ("pe", "elf", "macho", "ole", "pdf", "zip", "rtf")
_MAGIC_TERM = re.compile(r"^\(*\s*(uint16|uint16be|uint32|uint32be)\s*\(\s*0\s*\)\s*==\s*0x([0-9a-fA-F]+)\s*\)*$",
                         re.IGNORECASE)
# Terms that are only true for a PE file (pe.* is undefined, hence false, for anything else).
_PE_TERMS = (re.compile(r"^\(*\s*pe\s*\.\s*is_pe\s*(==\s*1\s*)?\)*$"),
             re.compile(r"^\(*\s*\$[A-Za-z0-9_]*\s+at\s+pe\s*\.\s*entry_point\s*\)*$"))


def _top_level_split(s: str, word: str) -> list[str]:
    parts, depth, start, i = [], 0, 0, 0
    while i < len(s):
        c = s[i]
        if c == "(":
            depth += 1
        elif c == ")":
            depth -= 1
        elif depth == 0 and s.startswith(word, i) and (i == 0 or not (s[i - 1].isalnum() or s[i - 1] == "_")) \
                and (i + len(word) >= len(s) or not (s[i + len(word)].isalnum() or s[i + len(word)] == "_")):
            parts.append(s[start:i].strip())
            start = i + len(word)
            i = start
            continue
        i += 1
    parts.append(s[start:].strip())
    return parts


def _top_level_or(s: str) -> bool:
    return len(_top_level_split(s, "or")) > 1


def _strip_outer(s: str) -> str:
    while s.startswith("(") and s.endswith(")"):
        depth = 0
        for i, c in enumerate(s):
            depth += c == "("
            depth -= c == ")"
            if depth == 0 and i < len(s) - 1:
                return s  # the first paren closes before the end: not one wrapping pair
        s = s[1:-1].strip()
    return s


def gate_group(cond: str) -> str | None:
    """The file-type group a condition requires, or None if it could match any file.

    A rule belongs to a group only if its condition is a conjunction (no top-level
    ``or``) and at least one conjunct can only be true for that magic.
    """
    c = " ".join(re.sub(r"//[^\n]*|/\*.*?\*/", " ", cond, flags=re.DOTALL).split())
    c = re.sub(r'"(?:\\.|[^"\\])*"', '""', c)
    c = _strip_outer(c)
    if not c or _top_level_or(c):
        return None
    for term in _top_level_split(c, "and"):
        term = _strip_outer(term)
        if any(p.match(term) for p in _PE_TERMS):
            return "pe"
        m = _MAGIC_TERM.match(term)
        if m:
            g = MAGIC_VALUES.get((m.group(1).lower(), int(m.group(2), 16)))
            if g:
                return g
    return None


def group_of_data(head: bytes) -> str | None:
    """Group whose gate the data's first bytes satisfy (must mirror MAGIC_VALUES exactly)."""
    if head[:2] == b"MZ":
        return "pe"
    if head[:4] == b"\x7fELF":
        return "elf"
    if head[:4] in (b"\xfe\xed\xfa\xce", b"\xfe\xed\xfa\xcf", b"\xce\xfa\xed\xfe", b"\xcf\xfa\xed\xfe"):
        return "macho"
    if head[:4] == b"\xd0\xcf\x11\xe0":
        return "ole"
    if head[:4] == b"%PDF":
        return "pdf"
    if head[:2] == b"PK":
        return "zip"
    if head[:4] == b"{\\rt":
        return "rtf"
    return None
