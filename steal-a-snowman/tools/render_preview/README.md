# Preview renders

`render.sh` re-renders `docs/screenshots/` from the **exact parts the game code generates**, without Roblox Studio:

```sh
tools/render_preview/render.sh
```

1. `tools/run_sim.py export`, `export-night` and `creatures` run the real server code on the Roblox mock and print every visible part as CSV (the map with 8 players in their bases, the same map during a Blizzard Night, and a creature line-up).
2. `viewer.html` draws the CSV with three.js; `shoot.js` screenshots each view with headless Chromium (Playwright).

Needs `luau`, `node` with Playwright + Chromium, and `npm` (for `three@0.160.0`).

These are three.js renders, not Roblox. They show the real geometry, colours and materials. They do **not** show Roblox lighting, particles, the UI, name tags, prompts or avatars, and the snowfall is approximated. Belt creatures are placed where the server knows they are (the mock does not run tweens).
