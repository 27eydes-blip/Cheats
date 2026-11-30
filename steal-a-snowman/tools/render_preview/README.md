# Preview renders

These scripts render the **exact parts MapBuilder.luau and CreatureBuilder.luau generate**, without Roblox Studio, into `docs/screenshots/`:

1. From `steal-a-snowman/`: `python3 tools/run_sim.py export path/to/luau > /tmp/raw.txt` and `python3 tools/run_sim.py creatures path/to/luau > /tmp/raw2.txt`. Copy the lines between `BEGIN_PARTS` and `END_PARTS` into `tools/render_preview/parts.csv` and `tools/render_preview/creatures.csv` (`tools/render_preview/render.sh` does all of this).
2. In `tools/render_preview/`: `npm install --prefix . --no-package-lock three@0.160.0` (`--prefix .` matters: without it npm walks up to the repo-root package.json). You also need Playwright with Chromium.
3. Serve the folder (`python3 -m http.server 8765`) and run `node shoot.js overview base belt lasers night tree cave creatures mutations`.

These are three.js renders, not Roblox. They show the real geometry, colours and materials (Neon parts glow through bloom). They do **not** show Roblox lighting, particles, BillboardGui tags, UI or avatars. The snowfall is approximated. The export fills three bases with creatures, fires one base's lasers, shows one lock dome and the richest-base beacon, and puts the night Krampus near the belt.
