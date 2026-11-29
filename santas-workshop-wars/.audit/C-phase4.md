# Agent C — client UI files — Phase 4

## Fixed

- **Portrait-phone HUD overlap** — src/StarterPlayer/StarterPlayerScripts/Client/UIController.luau applyScale (~75-135), buildCaptureBar (`refs.Capture`); src/StarterPlayer/StarterPlayerScripts/Client/SocialClient.luau Start (`place`) — Cause: the HUD was laid out for landscape only. At 360x640 (scale 0.55 → 654.5 x 1163.6 design units) and 390x844 (0.55 → 709 x 1534.5):
  - the 260-wide Cash panel (x 12..272) and Nice List (x 382..642) at y ≈ 113 overlapped both ends of the 580-wide capture bar (x 37..617, y 60..136);
  - the timer (y 10) and capture bar sat under the Roblox top-bar icons (top bar ≈ 105 units tall at 0.55);
  - the 760-wide banner ran off both sides.

  Fix: when the design area is taller than wide, everything is stacked: top bar → timer at `top` → capture bar at top + 50 → Cash (left) and Nice List (right) at capture + 84. Toasts sit 86 under the capture bar, as before. The banner is at most designW − 24 wide. UIController exposes `Layout` / `LayoutChanged`, and SocialClient keeps its button grid and emote wheel at max(250, CashBottom + 12). Hand-checked numbers (58 px top bar → top = 113.5):
  - 360x640: timer 113.5..157.5, capture 163.5..239.5 (x 37..617), Cash 247.5..371.5 (x 12..272), Nice List from 247.5 (x 382.5..642.5), social buttons 383.5..523.5 (x 12..152), emote wheel 363.5..579.5 (x 164..380 — clear of the Nice List at 382.5). Nothing overlaps.
  - 390x844: same y values; the Nice List is at x 437..697 and the capture bar at x 64.5..644.5.
  - Landscape/desktop are unchanged: timer 10, capture 60, panels at `top`, toasts 146, banner 760, social at 250. For example 640x360 → 1164 wide, top 113.45 → CashBottom 237.45 → social max(250, 249.45) = 250.

  — Phase 4
- **Rapid taps on Equip/Buy re-fetch the shop once per tap** — src/StarterPlayer/StarterPlayerScripts/Client/ShopUI.luau ShopUI:Reload — Cause: every Equip/BuyCosmetic/BuyPass/BuyEventItem tap scheduled its own Reload, and each one re-opened the panel and called InvokeServer("GetShopData"). That RemoteFunction is rate-limited to 10 per 5 s, and when the limit is hit the server returns nil, so the panel showed "The elves are busy". — Fix: Reload is debounced per panel (token); only the latest call's delay runs. — Phase 4
- **Daily "Open Gift" sends a claim per tap** — ShopUI.luau buildDaily — Cause: the button stays until the Reload 1 s later, so double or triple taps sent several ClaimDaily requests. The server rejects them ("Patience, little elf!"), but each tap played local confetti and scheduled a reload. — Fix: one claim per panel build (`claimSent`). — Phase 4

## Checked: client values are never authority

- Every colour/lock/"MAX"/"Not available" state in Barracks, Upgrades, Rebirth, Quests, Shop, Event and Daily is cosmetic. The grey Barracks/Upgrade/Rebirth buttons still send the request, and the server decides and Notifies the reason. Lock overlays only swallow taps on locked unit cards (the server also checks the unlock item). The client-side gates (quest `done and not Claimed`, pass `Owned`, event `Active`, ReadyUp once per results) only skip requests the server would refuse. They never grant anything.
- Prices and costs on the client are display-only (Config.UpgradeCost matches GameMath.UpgradeCost; the server computes its own). Cash, Item_, Upg_, Points and so on are read from server attributes. The client never writes an attribute.
- Remotes fired from my files (19 call sites) are all one-shot user actions or one-time events: TutorialDone once (`finished`), ReadyUp once (`readyPressed`), JoinFriend (prompt destroyed on click), the Emote wheel (hidden on click), and the auto-cheer once per RoundEnded. The only loops (Daily/Event countdowns, tutorial step loop, the LoadingScreen wait) fire nothing, or fire a single debounced Reload at the end.

## Cross-file (not my files)

- (still open) GraphicsSettings save() fires SaveSettings on every settings tap with no debounce, and the server rate limits can drop the final state. Debounce it in GraphicsSettings.
