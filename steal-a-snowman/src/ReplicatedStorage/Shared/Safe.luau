--[[
	Safe  (ModuleScript)
	Location: ReplicatedStorage > Shared > Safe

	First-play reliability helpers, used by server and client:

		Safe.Log(system, file, err)              -> "[SAS] UnitManager (Server/UnitManager.luau): <err>"
		Safe.Call(system, file, fn, ...)         -> pcall + clear log, returns ok, result
		Safe.Loop(system, file, interval, fn)    -> forever loop that survives errors
		Safe.WaitFor(parent, name, timeout, system) -> WaitForChild with a timeout + log
		Safe.Require(parent, name, system)       -> require that never throws (nil on failure)
		Safe.NullModule(name)                    -> stand-in for a module that failed to load

	Repeated identical errors are logged at most once every 10 seconds so a
	broken loop can't flood the Output window.
]]

local Safe = {}

local lastLogged: { [string]: number } = {}

function Safe.Log(system: string, file: string?, err: any)
	local message = string.format("[SAS] %s (%s): %s", system, file or "?", tostring(err))
	local now = os.clock()
	if lastLogged[message] and now - lastLogged[message] < 10 then
		return
	end
	lastLogged[message] = now
	warn(message)
end

function Safe.Call(system: string, file: string?, fn: (...any) -> ...any, ...: any): (boolean, any)
	local ok, result = pcall(fn, ...)
	if not ok then
		Safe.Log(system, file, result)
	end
	return ok, result
end

-- Runs fn every `interval` seconds forever; an error is logged, never fatal.
function Safe.Loop(system: string, file: string?, interval: number, fn: () -> ())
	task.spawn(function()
		while true do
			task.wait(interval)
			local ok, err = pcall(fn)
			if not ok then
				Safe.Log(system, file, err)
			end
		end
	end)
end

-- WaitForChild that gives up after `timeout` seconds (default 10) and says so.
function Safe.WaitFor(parent: Instance?, name: string, timeout: number?, system: string?): Instance?
	if not parent then
		return nil
	end
	local child = parent:FindFirstChild(name) or parent:WaitForChild(name, timeout or 10)
	if not child then
		Safe.Log(system or "WaitFor", nil, parent:GetFullName() .. "." .. name .. " not found; using a fallback")
	end
	return child
end

-- A module that failed to load: any method call does nothing and returns nil,
-- so one broken system doesn't stop the others from starting.
function Safe.NullModule(name: string)
	return setmetatable({ __SASNull = true, Name = name }, {
		__index = function(_, _key)
			return function()
				return nil
			end
		end,
	})
end

-- require() that never throws. Returns the module, or nil (logged).
function Safe.Require(parent: Instance?, name: string, system: string?): any
	local moduleScript = Safe.WaitFor(parent, name, 20, system)
	if not moduleScript then
		return nil
	end
	local ok, result = pcall(require, moduleScript)
	if not ok then
		Safe.Log(system or name, name .. ".luau", "failed to load: " .. tostring(result))
		return nil
	end
	return result
end

return Safe
