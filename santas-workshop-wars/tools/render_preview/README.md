# Map preview renders

These scripts render the **exact parts MapBuilder.luau generates** without Roblox Studio:

1. `python3 tools/run_sim.py export path/to/luau > raw.txt`. Copy the lines between `BEGIN_PARTS` and `END_PARTS` into `parts.csv`.
2. Put `viewer.html` and `parts.csv` in one folder, then `npm install three@0.160.0` there.
3. Serve the folder (`python3 -m http.server 8765`), then run `node shoot.js overview plaza workshop path top groves` to take the screenshots with headless Chromium (Playwright).
4. Tree close-ups: `python3 tools/run_sim.py trees path/to/luau`, copy its parts into `trees.csv` in the same folder, then run `node shoot.js tree-center tree-pine tree-spruce tree-decorated tree-frosted tree-lineup`. This gallery shows the CenterTree and one of each giant-tree template, side by side on snow.
5. Items and units work the same way: `run_sim.py items` → `items.csv` (views `items-t1` … `items-t4`, `items-levels`), and `run_sim.py units` → `units.csv` (views `units`, `unit-nutcracker`, `unit-witch`). The export (`parts.csv`) shows plot 1 fully maxed (20 items at Lv3, Workshop Lv6) and the other plots at mixed levels.

These are three.js renders, not Roblox. They show the real geometry, colours and materials (Neon parts glow through bloom). They do **not** show Roblox Future lighting, the aurora, real particles, UI, avatars or units. The snowfall is approximated. Every machine is shown as already built.
