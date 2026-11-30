--!nolint
--[[
	A small Roblox API mock so server modules can run on the standalone
	`luau` runtime (tools/run_sim.py). It implements just what MapBuilder and
	UnitAI touch: Vector3, CFrame (full 3x3 rotation math), Color3, UDim2,
	sequences, Enum, a generic Instance tree, CollectionService tags,
	working BindableEvent signals, Players:GetPlayers() and game:GetService
	(MockServices lets a sim swap a service, e.g. a fake DataStoreService).
	It is NOT a physics engine.
]]

warn = function(...)
	print("WARN:", ...)
end

--------------------------------------------------------------------------
-- Vector3
--------------------------------------------------------------------------
local V3 = {}
V3.__index = function(v, key)
	if key == "Magnitude" then
		return math.sqrt(v.X * v.X + v.Y * v.Y + v.Z * v.Z)
	elseif key == "Unit" then
		local m = math.sqrt(v.X * v.X + v.Y * v.Y + v.Z * v.Z)
		if m == 0 then
			return Vector3.new(0 / 0, 0 / 0, 0 / 0)
		end
		return Vector3.new(v.X / m, v.Y / m, v.Z / m)
	end
	return V3[key]
end
local function isV3(x)
	return type(x) == "table" and getmetatable(x) == V3
end
V3.__add = function(a, b)
	return Vector3.new(a.X + b.X, a.Y + b.Y, a.Z + b.Z)
end
V3.__sub = function(a, b)
	return Vector3.new(a.X - b.X, a.Y - b.Y, a.Z - b.Z)
end
V3.__mul = function(a, b)
	if type(a) == "number" then
		return Vector3.new(b.X * a, b.Y * a, b.Z * a)
	elseif type(b) == "number" then
		return Vector3.new(a.X * b, a.Y * b, a.Z * b)
	end
	return Vector3.new(a.X * b.X, a.Y * b.Y, a.Z * b.Z)
end
V3.__div = function(a, b)
	if type(b) == "number" then
		return Vector3.new(a.X / b, a.Y / b, a.Z / b)
	end
	return Vector3.new(a.X / b.X, a.Y / b.Y, a.Z / b.Z)
end
V3.__unm = function(a)
	return Vector3.new(-a.X, -a.Y, -a.Z)
end
V3.__eq = function(a, b)
	return a.X == b.X and a.Y == b.Y and a.Z == b.Z
end
V3.__tostring = function(v)
	return string.format("%.2f, %.2f, %.2f", v.X, v.Y, v.Z)
end
function V3.Dot(a, b)
	return a.X * b.X + a.Y * b.Y + a.Z * b.Z
end
function V3.Cross(a, b)
	return Vector3.new(a.Y * b.Z - a.Z * b.Y, a.Z * b.X - a.X * b.Z, a.X * b.Y - a.Y * b.X)
end
function V3.Lerp(a, b, t)
	return a + (b - a) * t
end
Vector3 = {
	new = function(x, y, z)
		return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0 }, V3)
	end,
}
Vector3.zero = Vector3.new(0, 0, 0)
Vector3.one = Vector3.new(1, 1, 1)
Vector3.xAxis = Vector3.new(1, 0, 0)
Vector3.yAxis = Vector3.new(0, 1, 0)
Vector3.zAxis = Vector3.new(0, 0, 1)

local function checkFinite(v, where)
	if v.X ~= v.X or v.Y ~= v.Y or v.Z ~= v.Z then
		error("NaN vector in " .. where, 2)
	end
end

--------------------------------------------------------------------------
-- CFrame: position + rotation matrix (columns = right, up, back)
--------------------------------------------------------------------------
local CF = {}
local function cf(px, py, pz, r00, r01, r02, r10, r11, r12, r20, r21, r22)
	return setmetatable({
		px = px, py = py, pz = pz,
		r00 = r00, r01 = r01, r02 = r02,
		r10 = r10, r11 = r11, r12 = r12,
		r20 = r20, r21 = r21, r22 = r22,
	}, CF)
end
local function isCF(x)
	return type(x) == "table" and getmetatable(x) == CF
end
CF.__index = function(c, key)
	if key == "Position" or key == "p" then
		return Vector3.new(c.px, c.py, c.pz)
	elseif key == "X" then
		return c.px
	elseif key == "Y" then
		return c.py
	elseif key == "Z" then
		return c.pz
	elseif key == "RightVector" then
		return Vector3.new(c.r00, c.r10, c.r20)
	elseif key == "UpVector" then
		return Vector3.new(c.r01, c.r11, c.r21)
	elseif key == "LookVector" then
		return Vector3.new(-c.r02, -c.r12, -c.r22)
	elseif key == "Rotation" then
		return cf(0, 0, 0, c.r00, c.r01, c.r02, c.r10, c.r11, c.r12, c.r20, c.r21, c.r22)
	end
	return CF[key]
end
local function rotate(c, x, y, z)
	return c.r00 * x + c.r01 * y + c.r02 * z, c.r10 * x + c.r11 * y + c.r12 * z, c.r20 * x + c.r21 * y + c.r22 * z
end
CF.__mul = function(a, b)
	if isV3(b) then
		local x, y, z = rotate(a, b.X, b.Y, b.Z)
		return Vector3.new(a.px + x, a.py + y, a.pz + z)
	end
	local x, y, z = rotate(a, b.px, b.py, b.pz)
	return cf(
		a.px + x, a.py + y, a.pz + z,
		a.r00 * b.r00 + a.r01 * b.r10 + a.r02 * b.r20,
		a.r00 * b.r01 + a.r01 * b.r11 + a.r02 * b.r21,
		a.r00 * b.r02 + a.r01 * b.r12 + a.r02 * b.r22,
		a.r10 * b.r00 + a.r11 * b.r10 + a.r12 * b.r20,
		a.r10 * b.r01 + a.r11 * b.r11 + a.r12 * b.r21,
		a.r10 * b.r02 + a.r11 * b.r12 + a.r12 * b.r22,
		a.r20 * b.r00 + a.r21 * b.r10 + a.r22 * b.r20,
		a.r20 * b.r01 + a.r21 * b.r11 + a.r22 * b.r21,
		a.r20 * b.r02 + a.r21 * b.r12 + a.r22 * b.r22
	)
end
CF.__add = function(a, v)
	return cf(a.px + v.X, a.py + v.Y, a.pz + v.Z, a.r00, a.r01, a.r02, a.r10, a.r11, a.r12, a.r20, a.r21, a.r22)
end
CF.__sub = function(a, v)
	return cf(a.px - v.X, a.py - v.Y, a.pz - v.Z, a.r00, a.r01, a.r02, a.r10, a.r11, a.r12, a.r20, a.r21, a.r22)
end
function CF.Inverse(c)
	local px = -(c.r00 * c.px + c.r10 * c.py + c.r20 * c.pz)
	local py = -(c.r01 * c.px + c.r11 * c.py + c.r21 * c.pz)
	local pz = -(c.r02 * c.px + c.r12 * c.py + c.r22 * c.pz)
	return cf(px, py, pz, c.r00, c.r10, c.r20, c.r01, c.r11, c.r21, c.r02, c.r12, c.r22)
end
function CF.PointToObjectSpace(c, v)
	return c:Inverse() * v
end
function CF.PointToWorldSpace(c, v)
	return c * v
end
function CF.ToWorldSpace(c, o)
	return c * o
end
function CF.Lerp(a, b, t)
	return cf(
		a.px + (b.px - a.px) * t, a.py + (b.py - a.py) * t, a.pz + (b.pz - a.pz) * t,
		b.r00, b.r01, b.r02, b.r10, b.r11, b.r12, b.r20, b.r21, b.r22
	)
end
local function fromLook(at, look, up)
	up = up or Vector3.new(0, 1, 0)
	local back = -look.Unit
	local right = up:Cross(back)
	if right.Magnitude < 1e-6 then
		right = Vector3.new(1, 0, 0)
	end
	right = right.Unit
	local up2 = back:Cross(right).Unit
	return cf(at.X, at.Y, at.Z, right.X, up2.X, back.X, right.Y, up2.Y, back.Y, right.Z, up2.Z, back.Z)
end
CFrame = {
	new = function(a, b, c)
		if a == nil then
			return cf(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		elseif isV3(a) then
			if b and isV3(b) then
				return fromLook(a, b - a)
			end
			return cf(a.X, a.Y, a.Z, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		end
		return cf(a, b or 0, c or 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	end,
	lookAt = function(at, target, up)
		checkFinite(at, "CFrame.lookAt(at)")
		checkFinite(target, "CFrame.lookAt(target)")
		return fromLook(at, target - at, up)
	end,
	Angles = function(rx, ry, rz)
		local cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
		local X = cf(0, 0, 0, 1, 0, 0, 0, cx, -sx, 0, sx, cx)
		local Y = cf(0, 0, 0, cy, 0, sy, 0, 1, 0, -sy, 0, cy)
		local Z = cf(0, 0, 0, cz, -sz, 0, sz, cz, 0, 0, 0, 1)
		return X * Y * Z
	end,
}
CFrame.identity = CFrame.new()
CFrame.fromEulerAnglesXYZ = CFrame.Angles

--------------------------------------------------------------------------
-- Simple value types
--------------------------------------------------------------------------
local function color(r, g, b)
	local c = { R = r, G = g, B = b }
	function c:Lerp(o, t)
		return color(r + (o.R - r) * t, g + (o.G - g) * t, b + (o.B - b) * t)
	end
	function c:ToHex()
		return string.format("%02X%02X%02X", r * 255, g * 255, b * 255)
	end
	return c
end
Color3 = {
	new = function(r, g, b)
		return color(r or 0, g or 0, b or 0)
	end,
	fromRGB = function(r, g, b)
		return color((r or 0) / 255, (g or 0) / 255, (b or 0) / 255)
	end,
	fromHSV = function(h, s, v)
		return color(v, v, v)
	end,
}
local function valueType(name)
	return {
		new = function(...)
			return { __type = name, ... }
		end,
	}
end
UDim = valueType("UDim")
UDim2 = valueType("UDim2")
UDim2.fromScale = UDim2.new
UDim2.fromOffset = UDim2.new
Vector2 = valueType("Vector2")
Vector2.zero = Vector2.new(0, 0)
NumberRange = valueType("NumberRange")
NumberSequence = valueType("NumberSequence")
NumberSequenceKeypoint = valueType("NumberSequenceKeypoint")
ColorSequence = valueType("ColorSequence")
ColorSequenceKeypoint = valueType("ColorSequenceKeypoint")
TweenInfo = valueType("TweenInfo")
Random = {
	new = function(seed)
		local state = math.floor(seed or 12345) % 2147483647
		if state <= 0 then
			state += 2147483646
		end
		local r = {}
		local function nextRaw()
			state = (state * 16807) % 2147483647
			return state
		end
		function r:NextInteger(a, b)
			return a + nextRaw() % (b - a + 1)
		end
		function r:NextNumber(a, b)
			a = a or 0
			b = b or 1
			return a + (nextRaw() / 2147483647) * (b - a)
		end
		return r
	end,
}

-- Enum.Material.Snow -> "Enum.Material.Snow"
local enumCache = {}
local function enumProxy(path)
	if enumCache[path] then
		return enumCache[path] -- same item every time, so == works
	end
	local proxy = setmetatable({ __path = path, Name = string.match(path, "[^.]+$") }, {
		__index = function(_, key)
			return enumProxy(path .. "." .. key)
		end,
		__tostring = function()
			return path
		end,
	})
	enumCache[path] = proxy
	return proxy
end
Enum = enumProxy("Enum")

typeof = function(v)
	if isV3(v) then
		return "Vector3"
	elseif isCF(v) then
		return "CFrame"
	elseif type(v) == "table" and v.__instance then
		return "Instance"
	end
	return type(v)
end

--------------------------------------------------------------------------
-- Instances
--------------------------------------------------------------------------
local BASE_PARTS = { Part = true, WedgePart = true, SpawnLocation = true, CornerWedgePart = true, TrussPart = true, MeshPart = true }
local SUPER = {
	BasePart = BASE_PARTS,
	Light = { PointLight = true, SpotLight = true, SurfaceLight = true },
	GuiObject = { Frame = true, TextLabel = true, TextButton = true, ScrollingFrame = true, ImageLabel = true },
	PostEffect = { BloomEffect = true, ColorCorrectionEffect = true, SunRaysEffect = true },
}
MockStats = { Created = {}, Tags = {} }

local function newSignal()
	local handlers = {}
	local sig = {}
	function sig:Connect(fn)
		table.insert(handlers, fn)
		return { Disconnect = function()
			for i, h in ipairs(handlers) do
				if h == fn then
					table.remove(handlers, i)
					break
				end
			end
		end, Connected = true }
	end
	function sig:Once(fn)
		local c
		c = sig:Connect(function(...)
			c.Disconnect()
			fn(...)
		end)
		return c
	end
	function sig:Wait() end
	function sig:Fire(...)
		for _, h in ipairs(table.clone(handlers)) do
			h(...)
		end
	end
	return sig
end
MockSignal = newSignal

local Inst = {}
local function newInstance(className)
	local self = { __instance = true, __props = { Name = className, ClassName = className }, __children = {}, __attributes = {}, __tags = {} }
	MockStats.Created[className] = (MockStats.Created[className] or 0) + 1
	if className == "BindableEvent" then
		local sig = newSignal()
		self.__props.Event = sig
	end
	if className == "RemoteEvent" then
		self.__props.OnClientEvent = newSignal()
	end
	if BASE_PARTS[className] then
		self.__props.CFrame = CFrame.new()
		self.__props.Size = Vector3.new(4, 1, 2)
		self.__props.Anchored = false
		self.__props.CanCollide = true
		self.__props.CanQuery = true
		self.__props.CanTouch = true
		self.__props.Transparency = 0
	end
	return setmetatable(self, Inst)
end
Inst.__index = function(self, key)
	local method = Inst[key]
	if method then
		return method
	end
	if key == "Position" and self.__props.CFrame then
		return self.__props.CFrame.Position
	elseif key == "Parent" then
		return rawget(self, "__parent")
	end
	local v = self.__props[key]
	if v ~= nil then
		return v
	end
	for _, child in ipairs(self.__children) do
		if child.__props.Name == key then
			return child
		end
	end
	if key == "Touched" or key == "Changed" or key == "Triggered" or key == "PlayerRemoving" or key == "PlayerAdded" or key == "PromptTriggered" or key == "AncestryChanged" or key == "Event" or key == "ChildAdded" or key == "OnServerEvent" or key == "OnClientEvent" or key == "Died" or key == "HealthChanged" or key == "PromptGamePassPurchaseFinished" or key == "Chatted" or key == "CharacterAdded" or key == "Activated" or key == "Ended" or key == "MouseButton1Click" or key == "Completed" or key == "InputBegan" then
		return { Connect = function() return { Disconnect = function() end } end, Wait = function() end }
	end
	return nil
end
Inst.__newindex = function(self, key, value)
	if key == "Parent" then
		local old = rawget(self, "__parent")
		if old then
			local list = old.__children
			for i, c in ipairs(list) do
				if c == self then
					table.remove(list, i)
					break
				end
			end
		end
		rawset(self, "__parent", value)
		if value then
			table.insert(value.__children, self)
		end
		return
	end
	if key == "Position" and self.__props.CFrame then
		local c = self.__props.CFrame
		self.__props.CFrame = c.Rotation + value
		return
	end
	if key == "CFrame" then
		checkFinite(value.Position, "CFrame assignment")
	end
	self.__props[key] = value
end
Inst.__tostring = function(self)
	return self.__props.Name
end
function Inst:IsA(className)
	local own = self.__props.ClassName
	return own == className or (SUPER[className] ~= nil and SUPER[className][own] == true) or className == "Instance"
end
function Inst:GetChildren()
	return table.clone(self.__children)
end
function Inst:GetDescendants()
	local out = {}
	local function walk(node)
		for _, c in ipairs(node.__children) do
			table.insert(out, c)
			walk(c)
		end
	end
	walk(self)
	return out
end
function Inst:FindFirstChild(name, recursive)
	for _, c in ipairs(self.__children) do
		if c.__props.Name == name then
			return c
		end
	end
	if recursive then
		for _, c in ipairs(self.__children) do
			local found = c:FindFirstChild(name, true)
			if found then
				return found
			end
		end
	end
	return nil
end
Inst.WaitForChild = function(self, name)
	return self:FindFirstChild(name)
end
function Inst:FindFirstChildOfClass(className)
	for _, c in ipairs(self.__children) do
		if c.__props.ClassName == className then
			return c
		end
	end
	return nil
end
function Inst:SetAttribute(k, v)
	self.__attributes[k] = v
end
function Inst:GetAttribute(k)
	return self.__attributes[k]
end
function Inst:GetAttributeChangedSignal()
	return { Connect = function() return { Disconnect = function() end } end }
end
function Inst:ClearAllChildren()
	for _, c in ipairs(table.clone(self.__children)) do
		c.Parent = nil
	end
end
function Inst:Destroy()
	self.Parent = nil
end
function Inst:GetFullName()
	local parent = rawget(self, "__parent")
	if parent then
		return parent:GetFullName() .. "." .. self.__props.Name
	end
	return self.__props.Name
end
function Inst:GetPivot()
	if self.__props.CFrame then
		return self.__props.CFrame
	end
	-- (Roblox: setting WorldPivot with a PrimaryPart moves its PivotOffset,
	-- so an explicitly set WorldPivot is the pivot either way.)
	if self.__props.WorldPivot then
		return self.__props.WorldPivot
	end
	local primary = self.__props.PrimaryPart
	if primary then
		return primary.CFrame
	end
	for _, d in ipairs(self:GetDescendants()) do
		if d.__props.CFrame then
			return d.__props.CFrame
		end
	end
	return CFrame.new()
end
function Inst:PivotTo(target)
	local pivot = self:GetPivot()
	local delta = target * pivot:Inverse()
	for _, d in ipairs(self:GetDescendants()) do
		if d.__props.CFrame then
			d.__props.CFrame = delta * d.__props.CFrame
		end
		if d.__props.WorldPivot then
			d.__props.WorldPivot = delta * d.__props.WorldPivot
		end
	end
	if self.__props.WorldPivot then
		self.__props.WorldPivot = delta * self.__props.WorldPivot
	end
end
-- Deep copy (props, attributes, tags, children); PrimaryPart is remapped.
function Inst:Clone()
	local map = {}
	local function copy(node)
		local c = newInstance(node.__props.ClassName)
		map[node] = c
		for k, v in pairs(node.__props) do
			c.__props[k] = v
		end
		for k, v in pairs(node.__attributes) do
			c.__attributes[k] = v
		end
		for k in pairs(node.__tags) do
			c.__tags[k] = true
			MockStats.Tags[k] = (MockStats.Tags[k] or 0) + 1
		end
		for _, child in ipairs(node.__children) do
			local cc = copy(child)
			rawset(cc, "__parent", c)
			table.insert(c.__children, cc)
		end
		return c
	end
	local root = copy(self)
	for _, c in pairs(map) do
		local primary = c.__props.PrimaryPart
		if primary and map[primary] then
			c.__props.PrimaryPart = map[primary]
		end
	end
	return root
end
-- Model:ScaleTo: scales part sizes and offsets around the pivot.
function Inst:ScaleTo(factor)
	local pivot = self:GetPivot()
	local current = self.__props.__Scale or 1
	local s = factor / current
	local inv = pivot:Inverse()
	local function scaleCF(cf)
		local rel = inv * cf
		return pivot * (CFrame.new(rel.Position * s) * rel.Rotation)
	end
	for _, d in ipairs(self:GetDescendants()) do
		if d.__props.CFrame then
			d.__props.CFrame = scaleCF(d.__props.CFrame)
			d.__props.Size = d.__props.Size * s
		end
		if d.__props.WorldPivot then
			d.__props.WorldPivot = scaleCF(d.__props.WorldPivot)
		end
		if d.__props.Range then
			d.__props.Range = d.__props.Range * s
		end
	end
	self.__props.__Scale = factor
end
function Inst:GetScale()
	return self.__props.__Scale or 1
end
function Inst:GetBoundingBox()
	return self:GetPivot(), Vector3.new(1, 1, 1)
end
function Inst:Fire(...)
	if self.__props.Event then
		self.__props.Event:Fire(...)
	end
end
function Inst:GetPlayers()
	local out = {}
	for _, c in ipairs(self.__children) do
		if c.__props.ClassName == "Player" then
			table.insert(out, c)
		end
	end
	return out
end
function Inst:GetPlayerByUserId(id)
	for _, c in ipairs(self.__children) do
		if c.__props.ClassName == "Player" and c.__props.UserId == id then
			return c
		end
	end
	return nil
end
function Inst:FireServer(...)
	MockSent = MockSent or {}
	table.insert(MockSent, { Remote = self.__props.Name, Args = { ... } })
end
function Inst:InvokeServer()
	return MockInvokeResult
end
function Inst:FireClient(player, ...)
	MockFired = MockFired or {}
	table.insert(MockFired, { Remote = self.__props.Name, Player = player, Args = { ... } })
end
function Inst:FireAllClients(...)
	MockFired = MockFired or {}
	table.insert(MockFired, { Remote = self.__props.Name, All = true, Args = { ... } })
end
function Inst:Emit() end
function Inst:Play() end

Instance = { new = newInstance }

local collection = {
	GetInstanceAddedSignal = function()
		return newSignal()
	end,
	AddTag = function(_, inst, tagName)
		inst.__tags[tagName] = true
		MockStats.Tags[tagName] = (MockStats.Tags[tagName] or 0) + 1
	end,
	HasTag = function(_, inst, tagName)
		return inst.__tags[tagName] == true
	end,
	GetTagged = function()
		return {}
	end,
}

local services = {}
MockServices = services
local function service(name)
	if not services[name] then
		local s = newInstance(name)
		s.Name = name
		services[name] = s
	end
	return services[name]
end
game = {
	JobId = "sim-job",
	PlaceId = 0,
	CreatorId = 1,
	BindToClose = function() end,
	GetService = function(_, name)
		if services[name] and services[name].__custom then
			return services[name]
		end
		if name == "CollectionService" then
			return collection
		elseif name == "RunService" then
			services.__run = services.__run or { IsServer = function() return true end, IsStudio = function() return true end, IsClient = function() return false end, RenderStepped = newSignal(), Heartbeat = newSignal(), Stepped = newSignal() }
			return services.__run
		elseif name == "TweenService" then
			return { Create = function(_, inst, _info, goal)
				return { Play = function() for k, v in pairs(goal) do inst[k] = v end end, Cancel = function() end, Completed = newSignal() }
			end }
		end
		return service(name)
	end,
}
workspace = service("Workspace")

task = task or {}
task.wait = task.wait or function() return 0 end
task.spawn = task.spawn or function(fn, ...) return fn(...) end
task.delay = function(_, fn, ...) -- run immediately in the sim
	return fn(...)
end
task.defer = function(fn, ...)
	return fn(...)
end
task.cancel = function() end
