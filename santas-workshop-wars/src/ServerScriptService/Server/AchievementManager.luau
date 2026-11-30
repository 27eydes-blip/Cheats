--[[
	AchievementManager  (ModuleScript)
	Location: ServerScriptService > Server > AchievementManager

	25 achievements (Config.Achievements). Each watches one number in the
	player's save data (Wins, BestStreak, GiantsSlain…) and is earned once it
	reaches its Goal (GameMath.NewAchievements decides, so the tests check
	the same rule). Earning one:
	  * saves the time in data.Achievements[id],
	  * gives its XP + Snowflakes,
	  * awards the Roblox badge when BadgeId is set (TODO(ID) in Config),
	  * unlocks any cosmetic with Unlock = { Type = "Achievement" },
	  * sends an "Achievement" toast to the player (CalloutUI).
	Checked every few seconds and right after a profile loads (an old save
	that already qualifies gets its toasts, spaced out).
]]

local BadgeService = game:GetService("BadgeService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Safe = require(Shared:WaitForChild("Safe", 20))
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local AchievementManager = {}

local S
-- Players whose "after the loading screen" delay has passed. The loop skips
-- everyone else, so catch-up toasts are not shown behind the loading screen.
local ready: { [Player]: boolean } = {}
local FILE = "Server/AchievementManager.luau"

-- catchUp is true only for the first check after joining: an old save can
-- qualify for many achievements at once, and a toast per achievement would
-- flood the screen for 20+ seconds.
function AchievementManager:Check(player: Player, catchUp: boolean?)
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	data.Achievements = data.Achievements or {}
	local earned = GameMath.NewAchievements(data)
	local toastLimit = if catchUp and #earned > 3 then 2 else math.huge
	local toasted = 0
	for _, id in ipairs(earned) do
		local achievement = Config.GetAchievement(id)
		if achievement and not data.Achievements[id] then
			data.Achievements[id] = os.time()
			-- Captured now so each toast in a batch shows its own step (10, 11, 12).
			local count = GameMath.AchievementCount(data)
			if achievement.XP > 0 then
				S.DataManager:AddXP(player, achievement.XP)
			end
			data.Snowflakes = (data.Snowflakes or 0) + achievement.Snowflakes
			if achievement.BadgeId and achievement.BadgeId ~= 0 then
				task.spawn(function()
					pcall(function()
						BadgeService:AwardBadge(player.UserId, achievement.BadgeId)
					end)
				end)
			end
			-- Toasts spaced out so a catch-up batch is readable.
			toasted += 1
			if toasted <= toastLimit then
				task.delay((toasted - 1) * 1.4, function()
					if player.Parent then
						Remotes.Event("Achievement"):FireClient(player, {
							Id = id,
							Name = achievement.Name,
							Icon = achievement.Icon,
							Text = achievement.Text,
							XP = achievement.XP,
							Snowflakes = achievement.Snowflakes,
							Count = count,
							Total = #Config.Achievements,
						})
					end
				end)
			end
		end
	end
	if toasted > toastLimit then
		local extra = toasted - toastLimit
		task.delay(toastLimit * 1.4, function()
			if player.Parent then
				S.Notify(player, "Achievements!", "🏅 +" .. extra .. " more achievements unlocked! See the Achievements tab.", "success")
			end
		end)
	end
	if #earned > 0 then
		player:SetAttribute("AchievementCount", GameMath.AchievementCount(data))
		if S.ShopManager then
			S.ShopManager:CheckNewUnlocks(player) -- achievement-unlocked cosmetics
		end
		S.DataManager:Sync(player)
	end
end

function AchievementManager:Init(services)
	S = services
end

function AchievementManager:Start()
	S.DataManager.ProfileLoaded:Connect(function(player, data)
		player:SetAttribute("AchievementCount", GameMath.AchievementCount(data))
		task.delay(6, function() -- after the loading screen
			if player.Parent then
				ready[player] = true
				Safe.Call("AchievementManager", FILE, self.Check, self, player, true)
			end
		end)
	end)
	Safe.Loop("AchievementManager", FILE, 4, function()
		for _, player in ipairs(Players:GetPlayers()) do
			if ready[player] then
				Safe.Call("AchievementManager", FILE, self.Check, self, player)
			end
		end
	end)
	Players.PlayerRemoving:Connect(function(player)
		ready[player] = nil
	end)
end

return AchievementManager
