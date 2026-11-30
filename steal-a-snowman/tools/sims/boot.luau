-- run_sim.py boot: run the real Main.server.luau with every manager.
-- task.spawn runs coroutines; task.wait yields them forever, so the
-- forever-loops start (and get one pass) without hanging the sim.
task.spawn = function(fn, ...)
    local co = coroutine.create(fn)
    local ok, err = coroutine.resume(co, ...)
    if not ok then error(err, 0) end
    return co
end
task.wait = function()
    if coroutine.isyieldable() then coroutine.yield() end
    return 0
end
task.delay = function(_, fn, ...) return task.spawn(fn, ...) end
local Players = game:GetService("Players")
local p = Instance.new("Player"); p.Name = "First"; p.DisplayName = "First"; p.UserId = 9
p.Parent = Players
local logs = {}
local realPrint = print
print = function(...) table.insert(logs, table.concat({ ... }, " ")); realPrint(...) end
local realWarn = warn
local warnings = {}
warn = function(...) table.insert(warnings, table.concat({ ... }, " ")) end
MAIN_SOURCE({ Name = "Main" })
print = realPrint
warn = realWarn
local started = false
for _, l in ipairs(logs) do if string.find(l, "started (10 managers)", 1, true) then started = true end end
for _, w in ipairs(warnings) do
    -- DataStores are unavailable in the mock; everything else is a real failure.
    assert(string.find(w, "DataStores unavailable", 1, true), "boot warning: " .. w)
end
assert(started, "Main reports 10 managers")
assert(workspace:FindFirstChild("Map") and workspace.Map:FindFirstChild("Bases"), "map built")
local rs = game:GetService("ReplicatedStorage")
assert(rs:FindFirstChild("Remotes") and rs.Remotes:FindFirstChild("BuyBelt") and rs.Remotes:FindFirstChild("GetProfile"), "remotes created")
assert(rs:FindFirstChild("GameState"), "GameState created")
assert(p:GetAttribute("BaseIndex") == 1, "the first player got base 1")
assert(workspace.Map.Bases.Base1:GetAttribute("OwnerId") == 9, "base owned")
assert(p:FindFirstChild("leaderstats"), "leaderstats")
print("[sim boot] OK: Main loads 10 managers with no warnings, map + remotes + GameState, a joining player gets a base")
