# Changelog

## 0.1.0 - first build (not yet run in Roblox Studio)

### Core loop
- Conveyor belt with 11 creatures by rarity (Snowman to Aurora Dragon), a cheap starter every 4th spawn, and server-wide callouts for Legendary and Mythic spawns.
- 8 bases with 6 to 16 creature slots. Creatures earn Candy Cash every second.
- Offline earnings: 50% rate, 2-hour cap (4 with VIP), from server timestamps, paid once per visit.
- Stealing: grab, vault-door hold, slowed carry, owner chase boost, tag to return, deliver at home. Revenge list, robbed shield, new-player shield.
- Base upgrades: slots, vault door, candy-cane lasers, nests. A 60-second lock priced by income.

### Grow a Garden hooks
- Nursery nests with timers that keep running offline; five eggs.
- Egg shop that restocks every 5 minutes, with the same stock on every server, a countdown and an announcement.
- Five mutations (Frozen, Candy, Golden, Glitter, Aurora) with callouts.

### 99 Nights hooks
- Blizzard Night every 4 minutes: countdown banner, dark sky, 2x income, doubled belt mutation luck, Krampus hunting carriers.
- Secrets: a golden present that hides at one of 10 spots, and an ice cave that opens only at night.

### Social and monetization
- Siren and "YOUR SNOWMAN WAS STOLEN!" alert, chase camera, callouts that name both players.
- Friend cash bonus, invite button, revenge tracking, global richest-bases leaderboard. No trading.
- 2x Cash, VIP, two base skins, Robux restock, 5-minute lock with cooldown, limited-time event shop. All IDs are placeholders.

### Safety
- Server-authoritative cash, ownership, steals and timers.
- `RemoteGuard` for every remote and prompt, with an audit script.
- Anti-teleport movement budget, busy flags against double steals, remove-then-add transfers.
- DataStore retries, session lock, save cleaning.

### Tools
- `tools/check.sh`: compile, type check, lint, TestHarness, economy sim, sound check, remote audit, and five sims that run the real server on a Roblox mock.
- `Config.Debug`: 10x timers and owner-only chat commands, including `/dummy` for solo steal testing.
- Preview renders of the generated map and creatures in `docs/screenshots`.

### Fixed during development
- **Saves:** the save table was handed to BaseManager through a BindableEvent, which copies tables in real Roblox, so nothing a player did would have been saved. Found by an independent code review; the mock now copies tables the same way, and the save and steal sims fail without the fix.
- Also from that review: shutdown now waits for saves already in flight; the spawn teleport waits until the character is in the world; prompts are limited per player by distance instead of `Enabled` (which could stick); panel scrolling no longer relies on `AutomaticCanvasSize` under a `UIScale`; Roblox's player list is hidden so it can't cover the right-hand buttons; streaming is switched off in the Rojo project; creatures stand on pedestals instead of sinking into them; the steal-alert border is drawn on screen.
- Nests overlapped the left column of creature slots (seen in a preview render); slots moved, with a test.
- Friend bonus was not recalculated when a friend left (the leaving player is still listed during `PlayerRemoving`).
- Seeds 1, 2, 3 gave nearly the same egg-shop stock (weak seeding); seeds are now scrambled.
- A player leaving while another server still held their save could be marked as saveable.

### Known gaps
- Never run in Studio; the client is untested beyond compile and type check.
- No rebirth or late-game cash sink.
- Krampus has no pathfinding.
