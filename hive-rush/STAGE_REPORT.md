# Stage report — stages 1 and 2

**Status:** stage 1 (scaffold) done. Stage 2 (tunnel renderer) done and **waiting for your look
review** before stage 3. All numbers below were measured in a cloud Linux container (4 vCPU,
software WebGL); **nothing has been measured on a real phone yet** — see "Not yet verified".

## Stage 2: the flythrough

Deterministic 20 s zone tour (title, then a cut into each zone boundary; the clock is the game's
own 60 Hz sim, every frame rendered and captured at internal resolution, shown here at 2×).
`npm run capture` regenerates everything; the full 20 s MP4 is written to `.capture/` (not
committed, ~14 MB).

![flythrough excerpt: Brood Nursery into Honey Vault](docs/stage2/flythrough.gif)

| Title (attract mode) | Forager's Gate | Brood Nursery | Honey Vault |
|---|---|---|---|
| ![](docs/stage2/title.png) | ![](docs/stage2/forager.png) | ![](docs/stage2/nursery.png) | ![](docs/stage2/vault.png) |

| Pollen Stores | Wasp Invasion | Royal Chamber |
|---|---|---|
| ![](docs/stage2/stores.png) | ![](docs/stage2/wasp.png) | ![](docs/stage2/royal.png) |

What is in these frames:

- **Honeycomb** of regular hexagons in wall space, 18 columns, odd rows offset; corner cells fold
  across two walls (drawn as two planar halves).
- **Real recesses with parallax:** near cells have bevelled wax rims (lit near lip, shadowed far
  slope), a back face pushed behind the wall, and the inner side faces that face the camera, all
  clipped to the opening in screen space.
- **Seven materials:** plain wax, capped cream wax (dome + highlight), honey (emissive, slow
  shimmer, bright meniscus, glow), brood (larva wiggling), pollen (orange / yellow / violet
  granules), torn (ragged, grey-red), royal (gold rim, glowing jelly, ornate ring).
- **Lighting:** zone ambient + the bee's headlamp (falloff) + emissive neighbour glow + a
  Blinn-Phong glint that slides as the bee moves; per-cell brightness and hue jitter; 8-step
  indexed ramps per material with 4×4 Bayer dithering between steps; 16-level fog baked into the
  ramps, dithered per cell.
- **Bend:** curvature from 4 sine octaves per axis, integrated outward from the camera each
  frame; the tunnel snakes left/right/up/down. **Camera** rolls toward the bee with a 0.12 s lag,
  tiny sway, FOV breathes ~10% wider on boost.
- **Atmosphere:** stepped vanishing-point glow, ~55–120 pollen motes with speed streaks and
  wing-fan gusts, honey drips that stretch and fall from the ceiling, god-rays, worker-bee
  silhouettes crawling over far cells, flickering light in Wasp Invasion.
- **Six zones** with their own palettes, fog, tunnel width (wide → narrow Pollen Stores → vast
  Royal Chamber), cell mixes and bend intensity, blended over 40 m (cell types speckle across the
  blend, palettes and fog morph). Zone banner slams in on entry.
- **Post-FX (WebGL):** bloom (threshold + 2-pass blur at half res), chromatic edge aberration
  scaling with boost, dithered vignette, Bayer dither + 32-colour per-zone palette quantisation,
  palette-exact film grain; shimmer / desaturate / gold-grade hooks ready for Surge and hits.
  Every effect toggleable; Canvas fallback without WebGL.
- **Title:** HIVE RUSH logo (5×7 display face, italic, honey gradient, outline, drop shadow),
  tagline, pulsing TAP TO FLY, and **"Gleyde Technologies, LLC · Created by Sam Eyde III"** on a
  dark band at the bottom (also in the DOM for screen readers; e2e-tested at phone and desktop
  sizes).

## Renderer benchmark (the stage 2 "pick the winner with data" decision)

Same display lists, three backends, Honey Vault (the heaviest zone), internal 195×422 (iPhone 12
portrait), Chromium, real time. CPU throttling via DevTools is a rough stand-in for slower phones.
`npm run bench` → `bench/results.md`.

| backend | CPU throttle | adaptive quality | fps | CPU/frame p50 | p95 | build | raster/draw | upload | Phaser render | polys |
|---|---|---|---|---|---|---|---|---|---|---|
| **soft** | 1x | 0 | 55.6 | **5.4 ms** | 8.4 ms | 1.9 | 3.0 | 0.3 | 0.2 | 5131 |
| canvas | 1x | 0 | 38.2 | 14.4 ms | 18.6 ms | 1.8 | 4.1 | 8.0 | 0.2 | 5199 |
| graphics | 1x | 0 | 24.8 | 17.4 ms | 21.4 ms | 1.9 | 1.0 | 0 | 14.0 | 5165 |
| soft+adaptive | 1x | 0 | 57.8 | 5.3 ms | 7.7 ms | 1.8 | 2.9 | 0.3 | 0.1 | 5147 |
| soft | 2x | 0 | 37.2 | 13.0 ms | 19.3 ms | 4.7 | 7.0 | 0.7 | 0.5 | 5124 |
| canvas | 2x | 0 | 20.0 | 35.7 ms | 55.2 ms | 4.4 | 10.5 | 19.9 | 0.5 | 5158 |
| graphics | 2x | 0 | 14.6 | 41.9 ms | 61.7 ms | 4.8 | 2.5 | 0 | 34.8 | 5170 |
| soft+adaptive | 2x | 2 | 49.0 | 7.8 ms | 10.8 ms | 2.4 | 4.1 | 0.6 | 0.4 | 1872 |
| soft | 4x | 0 | 26.0 | 24.1 ms | 28.8 ms | 8.2 | 13.3 | 1.3 | 1.0 | 5169 |
| canvas | 4x | 0 | 11.5 | 71.5 ms | 84.1 ms | 8.6 | 21.5 | 40.2 | 1.0 | 5131 |
| graphics | 4x | 0 | 9.4 | 79.3 ms | 102.3 ms | 8.6 | 4.5 | 0 | 64.3 | 5195 |
| soft+adaptive | 4x | 2 | 31.8 | 16.1 ms | 22.2 ms | 4.7 | 8.6 | 1.3 | 0.9 | 1878 |

**Winner: software scanline raster → CanvasTexture**, 2.7× cheaper than Canvas2D paths and 3.2×
cheaper than Phaser Graphics at 1×, and the only one with hard, palette-exact pixel edges and true
Bayer dithering. (Canvas2D loses on its anti-aliased canvas upload; Graphics loses on tessellating
~5,000 polygons a frame.) The other two stay behind `?backend=` for re-benchmarking on devices.
"fps" in the 1× rows is capped by the container's software WebGL (SwiftShader), not by the CPU
work; the post-FX alone costs ~0 ms of main-thread CPU.

Optimisations made during the stage, from the profiler: edge-walking polygon fill (O(1) per
scanline), dithered spans written 4 px at a time, bevelled rim segments instead of a full hex under
every opening (less overdraw, and a better lit lip), no base fill under cavities, one capped glow
disc per emissive cell. Net: tunnel raster 4.2 → 2.7 ms, CPU/frame 6.6 → 4.8–5.4 ms.

**Adaptive quality** (new): if CPU/frame p50 stays above 10 ms, the near-detail range drops from
9 m to 6 m, then to reduced effects (flat openings, no rays/glows, half the motes); it steps back up
when there is headroom. Pinned with `?q=` for benchmarks.

## Stage 1: scaffold

- `hive-rush/`: Vite 7 + Phaser 3.90 + TypeScript 5.9 strict (`noUnusedLocals`,
  `noImplicitOverride`, `verbatimModuleSyntax`, ...). Production build: app 61 KB + Phaser 1.2 MB
  (333 KB gzip).
- `pixelArt`, `roundPixels`, `antialias: false`; integer-scaled low-res target (iPhone 12:
  195×422 at 6×) with `image-rendering: pixelated`.
- Fixed-step 60 Hz sim with interpolated rendering (unit-tested at 30/60/90/120/144 Hz displays:
  exactly 60 ticks per second, alpha in [0, 1)).
- Seeded sfc32 RNG + stateless hashes; `sim/` is Phaser-free and clock-free.
- CI: `.github/workflows/hive-rush.yml` — typecheck, unit tests, build, bundle-size budget, then
  the browser suite on **Chromium, Firefox and WebKit** (matrix).

## Tests

| suite | count | result (local) |
|---|---|---|
| Vitest unit: RNG (pinned sequence), fixed-step loop, resolution picker (9 devices), geometry, zone coverage + continuous blending, ramps, cell determinism + weight distribution per zone, bend smoothness/bounds, attract-pilot determinism, raster edge rules / dither / additive | 35 | pass |
| Renderer golden images (4 zones, 195×422, software path; `UPDATE_GOLDEN=1` to re-bless) + palette richness | 5 | pass |
| Playwright e2e × 3 engines: boot + integer scale + credit (iPhone portrait, landscape, desktop), non-blank rich frame with the credit band, pixel-identical replay, real-time fps + 60 Hz tick rate | 6 × 3 | **18/18 pass** |

Frame rate in the e2e suite (headless, real time, 4 s window):

| engine | renderer | fps | sim ticks/s | CPU/frame p50 |
|---|---|---|---|---|
| Chromium | WebGL + post-FX | 59.4 | 59.9 | 4.8 ms |
| Firefox | Canvas fallback (no WebGL in this container) | 60.0 | 60.0 | 6 ms |
| WebKit | WebGL + post-FX | 61.7 | 60.2 | 8 ms |

(Firefox and WebKit round `performance.now()` to 1 ms.)

On GitHub's hosted runners (no GPU) Chromium composited the WebGL post-FX in software at
33–40 fps, while its CPU frame work stayed at 4.9 ms p50 / 6.9 ms p95 and the sim held 60 ticks/s.
So in CI the 60 fps gate is the game's own CPU frame time: **p95 < 12 ms on every engine**.
The wall-clock floor is 25 fps there, and 55 fps (Chromium default) on machines with a GPU.

## Not yet verified / honest gaps

- **No real-device numbers yet.** The 1× row approximates a fast phone core (iPhone 12 class);
  the 2× row is closer to a mid-range Android, and there full quality costs 13 ms/frame, so
  adaptive quality drops to reduced effects to stay near 60. Next step: run `?perf` on an iPhone 12
  and a mid Android (dev server on the LAN, or the TestFlight build later) and record them here.
- The tunnel CPU cost (build 1.8 + raster 2.7 ms ≈ 4.5 ms) is over the 3 ms tunnel budget from
  the spec at full detail. See "Tune next".
- Cross-engine bit-exact determinism is not claimed yet: replays are pixel-identical within an
  engine (tested); race-critical math moves to fixed-point / table trig in stage 6 before ghosts
  and server re-simulation rely on it.
- Capacitor (iOS shell) and Supabase are not wired yet (planned for stages 11–14; nothing in
  stages 1–2 needs them).
- The project lives in `hive-rush/` of this repository on branch `claude/elegant-galileo-5kbszv`
  (the session's repository). It is self-contained and can move to its own private `hive-rush`
  repo with history via `git subtree split -P hive-rush`.

## Tune next

1. **Real-device pass** (iPhone 12, mid Android): frame time, thermal behaviour over 3 minutes,
   and whether adaptive quality ever needs to engage on the iPhone.
2. **Get the tunnel under 3 ms:** move geometry + raster to a Web Worker with an
   `OffscreenCanvas`/transferable buffer (the main thread then only uploads), or cache far-LOD rows
   (they change slowly) and re-raster only near rows.
3. **Look:** Honey Vault and Royal Chamber run hot (lots of near-white); pull their wax ramps
   down a step so the honey glow carries the brightness. The capped cells' highlight dots read a
   little busy at mid distance. Give each zone a signature silhouette element (stage 5 set pieces).
4. **Palette quantisation** costs a 32-colour search per pixel on the GPU; on software WebGL that
   is the only thing holding 1× under a locked 60. Precompute a 32³ LUT per zone if real devices
   show any GPU cost.
5. **Cell breathing on the kick** and boost-gate placement wait for the beat clock (stage 7).
