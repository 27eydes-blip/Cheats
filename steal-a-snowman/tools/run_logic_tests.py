#!/usr/bin/env python3
"""Run the TestHarness OUTSIDE Roblox with the standalone `luau` runtime.

The pure-logic modules (Config, GameMath, StealRules, Util, Remotes lists),
ServerScriptService/Tests/EconomySim and TestHarness are bundled into one
Luau file with a tiny Roblox stub (game:GetService, script.Parent:WaitForChild,
Color3, Random...), then executed.

Usage:
    python3 tools/run_logic_tests.py [path/to/luau]          # TestHarness
    python3 tools/run_logic_tests.py [path/to/luau] --econ   # economy sim report

Get `luau` from https://github.com/luau-lang/luau/releases (luau-ubuntu.zip,
luau-macos.zip or luau-windows.zip). Exit code 0 = every check passed.
"""
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent / "src"
SHARED = ROOT / "ReplicatedStorage" / "Shared"
MODULES = {
    "Config": SHARED / "Config.luau",
    "GameMath": SHARED / "GameMath.luau",
    "StealRules": SHARED / "StealRules.luau",
    "Util": SHARED / "Util.luau",
    "Remotes": SHARED / "Remotes.luau",
    "EconomySim": ROOT / "ServerScriptService" / "Tests" / "EconomySim.luau",
    "TestHarness": ROOT / "ServerScriptService" / "Tests" / "TestHarness.luau",
}

STUB = r'''
-- Minimal Roblox stub: just enough for pure-logic modules.
warn = function(...) print("WARN:", ...) end
local MODULES = {}
local function node(name)
    local n = { __name = name, Name = name }
    function n:WaitForChild(child) return node(child) end
    function n:FindFirstChild(child) return node(child) end
    function n:IsServer() return true end
    function n:IsStudio() return true end
    function n:IsClient() return false end
    return n
end
game = { GetService = function(_, name) return node(name) end }
local function req(obj)
    local name = type(obj) == "table" and obj.__name or tostring(obj)
    local m = MODULES[name]
    assert(m, "stub require: unknown module " .. tostring(name))
    if not m.loaded then
        m.value = m.fn()
        m.loaded = true
    end
    return m.value
end
local function color(r, g, b)
    local c = { R = r, G = g, B = b }
    function c:Lerp(o, t) return color(r + (o.R - r) * t, g + (o.G - g) * t, b + (o.B - b) * t) end
    function c:ToHex() return string.format("%02X%02X%02X", r * 255, g * 255, b * 255) end
    return c
end
-- Enum.Material.Ice -> { Name = "Ice" } (Config uses a few Enum values).
local function enumProxy(path, name)
    return setmetatable({ Name = name }, {
        __index = function(_, key) return enumProxy(path .. "." .. key, key) end,
        __tostring = function() return path end,
    })
end
Enum = enumProxy("Enum", "Enum")
Color3 = {
    new = function(r, g, b) return color(r or 0, g or 0, b or 0) end,
    fromRGB = function(r, g, b) return color((r or 0) / 255, (g or 0) / 255, (b or 0) / 255) end,
}
Random = {
    new = function(seed)
        local state = math.floor(seed or os.time()) % 2147483647
        if state <= 0 then state = state + 2147483646 end
        local r = {}
        local function nextRaw()
            state = (state * 16807) % 2147483647
            return state
        end
        function r:NextInteger(a, b) return a + nextRaw() % (b - a + 1) end
        function r:NextNumber(a, b)
            a = a or 0; b = b or 1
            return a + (nextRaw() / 2147483647) * (b - a)
        end
        return r
    end,
}
'''


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    econ = "--econ" in sys.argv
    luau = args[0] if args else "luau"
    parts = [STUB]
    for name, path in MODULES.items():
        source = path.read_text(encoding="utf-8")
        parts.append(
            f'MODULES["{name}"] = {{ fn = function()\n'
            f'local script = {{ Parent = node("Folder"), Name = "{name}" }}\n'
            f"local require = req\n{source}\nend }}\n"
        )
    if econ:
        parts.append(
            'for _, line in ipairs(req({ __name = "EconomySim" }).Report(20)) do print("[econ] " .. line) end\n'
        )
    else:
        parts.append(
            'local passed, failures = req({ __name = "TestHarness" }).Run()\n'
            'if #failures > 0 then error(#failures .. " check(s) failed", 0) end\n'
        )
    with tempfile.NamedTemporaryFile("w", suffix=".luau", delete=False, encoding="utf-8") as f:
        f.write("\n".join(parts))
        bundle = f.name
    result = subprocess.run([luau, bundle])
    return result.returncode


if __name__ == "__main__":
    sys.exit(main())
