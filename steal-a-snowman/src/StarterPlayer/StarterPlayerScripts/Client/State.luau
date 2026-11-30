--[[
	State  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > State

	The client's copy of its own profile (server snapshot, read-only: the
	server decides everything). UI modules read State.Profile and listen to
	State.Changed. Also tracks the server clock offset for countdowns.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local State = {}

State.Profile = nil :: any
State.Leaderboard = {} :: { any }
State.ClockOffset = 0 -- serverUnixTime - os.time() on this device

local changed = Instance.new("BindableEvent")
State.Changed = changed.Event

local function apply(snapshot)
	if type(snapshot) ~= "table" then
		return
	end
	State.Profile = snapshot
	if type(snapshot.ServerNow) == "number" then
		State.ClockOffset = snapshot.ServerNow - os.time()
	end
	changed:Fire(snapshot)
end

-- Server unix time (for HatchAt / LockedUntil countdowns).
function State.Now(): number
	return os.time() + State.ClockOffset
end

function State.Start()
	Remotes.Event("Profile").OnClientEvent:Connect(apply)
	Remotes.Event("Leaderboard").OnClientEvent:Connect(function(entries)
		if type(entries) == "table" then
			State.Leaderboard = entries
			changed:Fire(State.Profile)
		end
	end)
	task.spawn(function()
		for _ = 1, 20 do
			local ok, snap = pcall(function()
				return Remotes.Function("GetProfile"):InvokeServer()
			end)
			if ok and snap then
				apply(snap)
				return
			end
			task.wait(1)
		end
	end)
end

return State
