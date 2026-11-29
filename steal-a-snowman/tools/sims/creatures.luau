-- A line-up of every creature model, the five mutations, the eggs and
-- Krampus, standing on a snow floor (for tools/render_preview).
local Config = req_("Config")
local CreatureFactory = req_("CreatureFactory")
local root = Instance.new("Model")
local floor = Instance.new("Part")
floor.Size = Vector3.new(260, 1, 260)
floor.CFrame = CFrame.new(60, -0.5, 60)
floor.Color = Color3.fromRGB(236, 242, 250)
floor.Material = Enum.Material.Snow
floor.Parent = root
local function place(model, x, z)
    model:PivotTo(CFrame.new(x, 0.5, z))
    model.Parent = root
end
-- Row 1: every creature, cheapest to rarest.
for index, creature in ipairs(Config.Creatures) do
    place(CreatureFactory.Build(creature.Id), (index - 1) * 10, 0)
end
-- Row 2: one creature in every mutation (none, Frozen, Candy, Golden, Glitter, Aurora).
local order = { "None", "Frozen", "Candy", "Golden", "Glitter", "Aurora" }
for index, mutation in ipairs(order) do
    place(CreatureFactory.Build("Reindeer", mutation ~= "None" and mutation or nil), (index - 1) * 10, 60)
    place(CreatureFactory.Build("Snowman", mutation ~= "None" and mutation or nil), 64 + (index - 1) * 8, 60)
end
-- Row 3: eggs and Krampus.
for index, eggId in ipairs(Config.EggOrder) do
    place(CreatureFactory.BuildEgg(eggId), (index - 1) * 6, 120)
end
place(CreatureFactory.BuildKrampus(), 46, 122)
dumpParts(root)
