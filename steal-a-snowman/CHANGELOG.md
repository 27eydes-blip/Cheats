# Changelog

## 0.1.0 (first playable)

Built in six parts, each committed with `tools/check.sh` passing.

### Part 1: toolchain, shared rules, economy core
* Rojo project, rokit (rojo 7.4.4, selene 0.27.1, stylua 2.0.2, luau-lsp 1.70.1), selene std `roblox_sas`, stylua config.
* `tools/check.sh`: compile, luau-lsp type check with the Roblox definitions, selene, the TestHarness on the `luau` runtime, remote and sound audits, mock-Roblox sims.
* `Config` (every tunable value), `GameMath` (every rule as a pure function), `Remotes`, `Util`, `Safe`.
* `DataManager` (UpdateAsync with retries, a session lock, Broken-on-outage), `RemoteGuard` (+ guarded prompts), `BaseManager` (bases, income tick, offline payout, slots, vault, lasers, Candy Lock, sell), `ConveyorManager`, `MapBuilder`, `CreatureBuilder`, `Main`.
* `TestHarness` + `EconomySim` (the first 2 minutes are fun, rich players can't snowball forever); sims `map`, `economy`, `data`.

### Part 2: stealing
* `StealManager`: a server-timed grab, the carry, and delivery. A siren and alert for the owner, the stolen callout, chase-cam flag and feed. Tags, the laser fence, timeouts, death and leaves all return the creature. Revenge.
* Exploit guards: teleport and speed-hack detection, no double steals, the owner is saved before the thief receives (no dupes), no selling mid-steal, a victim shield, join protection; Broken profiles can't rob or be robbed. Sim `steal`.

### Part 3: nursery, nights, secrets
* `NurseryManager`: a 5-minute rotating egg shop (the same on every server), restock callouts, plant and hatch with offline timers, mutation callouts.
* `NightManager`: the Day, Warning and Blizzard Night cycle, 2x income, a luckier belt, and Krampus hunting carriers.
* `SecretManager`: the Golden Present on the Giant Tree and the Hidden Glacier Cave. Sim `world`.

### Part 4: social, monetization, debug
* `SocialManager`: friend bonus, invite reward, global leaderboard, richest-base beacon.
* `MonetizationManager`: 2x Cash and VIP passes, personal restock, a limited Robux 5-minute lock, a Snowflake bundle, cosmetic skins and the event shop. ProcessReceipt is idempotent. All ids are TODO(ID).
* `DebugManager`: owner-only chat commands. Sim `social`.

### Part 5: phone-first client
* HUD with a context button, Panels (Shop, Nursery, Base, Revenge, Board, Store, Settings), StealFX (siren, slow-mo chase cam, callouts, feed, offline popup), WorldFX (snow, night sky, twinkle, pot timers), GraphicsSettings (Low/Medium/High/Auto), Audio, DebugOverlay, LoadingScreen.
* Sims `client` (every client module and panel) and `boot` (the real Main with all managers).

### Part 6: docs and previews
* README, STUDIO_TEST_STEPS, LAUNCH (titles, thumbnails, trailer), this changelog.
* `tools/render_preview` (three.js renders of the real generated parts), plus `docs/screenshots/preview-*.png`.
