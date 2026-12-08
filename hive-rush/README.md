# Hive Rush

*You are the fastest bee in a living hive, carving through a glowing honeycomb tunnel at
impossible speed.* A premium pixel-art racing game for iOS (and the web), by Gleyde Technologies.

**Gleyde Technologies, LLC · Created by Sam Eyde III**

Phaser 3 + Vite + TypeScript (strict). Capacitor (iOS) and Supabase arrive in later stages.

## Run it

```bash
cd hive-rush
npm install
npm run dev            # http://localhost:4317 (also on your LAN: open it on a phone)
```

On a phone, open `http://<your-computer's-LAN-IP>:4317/?perf` to see live frame times.

| URL switch | what it does |
|---|---|
| `?perf` or `#perf` | performance overlay (also the `P` key) |
| `?notitle` | start in the flythrough without the title |
| `?at=1150` | start at a track distance (m); keys `1`–`6` jump to each zone |
| `?speed=22` | attract-mode cruise speed |
| `?backend=canvas` / `?backend=graphics` | the losing renderer backends, for re-benchmarking |
| `?q=0` / `?q=1` / `?q=2` | pin adaptive quality (full / shorter detail range / reduced effects) |
| `?nopost` | skip the WebGL post-FX |
| `?capture` | manual clock for deterministic captures (tests drive `window.__hive`) |

Tap or `Space` toggles the title over the flythrough.

## Test

```bash
npm run typecheck
npm test                       # unit, determinism and golden-image tests (Vitest)
npm run build && npm run e2e   # Playwright on every installed engine (CI: Chromium, Firefox, WebKit)
UPDATE_GOLDEN=1 npm test       # re-bless golden images after an intended look change
npm run build && npm run bench # renderer backend benchmark -> bench/results.md
npm run build && npm run capture  # deterministic flythrough -> docs/stage2/ (needs ffmpeg)
```

CI: `.github/workflows/hive-rush.yml` (typecheck, unit, build, size budget, then the browser suite
on Chromium, Firefox and WebKit). Nothing deploys unless it passes on all three.

## Layout

```
src/
  core/      fixed-step loop, seeded RNG (sfc32), integer-scale display, settings, event bus
  sim/       pure deterministic simulation (attract pilot now; race sim from stage 3)
  world/     tunnel geometry, zones (data/zones.json), bend, cell-type system
  render/    tunnel renderer, atmosphere, software raster + backends, post-FX, display lists
  ui/        title, bitmap font, perf overlay
  scenes/    the Phaser scene that wires it together
  data/      zones.json (palettes, cell weights, fog, bend, ...)
  entities/ audio/ skins/ meta/ net/   later stages
tests/unit   Vitest: RNG, loop, resolution, zones, cells, bend, pilot determinism, raster, golden images
tests/e2e    Playwright: boot + integer scale + credit at phone/desktop sizes, frame content, determinism, fps
```

How it works: [DESIGN.md](DESIGN.md). Progress and numbers: [STAGE_REPORT.md](STAGE_REPORT.md).

## Build stages

1. Scaffold — **done**
2. Tunnel renderer — **done, awaiting look review**
3. Player and feel foundation
4. Objects, collisions, juice v1
5. Track generator + fairness solver + zones
6. Rivals, slipstream, race rules, results, nemesis
7. Audio
8. Flow, Carve, Honey Surge, HUD, title, onboarding
9. Meta
10. Skin system
11. Backend (Supabase)
12. Seasons, Royal Pass, StoreKit, remaining skins
13. Share / auto-clip, photo mode, accessibility, localization
14. Balance, performance on devices, TestFlight, App Store assets
