#!/usr/bin/env python3
"""Every sound name used in the code must have a slot in Config.Sounds.

Finds keys passed to :Play("X"), Util.MakeSound("X", ...), soundAt("X", ...),
Sound = "X", and the sound argument of S.Notify / S.NotifyAll / S.Callout,
then checks they exist in src/ReplicatedStorage/Shared/Config.luau.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
config = (ROOT / "src/ReplicatedStorage/Shared/Config.luau").read_text(encoding="utf-8")
block = config[config.index("Config.Sounds = {"):]
block = block[: block.index("\n}\n")]
slots = set(re.findall(r"^\t(\w+) = \{ Id =", block, re.M))

patterns = [
    r':Play\("([A-Za-z]+)"\)',
    r'MakeSound\("([A-Za-z]+)"',
    r'soundAt\("([A-Za-z]+)"',
    r'Sound = "([A-Za-z]+)"',
    r'S\.Notify(?:All)?\([^\n]*?,\s*"(?:error|success|info|cash|event|capture|round)",\s*"([A-Za-z]+)"',
    r'S\.Callout\([^\n]*?,\s*"([A-Za-z]+)"(?:,|\))',
]
used = {}
for path in (ROOT / "src").rglob("*.luau"):
    text = path.read_text(encoding="utf-8")
    for pattern in patterns:
        for match in re.finditer(pattern, text):
            used.setdefault(match.group(1), set()).add(path.name)

missing = {k: v for k, v in used.items() if k not in slots}
print(f"[sounds] {len(slots)} slots in Config.Sounds, {len(used)} keys used in code")
if missing:
    for key, files in sorted(missing.items()):
        print(f"[sounds] MISSING slot '{key}' used in {', '.join(sorted(files))}")
    sys.exit(1)
unused = sorted(slots - set(used) - {"MusicLobby", "MusicCalm", "MusicBattle", "MusicFinal", "MusicBoss", "Wind", "Fireplace"})
if unused:
    print("[sounds] slots not referenced by a literal (may be used dynamically): " + ", ".join(unused))
print("[sounds] OK: every sound used in the code has a named slot")
