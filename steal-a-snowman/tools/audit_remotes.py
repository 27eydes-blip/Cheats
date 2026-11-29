#!/usr/bin/env python3
"""Security audit of every client -> server entry point (part of check.sh).

For each name in Remotes.ClientToServer / Remotes.Functions it checks:
  * exactly one handler, registered through RemoteGuard.On / OnInvoke
    (player check + rate limit + pcall),
  * a rate limit in Config.RateLimits,
  * the handler is a named function that validates its arguments
    (type() / typeof() / RemoteGuard.String / RemoteGuard.Int / Config.Get*)
    when it takes any.
For each name in Remotes.Prompts (ProximityPrompts):
  * at least one RemoteGuard.Prompt registration with a named handler,
  * a rate limit in Config.RateLimits.
And for the whole server:
  * no raw .OnServerEvent / .OnServerInvoke / prompt .Triggered connection
    outside RemoteGuard,
  * no RemoteEvent / RemoteFunction created outside Shared/Remotes,
  * no trading / gifting remote (the game is trading-free on purpose).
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
    block = block[: block.index("\n}\n")]
    return re.findall(r'^\t"(\w+)",', block, re.M)  # one name per line; comments are ignored


events = names("local CLIENT_TO_SERVER = {")
functions = names("local FUNCTION_NAMES = {")
prompts = names("local PROMPT_NAMES = {")
limits_block = config[config.index("Config.RateLimits = {"):]
limits_block = limits_block[: limits_block.index("\n}\n")]
limits = set(re.findall(r"^\t(\w+) = \{", limits_block, re.M))

server_files = {p: p.read_text(encoding="utf-8") for p in (SRC / "ServerScriptService").rglob("*.luau")}
all_files = {p: p.read_text(encoding="utf-8") for p in SRC.rglob("*.luau")}
problems = []

for path, text in server_files.items():
    if path.name == "RemoteGuard.luau":
        continue
    if re.search(r"\.OnServerEvent:Connect|\.OnServerInvoke\s*=", text):
        problems.append(f"{path.name}: raw OnServerEvent/OnServerInvoke (use RemoteGuard)")
    # A prompt's Triggered (not a TextChatCommand's) must go through RemoteGuard.Prompt.
    for m in re.finditer(r"(\w+)\.Triggered:Connect", text):
        if not re.search(r"command", m.group(1), re.I):
            problems.append(f"{path.name}: raw {m.group(1)}.Triggered:Connect (use RemoteGuard.Prompt)")

for path, text in all_files.items():
    if path.name == "Remotes.luau":
        continue
    if re.search(r'Instance\.new\("(RemoteEvent|RemoteFunction|UnreliableRemoteEvent)"\)', text):
        problems.append(f"{path.name}: creates a remote outside Shared/Remotes")

for name in events + functions:
    if re.search(r"trade|gift|give|send", name, re.I):
        problems.append(f"{name}: looks like a trading / gifting remote (the game is trading-free)")


def handler_body(text, handler_name):
    m = re.search(r"local function " + re.escape(handler_name) + r"\((.*?)\)(.*?)\nend\n", text, re.S)
    return (m.group(1), m.group(2)) if m else (None, None)


VALIDATION = r"\btype\(|\btypeof\(|RemoteGuard\.(String|Int)\(|Config\.Get\w+\(|tonumber\(|:GetAttribute\(|:IsDescendantOf\("

for name in events + functions:
    kind = "OnInvoke" if name in functions else "On"
    regs = []
    for path, text in server_files.items():
        if path.name == "RemoteGuard.luau":
            continue  # its docstring shows example registrations
        for m in re.finditer(r"RemoteGuard\." + kind + r'\("' + name + r'",\s*(\w+)', text):
            regs.append((path, m.group(1), text))
    if len(regs) != 1:
        problems.append(f"{name}: {len(regs)} RemoteGuard registrations (expected 1)")
        continue
    if name not in limits:
        problems.append(f"{name}: no Config.RateLimits entry")
    path, handler, text = regs[0]
    if handler == "function":
        problems.append(f"{name}: inline handler in {path.name} (use a named function so it can be audited)")
        continue
    args, body = handler_body(text, handler)
    if body is None:
        problems.append(f"{name}: handler {handler} not found in {path.name}")
        continue
    extra = [a.strip() for a in args.split(",")[1:] if a.strip()]
    if extra and not re.search(VALIDATION, body):
        problems.append(f"{name}: handler {handler} takes {extra} but never validates them")

for name in prompts:
    regs = []
    for path, text in server_files.items():
        if path.name == "RemoteGuard.luau":
            continue
        for m in re.finditer(r'RemoteGuard\.Prompt\("' + name + r'",\s*[\w.]+,\s*(\w+)', text):
            regs.append((path, m.group(1), text))
    if not regs:
        problems.append(f"{name}: no RemoteGuard.Prompt registration")
        continue
    if name not in limits:
        problems.append(f"{name}: no Config.RateLimits entry")
    for path, handler, text in regs:
        args, body = handler_body(text, handler)
        if body is None:
            problems.append(f"{name}: prompt handler {handler} not found in {path.name}")

used_prompt_names = set()
for text in server_files.values():
    used_prompt_names.update(re.findall(r'RemoteGuard\.Prompt\("(\w+)"', text))
for extra in sorted(used_prompt_names - set(prompts)):
    problems.append(f"{extra}: RemoteGuard.Prompt name is not listed in Remotes.Prompts")

print(f"[remotes] {len(events)} events + {len(functions)} functions + {len(prompts)} prompts audited")
for p in problems:
    print("[remotes] PROBLEM " + p)
if problems:
    sys.exit(1)
print("[remotes] OK: every client->server remote and prompt goes through RemoteGuard (player check, rate limit, pcall) with a named, validating handler; no trading remotes")
