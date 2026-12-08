# Hive Rush — Design notes

Living engineering document. Covers what exists (stages 1–2) and pins the conventions later
stages build on. Keep it current with the code.

## Frame pipeline

```
FixedStepLoop (60 Hz) ── sim/ (pure: AttractPilot now, race sim later)
        │ prev + cur state, alpha
        ▼
View (interpolated: s, roll, lamp, speed, fov, time)
        ▼
TunnelRenderer.build ─┐
Atmosphere.draw      ─┼─► DisplayLists (main, decal, glow, ui)  — typed arrays, no per-frame garbage
TitleOverlay.draw    ─┘
        ▼
RenderBackend.draw (software raster → ImageData)  →  CanvasTexture upload
        ▼
Phaser camera → HivePostFX (bloom, chroma, shimmer, vignette, dither + palette, grain)
        ▼
canvas at internal resolution, CSS-upscaled by an exact integer (image-rendering: pixelated)
```

Rendering never mutates sim state. The render clock is `(tick - 1 + alpha) / 60`, so every
animation is a pure function of sim ticks: the capture tool and the golden-image tests replay
identical frames.

## Resolution (`core/display.ts`)

The internal target's short side is 180–216 px, picked so that `internal × scale` lands on whole
device pixels, with the least unused border (ties go to the larger target). iPhone 12 portrait:
1170 device px wide → **195 × 422 at 6×**. iPhone 15 Pro Max: 215 × 466 at 6×. Pixel 7: 216 × 480
at 5×. Desktop 1080p: 216 × 384 at 5×. The canvas CSS size is `internal × scale / dpr`, so the
browser's nearest-neighbour upscale maps each game pixel to an exact `scale × scale` block.

## Determinism rules

- `sim/` and `world/` import nothing from Phaser and never call `Math.random` or `Date.now`.
- Randomness: `Rng` (sfc32, seeded through splitmix32) for streams; `hash2/hash01` (lowbias32) for
  stateless per-cell choices. The first outputs for the default seed are pinned by a unit test
  (changing them would invalidate ghosts and daily seeds).
- The sim advances only in exact 1/60 s ticks (`FixedStepLoop`, max 0.25 s catch-up per frame).
- Floats: the sim uses ordinary doubles. Cross-engine bit-exactness of `Math.sin` is *not*
  guaranteed by JS engines; stage 6 moves race-critical math (positions, collisions) to fixed-point
  or table-based trig before ghosts and server re-simulation depend on it. The renderer may use
  any float math.

## Projection

Tunnel space: `x` right, `y` up, `z` forward along the track; the camera sits on the axis at
`z = 0` looking down `+z`.

**Cross-section.** A regular hexagon with side `R = 1.1` (so circumradius 1.1, apothem
`R·√3/2 ≈ 0.953`). Vertex `k` is at angle `k·60°`, giving a flat floor (wall 4) and ceiling (wall 1).
Wall `w` runs from vertex `w` to `w+1`; its inward unit normal is `N_w` and its unit tangent `T_w`.

**Perimeter parameter.** `u ∈ [0, 6R)` walks around the walls; wall `w` covers `[wR, (w+1)R)`.
A wall-space point `(u, z)` pushed `d` behind the surface maps to

```
w = floor(u / R),  t = (u − wR) / R
P = (V_w + (V_{w+1} − V_w)·t − N_w·d) · rs(z)
```

where `rs(z)` is the zone's radius scale (wide Forager's Gate, narrow Pollen Stores, vast Royal
Chamber), blended along depth.

**Bend.** Curvature is a smooth function of track distance: four sine octaves per axis
(`data/zones.json → bend`), scaled by the zone's `bendAmp`. Each frame `BendTable` integrates
outward from the camera in 0.1 m steps:

```
for each depth sample z:  offset(z) = o;  v += κ(s + z)·dz;  o += v·dz
```

so the camera always looks down the local tangent and the tunnel ahead genuinely snakes left,
right, up and down. Everything (cells, motes, drips, rays, later every sprite) samples the same
table (linear interpolation).

**Roll and projection.** With camera roll `φ`:

```
X = x·rs + bend_x(z),  Y = y·rs + bend_y(z)
(Xr, Yr) = rotate((X, Y), φ)
screen = (cx + Xr·F/z,  cy − Yr·F/z),   F = 0.95 · shortSide · fov
```

`φ = −π/2 − θ_cam`, where `θ_cam` follows the bee's angle around the tunnel with a 0.12 s lag, so
the bee always sits at the bottom of the screen and the hive swings around it. `fov < 1` during
boost widens the view (FOV breathing, ~10%). A tiny constant sway is added to `(cx, cy)`
(off in reduced-motion mode).

## The cell system

**Grid.** Regular pointy (along depth) hexagons in wall space: 18 columns (3 per wall), cell width
`W = R/3`, circumradius `CR = W/√3`, row pitch `1.5·CR`, odd rows shifted half a column.
Row `r` sits at world depth `r·ROW`; on screen at `z = r·ROW − s`. Cell centre:
`u₀ = (c + ½ + ½·odd)·W`.

**Corner cells.** In odd rows every third cell is centred exactly on a hexagon corner, so it folds
across two walls. It is drawn as two halves (vertex lists `[0,1,2,3]` and `[3,4,5,0]` of the hex),
each projected on its own wall, so no polygon is ever non-planar or concave.

**Vertex budget.** All hex vertices sit at 36 distinct perimeter positions and, per row, 4 distinct
depths. Projection is a handful of multiply-adds plus one bend lookup per vertex; there are no
allocations in the hot loop (scratch `Float32Array`s, display lists grown once and reused).

**Types.** A cell's material is a pure function of `(row, col)`: a hash picks the zone (dithered
across the 40 m blend, so transitions speckle in rather than cut), then a weighted type from that
zone's `cellWeights`:

| type | look |
|---|---|
| plain | open wax cell: deep recess, lit far wall, dark bottom |
| capped | cream wax cap: dark ring, dome, offset highlight |
| honey | shallow, emissive honey surface with slow shimmer, bright meniscus on the far edge, glow |
| brood | open cell with a pale larva (three-segment C) wiggling in the bottom |
| pollen | shallow, packed orange / yellow / violet pollen with granules |
| torn | chewed: jittered, ragged opening, grey-red wax (Wasp Invasion) |
| royal | gold rim, glowing royal-jelly bottom, ornate ring (Royal Chamber) |

`CellTypeCache` keeps a 256-row ring of types; `emissiveNeighbours` counts honey/royal neighbours
for the cheap glow term.

## Materials and lighting

Per cell, at its centre:

```
L = lamp − P   (the lamp is the bee: its angle/radius in the cross-section, z = 1.3)
att  = lamp / (1 + 0.045·|L|²)
diff = max(0, N·L̂)
spec = (N·Ĥ)^40 · att · 2.2,  Ĥ = normalize(L̂ + V̂)   → the wet glint slides as the bee moves
shade = ambient + diff·att + 0.075·emissiveNeighbours + jitter
```

`shade` maps to a fractional step on an **8-step indexed ramp** (authored as 7 key colours per
material per zone, hue-shifted dark→light, expanded to 8). The fractional part becomes a 0/25/50/75%
**4×4 Bayer dither** between two adjacent steps, so every pixel is a ramp colour. Fog is baked into
the ramps: `RampSet` precomputes each ramp mixed toward the zone's fog colour at 16 levels (fog
itself shifts from `fog` to the warmer `fogFar` with depth); a per-cell random rounding of the fog
level dithers the depth bands. Emissive cells use a squared fog curve so honey glows through haze.

**Near cells (z < 9 m)** are fully modelled:

1. the wax wall as six **bevelled segments** between the rim hex and the opening (near-side
   slopes face the lamp: the thick lit upper lip; far-side slopes fall into shadow),
2. the **back face**, pushed `depth` behind the wall and scaled in,
3. the **inner side faces that face the camera** (`(u_cam − m)·n > 0` in wall space, where `u_cam`
   is the foot of the axis on that wall), each shaded by its own normal,
4. back and sides are **clipped to the opening in screen space** (Sutherland–Hodgman), which is
   exactly what is visible: real parallax as the camera moves,
5. contents (meniscus, larva, granules, royal ring) and the specular glint.

**Mid (9–14 m):** rim hex + flat opening. **Far (14–17.2 m):** one hex tinted by content. Beyond:
fog. Adaptive quality can pull the near range in to 6 m, then fall back to the mid treatment
everywhere (reduced effects).

## Atmosphere

- **Vanishing point:** stepped, dithered rings from `fogFar` to the zone's `vpGlow`, plus two faint
  additive halos — the tunnel always leads somewhere.
- **Pollen motes:** up to 120 (55 × zone density) particles in 3D, streaming past at track speed;
  near ones are 2–3 px, far ones 1 px; at speed they draw streaks (speed lines). A wing-fan gust
  swirls them every few seconds.
- **Honey drips:** anchored to ceiling cells (hash per row); a teardrop stretches for 1.7 s, lets go
  and falls under gentle gravity, with a highlight and a glow.
- **God-rays:** seven additive shafts fanning from the vanishing point, slowly turning and pulsing,
  scaled per zone.
- **Workers:** dark bee silhouettes crawling over cells at 3.5–13.5 m, wings flicking.
- **Flicker:** Wasp Invasion's ambient light stutters (hash of quantised time).

## Post-FX (`render/postfx.ts`)

A Phaser `PostFXPipeline` with three shaders on the low-res target: bright-pass to a half-size
target → 9-tap gaussian H → V → final pass: heat shimmer (Surge), chromatic aberration toward the
edges (scales with boost), bloom add, **dithered vignette** (quantised to 1/6 steps with Bayer),
desaturation (hits) and gold grade (Surge) hooks, then **Bayer 4×4 dither + nearest-colour
quantisation to the zone's 32-colour palette** (palettes morph through zone blends), then grain.
Each effect is a uniform that Settings can switch off. Without WebGL (some headless browsers, rare
devices) Phaser falls back to Canvas and the game renders without post-FX.

## Backends and why the software raster won

All three backends consume the same display lists. Measured in Chromium, 195×422, Honey Vault
(see `STAGE_REPORT.md` for the full table): software raster 5.2 ms CPU/frame, Canvas2D paths
14.3 ms (its texture upload of an anti-aliased canvas is slow and its edges blur), Phaser Graphics
17.3 ms (tessellating ~5,000 polygons per frame). The software raster is also the only one that
gives hard, palette-exact pixel edges and real Bayer dithering. Decision: **software raster →
CanvasTexture**, the others stay in the repo behind `?backend=canvas|graphics` for re-benchmarking.

The raster (`render/raster.ts`) walks the two chains of a convex polygon from its top vertex
(O(1) per scanline), samples pixel centres with a half-open rule (shared edges never gap or
double-fill — unit-tested), and writes dithered spans four pixels at a time.

## Data

- `src/data/zones.json` — the six zones: extents, radius scale, bend amount, fog distances,
  ambient/lamp, flicker, ray strength, mote density, colours, cell-type weights, 13 material
  ramps. Zones blend over `blendLength` (40 m) around each boundary.
- Adding a zone or reskinning one is a data change; the post-FX palette is derived from the ramps.

## Track grammar (stage 5, planned)

Bars of 8 beats; motifs (SPIRAL, SLALOM, TRENCH, WASP SWEEP, GATE CHAIN, BREATHER, SET PIECE)
chosen from weighted tables by zone and a 4-bar tension curve; a fairness solver path-finds
(angle, radius, distance) at base speed with a 0.35 s reaction allowance and moves or removes
hazards until every segment is winnable (tested over 10,000 seeds). To be written up here when
built.
