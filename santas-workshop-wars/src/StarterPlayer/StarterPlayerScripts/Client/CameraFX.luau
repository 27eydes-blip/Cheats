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

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Theme = require(Shared:WaitForChild("Theme", 20))

local CameraFX = {}

local Client
local player = Players.LocalPlayer
local shakeIntensity = 0
local shakeStart = 0
local shakeEnd = 0
local cinematicToken = 0
local letterboxTop: Frame
local letterboxBottom: Frame
local random = Random.new()
local appliedOffset: CFrame? = nil -- shake applied last frame (undone before the camera updates)
local skipButton: TextButton
local impactFlash: Frame
local lastHitStop = 0
CameraFX.HitStopUntil = 0 -- EffectsClient pauses local unit animation until then
local introTitle: TextLabel
local skipRequested = false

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

-- The default camera builds next frame's look direction from this frame's
-- CFrame, so a rotation left in place would permanently turn the view.
-- We remove last frame's offset just BEFORE the camera updates.
local function undoShake()
	local camera = Workspace.CurrentCamera
	if appliedOffset and camera then
		camera.CFrame = camera.CFrame * appliedOffset:Inverse()
	end
	appliedOffset = nil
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
	local offset = CFrame.new(random:NextNumber(-0.25, 0.25) * strength, random:NextNumber(-0.25, 0.25) * strength, 0)
		* CFrame.Angles(random:NextNumber(-angle, angle), random:NextNumber(-angle, angle), 0)
	camera.CFrame = camera.CFrame * offset
	appliedOffset = offset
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

local function isSpectating(): boolean
	return Client.SpectateController ~= nil and Client.SpectateController:IsSpectating()
end

local function restoreCamera(token: number)
	if token ~= cinematicToken then
		return
	end
	if isSpectating() then
		letterbox(false)
		return -- the spectate camera keeps control
	end
	if Client.MainMenu and Client.MainMenu:IsOpen() then
		letterbox(false)
		return -- the open menu's orbit keeps control (it restores on Close)
	end
	local camera = Workspace.CurrentCamera
	if camera then
		camera.CameraType = Enum.CameraType.Custom
		local character = player.Character
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if humanoid then
			camera.CameraSubject = humanoid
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

-- HIT-STOP on big hits near you: a 70 ms freeze of the local unit
-- animation, a quick FOV punch, a white impact flash and a shake. Rate
-- limited; Low graphics skips the flash. Phone-friendly (no extra parts).
function CameraFX:HitStop(position: Vector3, strength: number?)
	local camera = Workspace.CurrentCamera
	local now = os.clock()
	if not camera or now - lastHitStop < 0.25 then
		return
	end
	if (camera.CFrame.Position - position).Magnitude > 70 then
		return
	end
	lastHitStop = now
	local s = math.clamp(strength or 1, 0.5, 2)
	CameraFX.HitStopUntil = now + 0.07 * s
	if self:IsCinematic() then
		return
	end
	local fov = camera.FieldOfView
	camera.FieldOfView = fov - 3 * s
	TweenService:Create(camera, TweenInfo.new(0.18, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { FieldOfView = fov }):Play()
	self:Shake(0.45 * s, 0.22)
	if Client.GraphicsSettings.Quality ~= "Low" and impactFlash then
		impactFlash.BackgroundTransparency = 0.82
		TweenService:Create(impactFlash, TweenInfo.new(0.14, Enum.EasingStyle.Quad), { BackgroundTransparency = 1 }):Play()
	end
end

function CameraFX:IsCinematic(): boolean
	local camera = Workspace.CurrentCamera
	return camera ~= nil and camera.CameraType == Enum.CameraType.Scriptable
end

-- Gives the camera back to the player (used by the main menu).
function CameraFX:RestoreCamera()
	cinematicToken += 1
	restoreCamera(cinematicToken)
end

local function myPlotFocus(): (Vector3?, Vector3?)
	local index = player:GetAttribute("PlotIndex")
	local map = Workspace:FindFirstChild("Map")
	local plots = map and map:FindFirstChild("Plots")
	local plot = plots and index and plots:FindFirstChild("Plot" .. index)
	local base = plot and plot:FindFirstChild("Base")
	local workshop = plot and plot:FindFirstChild("Workshop")
	if base and base:IsA("BasePart") then
		local house = (workshop and workshop:GetPivot().Position) or base.Position
		return base.Position, house
	end
	return nil, nil
end

-- FIRST JOIN: a ~8 s flyover from high above the whole map, past the big
-- tree's star, down to your own workshop. Skippable (button, any key or tap).
function CameraFX:IntroFlyover(onDone: (() -> ())?)
	local camera = Workspace.CurrentCamera
	if not camera then
		if onDone then
			onDone()
		end
		return
	end
	cinematicToken += 1
	local token = cinematicToken
	skipRequested = false
	task.spawn(function()
		local center = plazaCenter()
		local star = center + Vector3.new(0, Config.Map.CenterTreeHeight * 0.9, 0)
		local plotPos, house = myPlotFocus()
		local character = player.Character
		local rootPart = character and character:FindFirstChild("HumanoidRootPart")
		local target = plotPos or (rootPart and rootPart:IsA("BasePart") and rootPart.Position) or center
		house = house or target
		local direction = Vector3.new(target.X - center.X, 0, target.Z - center.Z)
		if direction.Magnitude < 1 then
			direction = Vector3.new(0, 0, 1)
		end
		direction = direction.Unit
		local side = Vector3.new(-direction.Z, 0, direction.X)
		local far = Config.Map.Radius + 120
		local shots = {
			{ CFrame.lookAt(-direction * far + side * 120 + Vector3.new(0, 230, 0), center), 0, "Santa's Workshop Wars" },
			{ CFrame.lookAt(side * far * 0.7 + Vector3.new(0, 150, 0), center), 2.4, "8 workshops. 1 Frozen Star." },
			{ CFrame.lookAt(center - side * 40 + direction * 30 + Vector3.new(0, 70, 0), star), 2.0, "Hold the plaza to score!" },
			{ CFrame.lookAt(target - direction * 70 + Vector3.new(0, 45, 0), house + Vector3.new(0, 8, 0)), 2.2, "This is YOUR workshop!" },
			{ CFrame.lookAt(target - direction * 24 + Vector3.new(0, 14, 0), target), 1.4, "" },
		}
		camera.CameraType = Enum.CameraType.Scriptable
		camera.CFrame = shots[1][1]
		letterbox(true)
		skipButton.Visible = true
		introTitle.Text = shots[1][3]
		introTitle.TextTransparency = 0
		for i = 2, #shots do
			if token ~= cinematicToken or skipRequested then
				break
			end
			local tween = TweenService:Create(camera, TweenInfo.new(shots[i][2], Enum.EasingStyle.Sine, Enum.EasingDirection.InOut), { CFrame = shots[i][1] })
			tween:Play()
			introTitle.Text = shots[i][3]
			local began = os.clock()
			while tween.PlaybackState == Enum.PlaybackState.Playing and not skipRequested and token == cinematicToken do
				task.wait()
				if os.clock() - began > shots[i][2] + 1 then
					break
				end
			end
			tween:Cancel()
		end
		skipButton.Visible = false
		introTitle.TextTransparency = 1
		if token == cinematicToken then
			restoreCamera(token)
		end
		if onDone then
			onDone()
		end
	end)
end

-- Round start: sweep from high above the plaza down to your character.
function CameraFX:RoundStartPan()
	if not Client.GraphicsSettings.Cutscenes or isSpectating() then
		return
	end
	if Client.MainMenu and Client.MainMenu:IsBusy() then
		return -- the menu / intro flyover owns the camera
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
			return
		end
		local home = root.Position
		local direction = Vector3.new(home.X - center.X, 0, home.Z - center.Z)
		if direction.Magnitude < 1 then
			direction = Vector3.new(0, 0, 1)
		end
		direction = direction.Unit

		camera.CameraType = Enum.CameraType.Scriptable
		letterbox(true)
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
			-- Poll instead of Completed:Wait() so a newer cinematic, spectate or
			-- respawn stops this shot at once instead of dragging the camera on.
			while tween.PlaybackState == Enum.PlaybackState.Playing and token == cinematicToken do
				task.wait()
			end
			tween:Cancel()
		end
		if token ~= cinematicToken then
			return
		end
		restoreCamera(token)
	end)
end

-- Victory: orbit the winner while fireworks go off.
function CameraFX:VictoryCutscene(winnerIds: { number }?)
	if not Client.GraphicsSettings.Cutscenes or isSpectating() then
		return
	end
	if Client.MainMenu and Client.MainMenu:IsOpen() then
		return -- the menu orbit owns the camera (a running flyover may still be cut)
	end
	local camera = Workspace.CurrentCamera
	if not camera then
		return
	end
	cinematicToken += 1
	local token = cinematicToken
	task.spawn(function()
		task.wait(0.6) -- the server gathers everyone at the plaza
		if token ~= cinematicToken or isSpectating() or (Client.MainMenu and Client.MainMenu:IsOpen()) then
			return
		end
		local focus = plazaCenter() + Vector3.new(0, Config.Map.CenterTreeHeight * 0.7, 0)
		local radius, height = 55, 25
		local winner = winnerIds and winnerIds[1] and Players:GetPlayerByUserId(winnerIds[1])
		local winnerRoot = winner and winner.Character and winner.Character:FindFirstChild("HumanoidRootPart")
		if winnerRoot and winnerRoot:IsA("BasePart") then
			focus = winnerRoot.Position + Vector3.new(0, 1.5, 0)
			radius, height = 13, 5
		end
		camera.CameraType = Enum.CameraType.Scriptable
		letterbox(true)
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
	gui.Parent = player:WaitForChild("PlayerGui", 20)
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
	impactFlash = Theme.Make("Frame", {
		Size = UDim2.fromScale(1, 1),
		BackgroundColor3 = Color3.new(1, 1, 1),
		BackgroundTransparency = 1,
		BorderSizePixel = 0,
		Parent = gui,
	})
	introTitle = Theme.Label(gui, "", {
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(0.5, 0, 0.86, 0),
		Size = UDim2.fromScale(0.7, 0.08),
		TextColor3 = Theme.Colors.Gold,
		TextTransparency = 1,
	})
	Theme.TextStroke(introTitle, Color3.fromRGB(110, 10, 25), 3)
	skipButton = Theme.Button(gui, "Skip ▶", Theme.Colors.Gray, function()
		skipRequested = true
	end, {
		AnchorPoint = Vector2.new(1, 1),
		Position = UDim2.new(1, -24, 1, -24),
		Size = UDim2.fromOffset(150, 52),
		Visible = false,
	})
	-- Any key / tap also skips the intro.
	game:GetService("UserInputService").InputBegan:Connect(function(input, processed)
		if skipButton.Visible and not processed then
			local kind = input.UserInputType
			if kind == Enum.UserInputType.Keyboard or kind == Enum.UserInputType.Touch or kind == Enum.UserInputType.MouseButton1 or kind == Enum.UserInputType.Gamepad1 then
				skipRequested = true
			end
		end
	end)
end

function CameraFX:Start()
	RunService:BindToRenderStep("SWW_CameraShakeUndo", Enum.RenderPriority.Camera.Value - 1, undoShake)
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
