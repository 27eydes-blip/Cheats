# AEONFALL — Design & Architecture

AEONFALL is an original pixel-art god-simulator sandbox. The player shapes a living world,
seeds life, watches civilizations rise and fall, and — through a chosen **Divine Domain** —
competes for the faith of mortals. Everything (art, sound, names, text) is generated in code.

This document is the contract the code is written against. It is updated as milestones land.

---

## 1. Goals that drive the architecture

| Goal | Consequence |
| --- | --- |
| 20k+ entities at 60fps | Simulation lives in a **Web Worker**, state is **struct-of-arrays typed arrays**, no per-entity objects. |
| Shareable worlds | **Deterministic seeded RNG** (`sfc32`), commands are applied only at tick boundaries, so `seed + command log` replays exactly. |
| Phones as first-class | Pointer Events for mouse/touch/pen, pinch zoom, bottom toolbar, PWA, safe-area insets, no hover-only UI. |
| No backend | IndexedDB saves, compressed base64 share strings, static hosting (any CDN / GitHub Pages / Cloudflare). |
| Testable headless | The sim core (`src/sim/engine.ts`) is plain TS with no DOM or worker APIs. The worker is a thin shell. Vitest runs the engine directly. |

## 2. Process layout

```
 ┌───────────────────────── main thread ─────────────────────────┐     ┌────────── worker ──────────┐
 │ main.ts  boot → loading screen → welcome modal                │     │ worker.ts (message shell)  │
 │ ui/*     toolbar, side column, HUD, modals                    │ cmd │   └ Engine (sim/engine.ts) │
 │ input/*  pointer/keyboard → camera moves or Commands ─────────┼────►│       world SoA arrays     │
 │ render/* chunk renderer, sprites, camera, overlays ◄──────────┼─────│       systems pipeline     │
 │          mirror of tile layers kept current by diffs          │frame│       undo journal         │
 └───────────────────────────────────────────────────────────────┘     └────────────────────────────┘
```

* **Pull-based frames.** The main thread asks for a frame (`{t:"pull"}`) once per animation frame,
  and only after the previous frame arrived. The worker answers with tile diffs (changed indices +
  new values) and a packed entity buffer, all as **transferables** (zero-copy). Back-pressure is
  automatic: a slow renderer never makes the worker queue up frames.
* **No SharedArrayBuffer**: it needs COOP/COEP headers that many static hosts cannot set. Diffs are
  cheap because only changed tiles move across.
* **Fixed timestep.** The engine advances in ticks (`TICKS_PER_SECOND = 30` at speed ×1). The worker
  loop accumulates real time × speed, runs whole ticks (capped per loop to avoid a death spiral),
  and reports `alpha` so the renderer interpolates entity positions between ticks.

## 3. Determinism rules

1. All randomness in `src/sim` comes from `Rng` (sfc32) instances seeded from the world seed and a
   stream id (`rng.fork("worldgen")`, `rng.fork("ecology")`). `Math.random` is banned in `src/sim`
   (a test greps for it).
2. Player actions are `Command`s. The engine queues them and applies them at the start of the
   next tick, in arrival order, and appends them to the command log with their tick number.
3. Iteration order is index order over typed arrays — never `Map`/`Set` iteration over keys that
   depend on insertion timing from the UI.
4. Floating-point: only basic arithmetic and `Math.*` functions that are deterministic for the
   same engine; worlds are reproducible per JS engine (cross-browser bit-exactness is a non-goal).

## 4. World data schema (struct-of-arrays)

World size `W × H` tiles (`256×256` default, `128`, `512`, `1024` options). Tile index
`i = y * W + x`. Every layer is one typed array of length `W*H`:

| Layer | Type | Meaning |
| --- | --- | --- |
| `height` | `Float32Array` | Elevation, `0..1`. `SEA_LEVEL = 0.42`. Below is water. |
| `ground` | `Uint8Array` | Surface material, `Ground` enum (deep ocean … lava). Derived by `classify()` from height/moisture/temperature, but brushes may override it. |
| `moisture` | `Float32Array` | `0..1`, drives forest/swamp/desert; wetter near rivers. |
| `temp` | `Float32Array` | `0..1` base climate (latitude + altitude). Seasons add an offset at read time. |
| `feature` | `Uint8Array` | Tree / rock / ore / … on the tile (`Feature` enum). |
| `river` | `Uint8Array` | `0` none, `1` stream, `2` river, `3` great river, `4` lake. Derived by hydrology. |
| `cover` | `Uint8Array` | Seasonal overlay (`Cover`: snow, autumn, bare, dry, flood, ice). Never changes `ground`. |
| `flow` | `Float32Array` | Flow accumulation in rain units (derived, not saved). |
| `riverDist` | `Uint8Array` | 4-neighbour distance to river/lake, capped at 15 (derived, not saved). |
| `fertility` | `Float32Array` | Plant growth potential. (M3) |
| `owner` | `Uint16Array` | Settlement/kingdom id owning the tile, `0` = none. (M4) |
| `fire` | `Uint8Array` | Fire intensity / burn timer. (M3) |

### Entities (agents / creatures)

Capacity-bounded SoA pool (`EntityPool`), dense index with a free list:

| Field | Type | Notes |
| --- | --- | --- |
| `alive` | `Uint8Array` | 0 = free slot |
| `species` | `Uint16Array` | index into species table (content + evolved) |
| `x, y` | `Float32Array` | tile-space position |
| `px, py` | `Float32Array` | previous tick position (render interpolation) |
| `vx, vy` | `Float32Array` | heading |
| `age, energy, hp` | `Float32Array` | life |
| `state` | `Uint8Array` | FSM state (wander, flee, eat, …) |
| `genome` | `Uint32Array × G` | packed genes (M3) |
| `civ, unit` | `Int32Array` | civilization / settlement links (M4) |

Spatial hashing: a uniform grid of `8×8`-tile buckets rebuilt each tick (counting sort into
`bucketStart`/`bucketItems` Int32Arrays — no allocation per tick).

### Frame message (worker → main)

```ts
{
  t: "frame", alpha, speed, paused,
  diff: { idx: Int32Array, ground: Uint8Array, height: Float32Array, feature: Uint8Array,
          river: Uint8Array, cover: Uint8Array },   // parallel arrays, all transferred
  ents: Float32Array  // [x, y, px, py, species, flags] * count  (ENT_STRIDE = 6)
  stats: { tick, entities, tickMs, ticksPerSec, undoDepth }
}
```

Other messages: `init {size, seed, label, bench?}` and `load {data}` → `ready {w, h, seed, label,
tick, height, ground, feature, river, cover}`; `snapshot {id}` → `snapshot {id, data, tick}`
(deflate-compressed, transferred); `progress`, `error`.

### Commands (main → worker)

```ts
type Command =
  | { c: "strokeBegin" } | { c: "strokeEnd" }
  | { c: "brush", power: PowerId, x, y, radius, shape }
  | { c: "spawn", species, x, y, count }
  | { c: "undo" } | { c: "setSpeed", speed } | { c: "setPaused", paused }
  | { c: "newWorld", seed, size };
```

### Undo journal

A stroke (`strokeBegin` … `strokeEnd`) collects the **first** previous value of every tile it
touches (`index → {height, ground, feature}`) into packed arrays. `undo` restores them in reverse
and marks them dirty. The journal keeps the last 64 strokes.

## 5. Systems pipeline (per tick, in this order)

1. `commands` — apply queued player commands.
2. `hydrology` — priority-flood drainage + flow accumulation → rivers/lakes. Runs
   `HYDRO_DEBOUNCE_TICKS` (20) after the last height-changing edit, and once a season on worlds
   ≤ 256² (so erosion can re-route rivers). ~13 ms at 256², ~80 ms at 512², ~330 ms at 1024².
3. `seasons` — recompute `cover` for `ceil(h / 30)` rows per tick (whole map every 30 ticks).
   Per-tile hash jitter makes snow lines and autumn colour creep rather than flip.
4. `erosion` — river beds deepen a band of rows per tick (whole map once a season), floored
   just above sea level; dirty only when the change is visible.
5. `ecology` — plant growth/spread, fire spread (M3).
6. `agents` — needs, decisions, movement for creatures and people (M3–M4).
7. `civilization` — settlements, buildings, roads, trade (M4).
8. `society` — politics, religion, tech, diplomacy, war (M5).
9. `divine` — faith income, domain auras, rival god AI (M6).
10. `events` — chronicle log, discovery unlocks (M7).

Worldgen order: heights → climate → classify → thermal erosion (3 passes) → hydrology → carve
river channels → re-classify → hydrology again → wetter river valleys → classify → features →
initial seasonal cover.

Expensive systems are **amortized**: each tick processes a slice of the map (`rowsPerTick`), so
cost per tick stays flat as the world grows. Offscreen regions can be stepped at lower frequency
(LOD) because the renderer reports its viewport to the worker.

## 6. Rendering

* **World texture**: each tile is `TILE_PX = 4` texture pixels. The map is split into `32×32`-tile
  chunks, each an offscreen canvas (`128×128` px) painted from palette with per-tile hashed
  variation, hill-shading from the height gradient, water depth gradient and shore foam. A chunk is
  repainted only when a diff touches it (dirty-rect) — plus its neighbours' borders for shading.
* **Camera**: `x, y` in texture pixels, `zoom` in screen-px per texture-px. Visible chunks are
  `drawImage`d with smoothing off. Zoom is anchored on the cursor / pinch midpoint.
* **Sprites**: 8×8 pixel art defined as strings in `src/render/sprites.ts` and baked once into an
  atlas canvas. Entities are interpolated between ticks. Far zoom LOD draws 1-pixel dots.
* **Animated water**: per chunk, two RGBA effect frames (shore foam, open-water glints, river
  shimmer, bubbling lava) are built lazily into an LRU cache (96 chunks) and swapped every 420 ms
  — one draw per chunk, only when zoomed in (≥ 1.5). Chunks record which effects they need.
* **Clouds**: baked pixel clouds with shadows, drifting with *simulation* time (they stop when
  paused), fading out when zoomed close.
* **Day/night**: 720-tick days. A translucent wash (warm at dusk, deep blue at night) is drawn
  over the world, then additive glows (lava, Emberfox tails). Night depth shrinks at high game
  speed so fast-forward doesn't strobe; toggles in the menu; off by default for reduced motion.
* **Overlays** (later): heatmaps, territory borders, weather.
* A future WebGL path can replace the chunk compositor without touching the sim.

## 7. UI

* Pixel-styled DOM panels (CSS `image-rendering: pixelated`, hard drop shadows, 2-px borders),
  system monospace font, bitmap pixel font for the logo (rendered to canvas from `font5x7.ts`).
* **Bottom toolbar**: 6 tabs — Terrain, Peoples, Creatures, Nature, Destruction, Misc. Powers are
  data (`src/content/powers.ts`) with `tab`, `icon`, `kind`, `unlock` and `milestone`. Unbuilt
  powers render as "coming soon"; undiscovered creatures render as silhouettes ("Witness this
  creature in a world first!").
* **Left column**: Undo, Pause, Speed (×1/×2/×5/×10/×25), Inspect, Stats, and (later) Diplomacy,
  Wars, Bonds, Plague, Atlas, Codex.
* **Brush bar**: size (1–24) and shape (circle/square/spray).
* **Loading screen**: animated pixel planet on a starfield, rotating status lines and quotes
  (`src/content/flavor.ts`, 100+ of each kind combined), real progress from world generation.
* **Welcome modal**: logo, tagline, tips, NEWS / SAVES / CLOSE, a floating "wish upon a star"
  comet (feedback/thanks, the original-game equivalent of a rating prompt).

## 8. Persistence

* `src/save/snapshot.ts`: `"AEON" | u32 version | u32 headerLen | header JSON | sections`.
  The header holds seed, label, size, tick, entity counters, RNG states and system scheduling
  state; sections are the raw little-endian bytes of `height, moisture, temp, ground, feature,
  river, cover` and the entity pool arrays (up to `hi`, plus the free list so future spawn slots
  match). Derived layers (`flow`, `riverDist`) are recomputed on load. A restored engine continues
  bit-identically (tested).
* Compression: `CompressionStream("deflate-raw")`, run in the worker.
* `src/save/db.ts`: IndexedDB `aeonfall` with a `meta` store (name, seed, tick, size, thumbnail)
  and a `blobs` store, so the list never loads world data. Autosave slot every 2 min and on
  `visibilitychange → hidden`; the welcome modal offers **Continue**.
* Share string: `AEON1:` + base64url of the compressed snapshot (whitespace ignored), or a
  downloadable `.aeon` file. Sizes: ~730 KB compressed at 256², ~2.6 MB at 512², ~10 MB at 1024².
  A compact `seed + command log` share is a later improvement.

## 9. Content & mods

All gameplay data lives in `src/content/*` as typed JSON-compatible objects (species, traits,
buildings, techs, powers, events). Mod blocks (M8) are JSON documents validated against the same
schemas and hot-loaded into the worker.

## 10. Testing

* **Vitest** unit tests on the engine: RNG determinism, worldgen reproducibility, brushes, undo,
  entity pool, (later) every system.
* **Soak test**: 100k ticks headless with entities and random commands, asserting no exceptions,
  no `NaN` in any float layer, and entity counts within capacity.
* **Playwright** screenshots after every milestone (`npm run shots`).

## 11. Performance budget

| Target | Budget |
| --- | --- |
| Mid-range phone, 5k agents | 60 fps render, ≤ 8 ms sim per tick |
| Mid-range phone, 20k agents | 30 fps |
| Desktop, 20k agents | 60 fps |

Measured numbers are recorded in `docs/PROGRESS.md`.
