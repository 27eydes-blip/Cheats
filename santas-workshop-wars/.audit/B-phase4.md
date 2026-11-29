# Audit B, Phase 4 (exploit protection: server core + shared)

- **Gift Bank can go negative and hand out free cash**: src/ServerScriptService/Server/MonetizationManager.luau:90 and :224. Cause: ProcessReceipt adds the pack to `GiftBank` and then yields in `DataManager:Save`. If a round starts during that yield, `TakeBankForRound` pays up to 400 of the not-yet-saved cash into the round. If the save then fails, the rollback `GiftBank -= pack.Amount` leaves the bank negative (0 + 1000 - 400 - 1000 = -400), and the player keeps the 400 without paying (Roblox was told NotProcessedYet). Fix: a per-user `bankSaving` counter freezes the bank while a receipt save is running (TakeBankForRound returns 0, and the cash stays for the next round), and the rollback is clamped at >= 0. Phase 4
- **Collector pad can be collected from anywhere**: TycoonManager.luau:507-522. Cause: an exploiter can fire Touched for their own character parts from any distance (firetouchinterest). The collector handler checked owner and health but not distance, so cash was collected from the plaza in the middle of a fight. Buy pads already had a 10-stud check. Fix: the HumanoidRootPart must be within half the pad's size + 6 studs. Phase 4
- **Event shop buys for free on a corrupted Snowflakes value**: EventManager.luau:78. Cause: `NaN < price` is false, so NaN Snowflakes passed the price check and stayed NaN. Fix: a value that isn't a number, or is NaN, counts as 0 (and is reset), and the price is clamped to >= 0. Phase 4
- **Touched handlers error on parts being destroyed**: TycoonManager.luau:148 and :507. Cause: `hit.Parent` can be nil for a part that is being removed, and the handlers indexed it (`hit.Parent:FindFirstChildOfClass`). Fix: return early on a nil parent, and type-check the root as a BasePart. Phase 4
- **Remote argument hardening**: TycoonManager.luau:249 (BuyUpgrade id up to 32 characters, and the player must own a plot), QuestManager.luau:113 (ClaimQuest index must be a whole number 1..PerDay; 1.5 used to round down and claim quest 1), ShopManager onEquip (slot up to 16 characters, id up to 64), EventManager (id up to 64), MonetizationManager BuyPass/BuyCashPack (up to 32) and BuyCosmetic (up to 64), SocialManager Emote (up to 32) and JoinFriend (friendId a whole number from 1 to 2^53 and not yourself; jobId 8-64 characters of hex digits and dashes; NaN or inf ids used to reach IsFriendsWith). Cause: arguments were only type-checked, and long strings, fractional numbers and NaN got through. Fix: `RemoteGuard.String` / `RemoteGuard.Int` on every client-supplied argument. Phase 4

## Verified OK
- **Remotes.luau**: remotes are created only on the server (`RunService:IsServer()`), and each name only if `FindFirstChild` finds nothing, so none is created twice. Clients only `WaitForChild`. Every name used by server and client exists in EVENT_NAMES / FUNCTION_NAMES.
- **RemoteGuard coverage**: every OnServerEvent / OnServerInvoke in the server goes through `RemoteGuard.On` / `OnInvoke` (grep: the only direct uses are inside RemoteGuard). These check for a real Player whose Parent is Players, apply a per-remote token bucket (Config.RateLimits has an entry for every remote), and run the handler inside pcall. Extra arguments are ignored, because handlers declare fixed parameters.
- **GetShopData (the only RemoteFunction)**: it can't error (pcall, then nil), can't hang (WaitForProfile is capped at 10 s), is rate-limited, and returns only the caller's own profile plus public shop/event info.
- **Profile-loaded checks**: ClaimDaily, EquipCosmetic, SaveSettings, TutorialDone, ClaimQuest, BuyEventItem and Rebirth all return when `DataManager:Get` is nil. Tycoon remotes need the player's own state, and plot ownership is checked by `S.PlotManager:GetPlot(player)` and `plot.Owner` on the pads. The ProximityPrompt handler only opens the panel for prompts inside the player's own plot.
- **Candy Cash can never go negative or NaN**:
  - The only writers are TycoonManager AddCash, SpendCash, StartRoundFor and the Rebirth reset (grep `.Cash =`).
  - AddCash rejects non-numbers, NaN, ±inf and values <= 0, and floors.
  - SpendCash calls `GameMath.Spend`, which rejects bad or negative costs and bad or negative cash and needs cash >= cost, so the result is >= 0.
  - StartRoundFor sets StartingCash + TakeStocking (finite, >= 0) + bank (finite, > 0) + DebugCash (finite, > 0).
  - Stocking changes only through AddStocking (positive and finite, clamped to >= 0), TakeStocking (resets to 0), and the level-up bonus (a positive constant).
  - GiftBank: +pack.Amount; the drip is `min(bank, cap)` floored, so it stays >= 0; the rollback is clamped to >= 0.
- **No double purchase from firing twice in one frame**: every purchase does check-then-mutate with no yield in between (Notify/Effect/Sync don't yield; saves are `task.spawn`ed afterwards):
  - machines: `Owned` is set before RefreshButtons;
  - upgrades: the level is read and +1 is written in the same synchronous block;
  - rebirth: the state is replaced, so a 2nd call sees no Vault, and there is also a 1 per 3 s limit;
  - event items: `Owned` is set immediately;
  - daily: LastDaily is set before rewards;
  - quests: Claimed is set before rewards;
  - receipts: the `processing` set plus the Receipts list.
- **Rate limiting**: RateLimiter buckets and RemoteGuard strikes are cleared on PlayerRemoving. UnitManager (another agent) also caps units inside SpawnUnit.

## Cross-file issues
- **SocialManager.JoinFriend** only checks friendship, not that the friend is really in `jobId`, so a client can teleport itself to any public instance of this place while it has at least one friend. The impact is low (reserved servers need an access code), and fixing it needs a server-side presence lookup. Left as is.
