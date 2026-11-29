--[[
	CameraFX  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > CameraFX

	Camera game feel:
	  * CameraFX:Shake(intensity, duration) - screen shake for big hits.
	    Applied AFTER the default camera each frame, so it never drifts.
	  * Round start: a sweeping pan from high above the Frozen Star Plaza
	    down to your character.
	  * Victory cutscene: the camera circles the winner (or the tree star)
	    with cinematic letterbox bars while the fireworks go off.
	Both can be turned off in Settings (Screen shake / Cutscenes).
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Theme = require(Shared:WaitForChild("Theme"))

local CameraFX = {}

local Client
local player = Players.LocalPlayer
local shakeIntensity = 0
local shakeStart = 0
local shakeEnd = 0
local cinematicToken = 0
local cinematicActive = false -- true while a cutscene owns the camera
local letterboxTop: Frame
local letterboxBottom: Frame
local random = Random.new()

--------------------------------------------------------------------------
-- Shake
--------------------------------------------------------------------------
function CameraFX:Shake(intensity: number, duration: number)
	if not Client.GraphicsSettings.ScreenShake then
		return
	end
	local now = os.clock()
	if now > shakeEnd or intensity > shakeIntensity then
		shakeIntensity = math.min(intensity, 1)
		shakeStart = now
	end
	shakeEnd = math.max(shakeEnd, now + duration)
end

-- Shake scaled by distance from the camera (nothing past `range`).
function CameraFX:ShakeAt(position: Vector3, intensity: number, duration: number, range: number)
	local camera = Workspace.CurrentCamera
	if not camera then
		return
	end
	local distance = (camera.CFrame.Position - position).Magnitude
	if distance < range then
		self:Shake(intensity * (1 - distance / range), duration)
	end
end

local function applyShake()
	local now = os.clock()
	if now >= shakeEnd or shakeIntensity <= 0 then
		shakeIntensity = 0
		return
	end
	local camera = Workspace.CurrentCamera
	if not camera then
		return
	end
	local life = math.clamp((shakeEnd - now) / math.max(0.01, shakeEnd - shakeStart), 0, 1)
	local strength = shakeIntensity * life
	local angle = math.rad(1.6) * strength
	camera.CFrame = camera.CFrame
		* CFrame.new(random:NextNumber(-0.25, 0.25) * strength, random:NextNumber(-0.25, 0.25) * strength, 0)
		* CFrame.Angles(random:NextNumber(-angle, angle), random:NextNumber(-angle, angle), 0)
end

--------------------------------------------------------------------------
-- Cinematics
--------------------------------------------------------------------------
local function letterbox(on: boolean)
	local info = TweenInfo.new(0.5, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
	local height = 0
	if on then
		height = 0.11
	end
	TweenService:Create(letterboxTop, info, { Size = UDim2.fromScale(1, height) }):Play()
	TweenService:Create(letterboxBottom, info, { Size = UDim2.fromScale(1, height) }):Play()
end

-- A cutscene takes the camera. (CameraSubject is left alone, so whatever the
-- spectate bar picks meanwhile is still the subject afterwards.)
local function takeCamera(camera: Camera)
	cinematicActive = true
	camera.CameraType = Enum.CameraType.Scriptable
	letterbox(true)
end

local function restoreCamera(token: number)
	if token ~= cinematicToken or not cinematicActive then
		return
	end
	cinematicActive = false
	local camera = Workspace.CurrentCamera
	if camera then
		camera.CameraType = Enum.CameraType.Custom
		-- Spectating: keep following the spectated player (SpectateController
		-- owns the subject). Otherwise: back to your own character.
		local spectate = Client.SpectateController
		local spectating = spectate and spectate:IsSpectating()
		local subject = camera.CameraSubject
		if not spectating or not (subject and subject:IsDescendantOf(Workspace)) then
			local character = player.Character
			local humanoid = character and character:FindFirstChildOfClass("Humanoid")
			if humanoid then
				camera.CameraSubject = humanoid
			end
		end
	end
	letterbox(false)
end

local function plazaCenter(): Vector3
	local map = Workspace:FindFirstChild("Map")
	local plaza = map and map:FindFirstChild("FrozenStarPlaza")
	if plaza and plaza:IsA("BasePart") then
		return Vector3.new(plaza.Position.X, Config.Map.GroundY, plaza.Position.Z)
	end
	return Vector3.new(0, Config.Map.GroundY, 0)
end

-- Round start: sweep from high above the plaza down to your character.
function CameraFX:RoundStartPan()
	if not Client.GraphicsSettings.Cutscenes or Client.SpectateController and Client.SpectateController:IsSpectating() then
		return
	end
	local camera = Workspace.CurrentCamera
	if not camera then
		return
	end
	cinematicToken += 1
	local token = cinematicToken
	task.spawn(function()
		task.wait(0.4) -- let the server teleport us home first
		local center = plazaCenter()
		local star = center + Vector3.new(0, Config.Map.CenterTreeHeight * 0.9, 0)
		local character = player.Character
		local root = character and character:FindFirstChild("HumanoidRootPart")
		if not root or not root:IsA("BasePart") then
			restoreCamera(token) -- hands back the camera if we cancelled another cutscene
			return
		end
		local home = root.Position
		local direction = Vector3.new(home.X - center.X, 0, home.Z - center.Z)
		if direction.Magnitude < 1 then
			direction = Vector3.new(0, 0, 1)
		end
		direction = direction.Unit

		if token ~= cinematicToken then
			return
		end
		takeCamera(camera)
		local shots = {
			{ CFrame.lookAt(center - direction * 120 + Vector3.new(0, 110, 0), star), 0 },
			{ CFrame.lookAt(center + direction * 60 + Vector3.new(0, 55, 0), star), 1.6 },
			{ CFrame.lookAt(home + direction * 22 + Vector3.new(0, 14, 0), home), 1.6 },
		}
		camera.CFrame = shots[1][1]
		for i = 2, #shots do
			if token ~= cinematicToken then
				return
			end
			local tween = TweenService:Create(camera, TweenInfo.new(shots[i][2], Enum.EasingStyle.Sine, Enum.EasingDirection.InOut), { CFrame = shots[i][1] })
			tween:Play()
			tween.Completed:Wait()
		end
		restoreCamera(token)
	end)
end

-- Victory: orbit the winner while fireworks go off.
function CameraFX:VictoryCutscene(winnerIds: { number }?)
	if not Client.GraphicsSettings.Cutscenes then
		return
	end
	local camera = Workspace.CurrentCamera
	if not camera then
		return
	end
	cinematicToken += 1
	local token = cinematicToken
	task.spawn(function()
		task.wait(0.6) -- the server gathers everyone at the plaza
		local focus = plazaCenter() + Vector3.new(0, Config.Map.CenterTreeHeight * 0.7, 0)
		local radius, height = 55, 25
		local winner = winnerIds and winnerIds[1] and Players:GetPlayerByUserId(winnerIds[1])
		local winnerRoot = winner and winner.Character and winner.Character:FindFirstChild("HumanoidRootPart")
		if winnerRoot and winnerRoot:IsA("BasePart") then
			focus = winnerRoot.Position + Vector3.new(0, 1.5, 0)
			radius, height = 13, 5
		end
		if token ~= cinematicToken then
			return
		end
		takeCamera(camera)
		local began = os.clock()
		local duration = 5.5
		local connection
		connection = RunService.RenderStepped:Connect(function()
			local t = os.clock() - began
			if token ~= cinematicToken or t > duration then
				connection:Disconnect()
				restoreCamera(token)
				return
			end
			local angle = t * 0.7
			local r = radius * (1 + 0.15 * math.cos(t * 0.8))
			local pos = focus + Vector3.new(math.cos(angle) * r, height + math.sin(t) * 1.5, math.sin(angle) * r)
			camera.CFrame = CFrame.lookAt(pos, focus)
		end)
	end)
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function CameraFX:Init(client)
	Client = client
	local gui = Instance.new("ScreenGui")
	gui.Name = "SWW_Cinematic"
	gui.IgnoreGuiInset = true
	gui.ResetOnSpawn = false
	gui.DisplayOrder = 30
	gui.Parent = player:WaitForChild("PlayerGui")
	letterboxTop = Theme.Make("Frame", {
		Size = UDim2.fromScale(1, 0),
		BackgroundColor3 = Color3.new(0, 0, 0),
		BorderSizePixel = 0,
		Parent = gui,
	})
	letterboxBottom = Theme.Make("Frame", {
		AnchorPoint = Vector2.new(0, 1),
		Position = UDim2.fromScale(0, 1),
		Size = UDim2.fromScale(1, 0),
		BackgroundColor3 = Color3.new(0, 0, 0),
		BorderSizePixel = 0,
		Parent = gui,
	})
end

function CameraFX:Start()
	RunService:BindToRenderStep("SWW_CameraShake", Enum.RenderPriority.Camera.Value + 1, applyShake)

	local gameState = Remotes.GameState()
	gameState:GetAttributeChangedSignal("State"):Connect(function()
		if gameState:GetAttribute("State") == "Playing" then
			self:RoundStartPan()
		end
	end)
	Remotes.Event("RoundEnded").OnClientEvent:Connect(function(results)
		if type(results) == "table" then
			self:VictoryCutscene(results.WinnerIds)
		end
	end)
	-- Respawning mid-cutscene: hand the camera back.
	player.CharacterAdded:Connect(function()
		cinematicToken += 1
		restoreCamera(cinematicToken)
	end)
end

return CameraFX
