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

## Milestone 2 — Terrain & climate depth ✅ (2026-12-16)

**What landed**

- **Saves** (built first): binary engine snapshots (`src/save/snapshot.ts`) covering every tile
  layer, the entity pool including its free list, RNG states and system scheduling, so a loaded
  world continues *exactly* as the original would have. Compressed in the worker. IndexedDB
  store with separate metadata/blob stores (`src/save/db.ts`). **Saves modal**: save with a
  name and map thumbnail, load, share string (`AEON1:` base64url, copied to the clipboard),
  download/open `.aeon` files, import pasted strings, delete (two-tap confirm). **Autosave**
  every 2 minutes and when the app goes to the background; the welcome modal now reads
  NEWS / SAVES / CLOSE plus **Continue** when an autosave exists.
- **Hydrology** (`src/sim/hydrology.ts`): priority-flood depression filling gives every tile a
  drainage receiver, rain weighted by moisture accumulates downstream, and flow thresholds make
  streams, rivers and great rivers; filled depressions become lakes. Rivers live in their own
  `river` layer, so painted ground survives under them. Re-derived 20 ticks after any
  height-changing edit or undo, and once a season on worlds ≤ 256².
- **Erosion**: three thermal-erosion passes and river-channel carving at worldgen; at runtime
  river beds slowly deepen (bigger rivers faster), floored just above sea level. River valleys
  are wetter, so banks are greener.
- **Seasons** (`src/sim/seasons.ts`): a seasonal temperature offset (warmest mid-Highsun,
  coldest mid-Frostwane) drives a `cover` overlay: snow lines that advance and retreat, deciduous
  trees turning amber/crimson/gold then bare, summer drought browning dry grassland, spring
  floods along lowland rivers, rivers/lakes/shallows freezing in winter. The base biome never
  changes. Swept a band of rows per tick with per-tile jitter, so changes creep across the map.
- **Creatures**: fish swim up rivers and lakes; land creatures ford streams and cross frozen
  rivers but are blocked by big rivers and lakes.
- **Rendering**: rivers (2-px streams that connect diagonally, full-tile rivers and lakes),
  ice, snow-capped canopies, autumn/bare trees, flood and drought tints. **Animated water**:
  2-frame shore foam, sea glints, river shimmer and bubbling lava from a lazily built LRU cache.
  **Drifting clouds** with shadows that follow simulation time and fade when zoomed in.
  **Day/night cycle** (24 s days at ×1) with dusk tint and glowing lava and Emberfox tails.
  Night is shallower at high speeds; menu toggles for day/night, clouds and water animation
  (off by default when the OS asks for reduced motion).
- **UI**: HUD shows time of day; Divine Eye shows river/lake and seasonal state.
- **Protocol**: the frame diff is now one `diff` object (adds `river`, `cover`); `ready` adds
  `tick`, `label`, `river`, `cover`; new `load` / `snapshot` messages.

**Tests** (50 total, all passing): 9 hydrology/erosion (drainage reaches a sink with no cycles,
water conservation, downstream accumulation, valley → river, pit → lake, determinism, rivers in
generated worlds flow into water, debounced re-derivation after edits, thermal erosion conserves
material, bed floor), 7 seasons (temperature curve, snow line moves, autumn and bare trees,
spring-only floods, ice never on open sea, a simulated year never changes base biomes,
determinism), 4 save (full round trip, **continuation is bit-identical over 1,200 ticks**,
compression + share string with wrapped whitespace, rejection of bad input). The 100k-tick soak
now runs with all the new systems active.

Browser check (`npm run shots`): rivers close-up, night, winter at ×25, Saves modal, and
**save → reload → Continue** restoring the same seed and tick from IndexedDB; no console errors.

**Measurements**

| | 256² | 512² | 1024² |
| --- | --- | --- | --- |
| Worldgen (Node) | 0.44 s | 1.3 s | 4.8 s |
| River re-derivation | 13 ms | 78 ms | 334 ms |
| Season sweep per tick | 0.13 ms | 0.16 ms | 0.6 ms |
| Save size raw / compressed | 1.1 MB / 0.73 MB | 4.1 / 2.6 MB | 16 / 10 MB |

Render (`node scripts/bench.cjs`, headless Chromium, 256²): 60 fps at 125 and 5,125 creatures
at both zooms; 20,125 creatures 60 fps zoomed out and 56–60 fps zoomed in. The first version
lost ~10 fps there; switching water from a 2-draw cross-fade to 2-frame swapping and the night
wash from `multiply` to a translucent fill won most of it back. Sim tick 0.2–1.8 ms.

**Known issues / risks**

- Rivers are re-derived as a whole: 512²/1024² worlds pay 80–330 ms in the worker after an
  edit (a brief creature hitch). Incremental/local re-routing is a future optimisation; those
  sizes skip the per-season refresh.
- Undo restores a stroke's original heights even if erosion has changed them since (harmless).
- Share strings are large (hundreds of KB at 256²); the `.aeon` file is the practical way to
  move big worlds. A compact seed + command-log share is planned.
- Ice cover on the sea only forms on shallows; there is no sea-ice spread yet.
- The day length (24 s) is a gameplay choice, deliberately unrelated to the 40 s year.

## Next: Milestone 3 — Life

Plants that grow and spread, herbivore/predator food webs, hunger and reproduction, fire and the
first disasters, the stats panel.
