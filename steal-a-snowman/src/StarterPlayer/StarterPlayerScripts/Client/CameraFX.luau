--[[
	CameraFX  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > CameraFX

	Camera juice (all optional in Settings):
	  * Shake(strength, seconds)  - screen shake (Settings > Screen shake)
	  * Punch(degrees)            - a quick field-of-view kick
	  * ChaseCam(thiefUserId)     - when YOUR creature is carried off: black
	    bars slide in and the camera swoops, in slow motion, to look at the
	    thief for a moment, then gives control back. (Real slow motion is
	    not possible in a multiplayer game; this is a camera move only. The
	    character keeps moving the whole time.)

	The camera is always handed back to the player, even if something errors.
]]

local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

local CameraFX = {}

local Client
local UI
local player = Players.LocalPlayer
local shakeStrength = 0
local shakeUntil = 0
local chaseBusy = false
local bars: { Frame } = {}
local BASE_FOV = 70

function CameraFX:Shake(strength: number, seconds: number)
	if not Client.GraphicsSettings.ScreenShake then
		return
	end
	shakeStrength = math.max(shakeStrength, strength)
	shakeUntil = math.max(shakeUntil, os.clock() + seconds)
end

function CameraFX:Punch(degrees: number)
	local camera = workspace.CurrentCamera
	if not camera or chaseBusy then
		return
	end
	camera.FieldOfView = BASE_FOV + degrees
	TweenService:Create(camera, TweenInfo.new(0.5, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { FieldOfView = BASE_FOV }):Play()
end

local function setBars(shown: boolean)
	for index, bar in ipairs(bars) do
		local target = shown and UDim2.new(1, 0, 0, 56) or UDim2.new(1, 0, 0, 0)
		bar.AnchorPoint = Vector2.new(0, index == 1 and 0 or 1)
		TweenService:Create(bar, TweenInfo.new(0.3), { Size = target }):Play()
	end
end

local function restoreCamera()
	local camera = workspace.CurrentCamera
	if camera then
		camera.CameraType = Enum.CameraType.Custom
		camera.FieldOfView = BASE_FOV
		local character = player.Character
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if humanoid then
			camera.CameraSubject = humanoid
		end
	end
	setBars(false)
	chaseBusy = false
end

-- The slow-motion look at the thief (about 1.6 seconds).
function CameraFX:ChaseCam(thiefUserId: any)
	if chaseBusy or not Client.GraphicsSettings.ChaseCam or type(thiefUserId) ~= "number" then
		return
	end
	local thief = Players:GetPlayerByUserId(thiefUserId)
	local thiefRoot = thief and thief.Character and thief.Character:FindFirstChild("HumanoidRootPart")
	local camera = workspace.CurrentCamera
	if not thiefRoot or not thiefRoot:IsA("BasePart") or not camera then
		return
	end
	chaseBusy = true
	task.spawn(function()
		local ok, err = pcall(function()
			local start = camera.CFrame
			setBars(true)
			camera.CameraType = Enum.CameraType.Scriptable
			-- Swoop to a spot behind and above the thief, looking at them.
			local target = thiefRoot.Position
			local from = target + (start.Position - target).Unit * 22 + Vector3.new(0, 9, 0)
			local look = CFrame.lookAt(from, target + Vector3.new(0, 2, 0))
			local swoop = TweenService:Create(camera, TweenInfo.new(0.7, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), { CFrame = look, FieldOfView = 46 })
			swoop:Play()
			task.wait(0.7)
			-- "Slow motion": keep the thief framed while drifting in slowly.
			local elapsed = 0
			while elapsed < 0.9 and thiefRoot.Parent do
				local dt = RunService.RenderStepped:Wait()
				elapsed += dt
				local now = thiefRoot.Position
				camera.CFrame = camera.CFrame:Lerp(CFrame.lookAt(camera.CFrame.Position, now + Vector3.new(0, 2, 0)), math.min(1, dt * 6))
				camera.FieldOfView = math.max(40, camera.FieldOfView - dt * 4)
			end
		end)
		if not ok then
			warn("[SAS] CameraFX (Client/CameraFX.luau): chase camera failed: " .. tostring(err))
		end
		restoreCamera()
	end)
	-- Safety net: whatever happens, the player gets the camera back.
	task.delay(3, function()
		if chaseBusy then
			restoreCamera()
		end
	end)
end

function CameraFX:Init(client)
	Client = client
	UI = client.UIController
	local gui = UI:Gui("SAS_CameraBars", 5)
	for index = 1, 2 do
		bars[index] = UI.Make("Frame", {
			Size = UDim2.new(1, 0, 0, 0),
			Position = UDim2.fromScale(0, index == 1 and 0 or 1),
			AnchorPoint = Vector2.new(0, index == 1 and 0 or 1),
			BackgroundColor3 = Color3.new(0, 0, 0),
			BorderSizePixel = 0,
			Parent = gui,
		})
	end
end

function CameraFX:Start()
	-- Shake is applied after the default camera update each frame.
	RunService:BindToRenderStep("SAS_Shake", Enum.RenderPriority.Camera.Value + 1, function()
		local now = os.clock()
		if now >= shakeUntil or chaseBusy then
			shakeStrength = 0
			return
		end
		local camera = workspace.CurrentCamera
		if camera then
			local fade = math.clamp((shakeUntil - now) / 0.4, 0, 1)
			local s = shakeStrength * fade
			camera.CFrame = camera.CFrame * CFrame.new((math.random() - 0.5) * s, (math.random() - 0.5) * s, 0) * CFrame.Angles(0, 0, math.rad((math.random() - 0.5) * s * 2))
		end
	end)
	player.CharacterAdded:Connect(function()
		if chaseBusy then
			restoreCamera()
		end
	end)
end

return CameraFX
