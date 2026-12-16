# AEONFALL

An original pixel-art god-simulator sandbox. Shape the land, seed the living, and watch the ages
fall. Runs in any modern browser, installs as a PWA on iOS/Android, and needs no server.

![World view](docs/screenshots/03-world.png)

| Rivers & lakes | Winter | Night |
| --- | --- | --- |
| ![Rivers](docs/screenshots/08-rivers-close.png) | ![Winter](docs/screenshots/10-winter.png) | ![Night](docs/screenshots/09-night.png) |

| Close up | Phone |
| --- | --- |
| ![Zoomed](docs/screenshots/04-zoomed.png) | ![Mobile](docs/screenshots/07-mobile-world.png) |

## What's in it

- Seeded island worlds with 21 ground types, rivers and lakes from real drainage, erosion,
  and seasons (snow lines, autumn, floods, drought, ice).
- A deterministic simulation in a Web Worker; creatures that wander by habitat.
- Terrain brushes, creature spawning, undo, inspect.
- Saves in the browser (IndexedDB) with autosave, shareable world strings and `.aeon` files.
- Animated water, drifting clouds, a day/night cycle, synthesized sound.
- Installable PWA that works offline, touch-first controls.

## Play locally

```bash
cd aeonfall
npm install
npm run dev          # http://localhost:5173
```

URL options: `?seed=amber-isle-101` (same seed → same world), `&size=128|192|256|512|1024`,
`&nowelcome=1`, `&bench=20000` (scatter N creatures for profiling).

### Controls

| | Desktop | Touch |
| --- | --- | --- |
| Move camera | Right/middle drag, WASD, or left drag with no power selected | One finger (no power) / two fingers |
| Zoom | Mouse wheel, `+` / `−` | Pinch |
| Use a power | Pick it in the bottom bar, then left click / drag | Tap / drag |
| Undo | Ctrl/Cmd+Z | ↶ button |
| Pause / speed | Space / ⏩ button | Buttons on the left |
| Brush size | `[` `]` | − / + above the bar |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Icons → typecheck → production build in `dist/` (static, deploy anywhere) |
| `npm test` | Vitest unit tests + the 100k-tick soak test |
| `npm run soak` | Only the soak test |
| `npm run shots` | Playwright smoke test + screenshots into `shots/` (needs a running server) |
| `node scripts/bench.cjs` | fps / sim cost at 0, 5k and 20k creatures |

## Docs

- [docs/DESIGN.md](docs/DESIGN.md) — architecture, determinism rules, data schema.
- [docs/PROGRESS.md](docs/PROGRESS.md) — milestone log, measurements, known issues.

All art, text and sound in AEONFALL are generated in code for this project.
