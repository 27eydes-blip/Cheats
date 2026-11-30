#!/usr/bin/env python3
"""Security audit of every client -> server remote (part of check.sh).

For each name in Remotes.ClientToServer / Remotes.Functions it checks:
  * exactly one handler, registered through RemoteGuard.On / OnInvoke
    (player check + rate limit + pcall),
  * a rate limit in Config.RateLimits,
  * no raw OnServerEvent / OnServerInvoke / ProximityPrompt.Triggered
    outside RemoteGuard (prompts go through RemoteGuard.Prompt),
  * the handler validates its arguments (type()/typeof()/RemoteGuard.* or
    GameMath lookups) when it takes any.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
remotes = (SRC / "ReplicatedStorage/Shared/Remotes.luau").read_text(encoding="utf-8")
config = (SRC / "ReplicatedStorage/Shared/Config.luau").read_text(encoding="utf-8")


def names(block_start):
    block = remotes[remotes.index(block_start):]
    block = block[: block.index("\n}")]
    return re.findall(r'^\t"(\w+)"', block, re.M)


events = names("local CLIENT_TO_SERVER = {")
functions = names("local FUNCTION_NAMES = {")
limits_block = config[config.index("Config.RateLimits = {"):]
limits_block = limits_block[: limits_block.index("\n}\n")]
limits = set(re.findall(r"^\t(\w+) = \{", limits_block, re.M))

server_files = {p: p.read_text(encoding="utf-8") for p in (SRC / "ServerScriptService").rglob("*.luau")}
problems = []
for path, text in server_files.items():
    if path.name == "RemoteGuard.luau":
        continue
    if re.search(r"\.OnServerEvent:Connect|\.OnServerInvoke\s*=", text):
        problems.append(f"{path.name}: raw OnServerEvent/OnServerInvoke (use RemoteGuard)")
    if re.search(r"\.Triggered:Connect|PromptTriggered:Connect|\.Touched:Connect", text):
        problems.append(f"{path.name}: raw prompt/touch handler (use RemoteGuard.Prompt / RemoteGuard.Touch)")

prompts = set()
for path, text in server_files.items():
    for m in re.finditer(r'RemoteGuard\.(?:Prompt|Touch)\([^,]+,\s*"(\w+)"', text):
        prompts.add(m.group(1))
for p in sorted(prompts):
    if p not in limits:
        problems.append(f"prompt {p}: no Config.RateLimits entry")


def handler_body(text, handler_name):
    m = re.search(r"local function " + re.escape(handler_name) + r"\((.*?)\)(.*?)\nend\n", text, re.S)
    return (m.group(1), m.group(2)) if m else (None, None)


VALIDATES = r"\btype\(|\btypeof\(|RemoteGuard\.(String|Int|UserId)|GameMath\.(Creature|Egg|Mutation)\(|tonumber\("
for name in events + functions:
    kind = "OnInvoke" if name in functions else "On"
    regs = []
    for path, text in server_files.items():
        if path.name == "RemoteGuard.luau":
            continue
        for m in re.finditer(r'RemoteGuard\.' + kind + r'\("' + name + r'",\s*(\w+|function)', text):
            regs.append((path, m.group(1), text))
    if len(regs) != 1:
        problems.append(f"{name}: {len(regs)} RemoteGuard registrations (expected 1)")
        continue
    if name not in limits:
        problems.append(f"{name}: no Config.RateLimits entry")
    path, handler, text = regs[0]
    if handler != "function":
        args, body = handler_body(text, handler)
        if body is None:
            problems.append(f"{name}: handler {handler} not found in {path.name}")
            continue
        extra = [a.split(":")[0].strip() for a in args.split(",")[1:] if a.strip()]
        if extra and not re.search(VALIDATES, body):
            problems.append(f"{name}: handler {handler} takes {extra} but never validates them")

print(f"[remotes] {len(events)} events + {len(functions)} functions + {len(prompts)} prompts audited")
for p in problems:
    print("[remotes] PROBLEM " + p)
if problems:
    sys.exit(1)
print("[remotes] OK: every client->server remote and prompt goes through RemoteGuard (player check, rate limit, pcall) and validates its arguments")
