# Changelog: Santa's Workshop Wars

Each entry lists what changed and the **decisions** made along the way
(the work was done autonomously, so the reasoning is written down here).

## Stage 1: Get it running

### Code review fixes (both reviews applied)
- **Server:**
  - The round loop now survives errors (BeginRound/EndRound wrapped in `pcall`, with a per-player `pcall` inside).
  - Session-locked DataStore saves.
  - Robux receipts are saved *before* cash is granted.
  - Gift boxes and buy pads check the character is really nearby.
  - The collector keeps paying out while you stand on it.
  - Cosmetics redress when data loads late.
  - Mid-round joiners spawn straight on their plot.
  - `MapBuilder` sets `CanCollide` before `CanQuery`.
- **Client:**
  - Toasts, banners and menu buttons moved to an overlay gui (DisplayOrder 20) above pop-up windows.
  - Taps on a window no longer fall through to the backdrop.
  - HUD panels sit below the Roblox top bar (`GuiService.TopbarInset`).
  - Background sounds start one by one, so one unset ID can't silence the rest.
  - Snow lifetime 9–12 s → 5–6.5 s, which roughly halves the live particle count.
  - The Low preset now also applies to effects created later.
  - The leaderboard and capture bar only rebuild when their data changes.

### Rojo
- `default.project.json` already mapped `src/` → ReplicatedFirst / ReplicatedStorage.Shared / ServerScriptService / StarterPlayerScripts.
- Added `rokit.toml` (pins rojo 7.4.4, stylua, selene), `stylua.toml`, `selene.toml` and a `.gitignore` for build output.

### Audit fixes
- `ShopUI`: replaced `AutomaticCanvasSize` with a hand-computed canvas height. The automatic version miscalculates under a `UIScale`, which could make the bottom of the shop unreachable on phones.
- `PlotManager`: a missing `Map.Plots` folder now warns instead of yielding forever (that would have blocked every module after it).
- `EffectsClient`: `WaitForChild("Plots")` now has a timeout.
- `DataManager`: the shutdown (`BindToClose`) save now releases the session lock. Otherwise the next server would wait up to 18 s to load.

**Decision:** the full line-by-line QA audit (QA phases 1–5) runs *after* stages 2–8, so it covers the final code rather than code that later stages rewrite.
