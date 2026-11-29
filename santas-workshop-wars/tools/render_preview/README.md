# Map preview renders

These scripts render the **exact parts MapBuilder.luau generates** without Roblox Studio:

1. `python3 tools/run_sim.py export path/to/luau > raw.txt`. Copy the lines between `BEGIN_PARTS` and `END_PARTS` into `parts.csv`.
2. Put `viewer.html` and `parts.csv` in one folder, then `npm install three@0.160.0` there.
3. Serve the folder (`python3 -m http.server 8765`), then run `node shoot.js overview plaza workshop path top` to take the screenshots with headless Chromium (Playwright).

These are three.js renders, not Roblox. They show the real geometry, colours and materials (Neon parts glow through bloom). They do **not** show Roblox Future lighting, the aurora, real particles, UI, avatars or units. The snowfall is approximated. Every machine is shown as already built.
