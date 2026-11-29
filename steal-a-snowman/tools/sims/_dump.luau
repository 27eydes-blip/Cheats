-- Shared by export.luau and creatures.luau: prints every visible BasePart
-- under `root` as one CSV line (shape, material, position, rotation matrix,
-- size, colour, transparency, has-light) for tools/render_preview.
function dumpParts(root)
    local function num(x) return string.format("%.3f", x) end
    local out = {}
    for _, d in ipairs(root:GetDescendants()) do
        if d:IsA("BasePart") and (d.Transparency or 0) < 1 then
            local cf, size, color = d.CFrame, d.Size, d.Color or Color3.new(1, 1, 1)
            local shape = d.Shape and tostring(d.Shape) or "Enum.PartType.Block"
            if d.ClassName == "WedgePart" then shape = "Wedge" end
            for _, c in ipairs(d:GetChildren()) do
                if c.ClassName == "SpecialMesh" then shape = "Ellipsoid" end
            end
            local light = d:FindFirstChildOfClass("PointLight") and 1 or 0
            table.insert(out, table.concat({
                shape, tostring(d.Material or "Enum.Material.Plastic"),
                num(cf.px), num(cf.py), num(cf.pz),
                num(cf.r00), num(cf.r01), num(cf.r02), num(cf.r10), num(cf.r11), num(cf.r12), num(cf.r20), num(cf.r21), num(cf.r22),
                num(size.X), num(size.Y), num(size.Z),
                num(color.R), num(color.G), num(color.B), num(d.Transparency or 0), tostring(light),
            }, ","))
        end
    end
    print("BEGIN_PARTS")
    print(table.concat(out, "\n"))
    print("END_PARTS")
end
