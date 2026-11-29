#!/usr/bin/env python3
"""Runs ReplicatedStorage/Shared/TestHarness.luau outside Roblox: wraps Config, GameMath and TestHarness into one
Luau chunk with tiny stand-ins for script/require/Color3/Vector3/Enum, then runs it with a Luau runtime.
  python3 tools/run-tests.py <path-to-luau-runner>      (any binary that runs a .luau file)
"""
import os, sys, subprocess, tempfile
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'ReplicatedStorage', 'Shared')
mods = ['Config', 'GameMath', 'TestHarness']
prelude = r'''
local function ctor(name) return setmetatable({}, { __index = function(_, k) return function(...) return { __type = name, k = k, ... } end end }) end
Color3 = ctor("Color3"); Vector3 = ctor("Vector3"); Vector2 = ctor("Vector2"); UDim2 = ctor("UDim2"); CFrame = ctor("CFrame")
NumberRange = ctor("NumberRange"); ColorSequence = ctor("ColorSequence"); NumberSequence = ctor("NumberSequence")
BrickColor = ctor("BrickColor")
Enum = setmetatable({}, { __index = function(_, a) return setmetatable({}, { __index = function(_, b) return { Name = b, EnumType = a } end }) end })
local LOADED, FACTORY = {}, {}
local function fakeScript(name)
  local parent = { WaitForChild = function(self, n) return { __mod = n } end, FindFirstChild = function(self, n) return { __mod = n } end }
  return { Name = name, Parent = parent }
end
local realRequire = require
require = function(m)
  if type(m) == "table" and m.__mod then
    local n = m.__mod
    if LOADED[n] == nil then LOADED[n] = FACTORY[n](fakeScript(n)) end
    return LOADED[n]
  end
  return realRequire(m)
end
game = { GetService = function(_, s) return {} end }
'''
body = []
for m in mods:
    src = open(os.path.join(ROOT, m + '.luau')).read()
    body.append(f'FACTORY["{m}"] = function(script)\n{src}\nend\n')
runner = r'''
local TH = require({ __mod = "TestHarness" })
local passed, failed = TH.Run({ Config = require({ __mod = "Config" }), GameMath = require({ __mod = "GameMath" }) })
if failed > 0 then error(("%d test(s) failed"):format(failed)) end
'''
with tempfile.NamedTemporaryFile('w', suffix='.luau', delete=False) as f:
    f.write(prelude + '\n'.join(body) + runner)
    path = f.name
sys.exit(subprocess.call([sys.argv[1], path]))
