--[[
	RateLimiter  (ModuleScript)
	Location: ServerScriptService > Server > RateLimiter

	Stops exploiters from spamming RemoteEvents. Each player gets a small
	bucket of "tokens" per action that refills over time.

	Usage:
		local limiter = RateLimiter.new(5, 1) -- 5 requests per 1 second
		if not limiter:Allow(player) then return end
]]

local Players = game:GetService("Players")

local RateLimiter = {}
RateLimiter.__index = RateLimiter

local allLimiters = {}

function RateLimiter.new(maxRequests: number, perSeconds: number)
	local self = setmetatable({
		Max = maxRequests,
		Refill = maxRequests / perSeconds, -- tokens per second
		Buckets = {},
	}, RateLimiter)
	table.insert(allLimiters, self)
	return self
end

function RateLimiter:Allow(player: Player): boolean
	local now = os.clock()
	local bucket = self.Buckets[player]
	if not bucket then
		bucket = { Tokens = self.Max, Last = now }
		self.Buckets[player] = bucket
	end
	bucket.Tokens = math.min(self.Max, bucket.Tokens + (now - bucket.Last) * self.Refill)
	bucket.Last = now
	if bucket.Tokens >= 1 then
		bucket.Tokens -= 1
		return true
	end
	return false
end

-- Free memory when players leave.
Players.PlayerRemoving:Connect(function(player)
	for _, limiter in ipairs(allLimiters) do
		limiter.Buckets[player] = nil
	end
end)

return RateLimiter
