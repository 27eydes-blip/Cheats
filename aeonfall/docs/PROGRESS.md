# AEONFALL — Progress log

## Milestone 1 — Skeleton ✅ (2026-12-16)

**What landed**

- **Project**: Vite 8 + TypeScript (strict) + Vitest, self-contained in `aeonfall/` with its own
  CI workflow (`.github/workflows/aeonfall.yml`). No runtime dependencies.
- **PWA**: `manifest.webmanifest`, offline service worker (`public/sw.js`: network-first shell,
  cache-first hashed assets), procedurally generated pixel-planet icons (`scripts/gen-icons.mjs`,
  incl. maskable + apple-touch-icon), iOS full-screen meta tags, safe-area insets.
- **Simulation worker** (`src/sim/`): deterministic `Engine` (pure TS, no DOM) wrapped by a thin
  worker shell. Fixed 30 ticks/s timestep with speed multipliers, pull-based frames with
  zero-copy transferable tile diffs + packed entity buffers, render interpolation alpha.
- **World**: struct-of-arrays layers (height, moisture, temperature, ground, feature), seeded
  island worldgen (fBm + ridged mountains + squircle ocean falloff), 21 ground materials,
  biome classification from height/moisture/temperature, climate-appropriate trees, bushes,
  rocks, ore, cacti, flowers and reeds. Shareable by seed (`?seed=…&size=…`).
- **Creatures v0**: entity pool (32k cap, free list), wildlife seeded at worldgen (Bleatling,
  Tuskhog, Emberfox, Glimfin), habitat-aware wandering, lava kills, stranded creatures weaken.
- **Renderer** (`src/render/`): 32×32-tile chunk canvases at 4 px/tile, dirty-rect repaint
  (incl. neighbour chunks for shading/foam) with a per-frame repaint budget, hill shading,
  dithered water depth gradient, shoreline foam, 8×8 pixel sprites with 2-frame walk cycles and
  flipped variants, far-zoom dot LOD, brush cursor preview.
- **Camera & input**: mouse (left = power / pan when no power, right/middle = pan, wheel zoom at
  cursor), touch (one finger pans or paints; two fingers pinch-zoom + pan; 70 ms tap delay so a
  pinch never leaves a stray brush mark), keyboard (Space, Ctrl+Z, WASD, +/−, [ ], 1–6, Esc).
  Drag strokes are interpolated so fast swipes leave no gaps; continuous powers repeat while held.
- **Powers that work now**: Uplift, Subside, Deluge, Dune Dust, Green Breath, Hoarfrost, Magma
  Vein, Grove Seed, Unmake; spawn Bleatling/Tuskhog/Emberfox/Glimfin; Divine Eye inspector.
  Brush size 0–24 and circle/square/spray shapes. Every other planned power is in the bar with a
  milestone badge.
- **Undo**: stroke-based journal in the worker (first-touch tile values + spawned entities),
  64 strokes deep.
- **UI**: pixel-styled panels, 6-tab bottom toolbar (Terrain, Peoples, Creatures, Nature, Ruin,
  Misc), left column (Undo, Pause, Speed ×1/2/5/10/25, Inspect + upcoming panels), HUD with
  calendar (Year / 4 named seasons) and population, toasts, menu, worlds modal (seed + size,
  copy share link), news.
- **Discovery loop**: discoverable creatures appear as silhouettes ("Witness this creature in a
  world first!"); seeing one on screen unlocks it with a chime and toast, persisted to
  localStorage (Codex seed).
- **Loading screen**: rotating procedural pixel planet + twinkling stars, bitmap-font logo,
  107 original status lines, 45 original quotes, real progress (worldgen → chunk painting).
- **Welcome modal**: logo, tagline, tips, NEWS / WORLDS / CLOSE, floating "make a wish" comet.
- **Audio**: WebAudio synth blips (UI, brush per power, spawn, discovery fanfare), mute toggle.
- **Tests**: 28 Vitest tests — RNG, worldgen reproducibility/island shape, brushes, undo
  exactness, spawn undo, lava, command-log replay determinism, sim purity (no `Math.random`/DOM
  in `src/sim`), and a **100k-tick soak** with 3k creatures + random meddling (no NaN, in bounds).
  The soak caught a real bug (creatures leaving the map at x = −0.1 via `| 0` truncation), fixed.

**Verification**

- `npm test`: 28/28 pass (soak ≈ 27 s, ≈ 0.27 ms/tick at 3k creatures on a 128² world).
- `npm run build`: 62 kB JS (23 kB gzip) + 14 kB worker + 8 kB CSS. Service worker registers in
  the preview build; manifest served.
- Playwright (`npm run shots`): loading, welcome, world, painting, zoom, undo, creatures tab,
  iPhone 13 emulation — no console errors.

**Performance** (`node scripts/bench.cjs`, headless Chromium on the CI-class container, 256² world)

| Creatures | Zoom | Render fps | Sim ms/tick |
| --- | --- | --- | --- |
| 125 | fit / close | 60 / 60 | ~0.1 |
| 5,125 | fit / close | 60 / 60 | ~0.3 |
| 20,125 | fit / close | 60 / 60 | 1–1.8 |

Not yet measured on a real mid-range phone — to do in milestone 9.

**Known issues / notes**

- Chunk textures are full-resolution canvases (128×128 each): a 1024² world uses 1024 chunks
  (~64 MB of canvas memory). Fine on desktop; phones default to 192². A WebGL path or texture
  LOD is planned for M9.
- Tree sprites are confined to their 4×4 tile (no overhang across chunk edges).
- Saves (IndexedDB + share strings) are not in yet; seeds are shareable via URL.
- Sound uses simple synth blips only; the layered soundtrack comes in M9.

## Next: Milestone 2 — Terrain & biomes

Rivers by flow accumulation, erosion, seasons moving snow lines / autumn colours, animated water,
clouds, more brushes (soil, ash, ice), and climate fields reacting to the land.
