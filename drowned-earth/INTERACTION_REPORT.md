# Interaction layer — report

**Live:** https://drowned-earth.27eydes.workers.dev

## What works (all tested in `scripts/interaction-test.mjs`, 14/14)

**Pick up:**
- Look at an item and press E (Square on the controller); the prompt names it.
- Hold E to take everything in reach.
- Items in reach glint faintly, and a small list shows what's there, marking things that aren't yours.

**The pack (Tab / I):**
- Categories, weight against capacity, and 24 slots.
- Stolen and contraband tags.
- Use, Drop, Throw, Inspect (with a value-for-weight comparison), and Hotbar.
- The hotbar is keys 5–9. The controller's D-pad quick items and G list hotbar items first.
- Overloaded, you slow down; badly overloaded, you can't run.
- Next to the boat, the pack moves goods in and out of the cargo hold.

**Containers:**
- Crates, lockers and cupboards on every raft, each with an owner.
- Take one item, or Take all.
- Lockers need a lockpick. Some crates need the raft key.
- Bodies and tills are containers too.

**New items:** lockpick (contraband), raft key, silver ring, pocket watch, coin purse, fuel can, book, rum, fish
cake, oilskin coat, wool cap, repair kit.

**Stealing:**
- Everything has an owner. Taking someone else's is theft.
- **Who sees you:** distance (half at night without a light, less crouched), line of sight, and which way they
  face.
- **Seen:** the owner confronts you; the brave attack; the timid run; the warm shout for the Hollows; your friends
  look away. Heat and Standing drop, a "thief" mark builds, they remember, and rumours spread.
- **Unseen:** the owner notices later; a shop rings its bell.
- **Pickpocketing:** crouch behind someone, or beside someone busy. A timing bar decides it. Failing alerts them.
- **Lockpicking:** a timing bar too. Picks snap.
- **Sal on the dock fences stolen goods,** at a discount that improves with trust, with a small risk he's
  watched.
- **Caught by the Hollows:** pay the fine, do the time, or fight.

**Fighting people:**
- Any NPC can be hit with what you carry.
- **Hit zones** from where you aim (head ×2.2, limbs less), plus bleeding, knockdown, a knock-out from behind,
  and death.
- **Witnesses** scream, run, hide, call the Hollows, fight back, or protect their friend.
- **A seen killing:** big Heat, a bounty, rumours and news.
- **Their side:** friends grieve, there's a funeral, and a brave friend may come for you later.
- **Shops:** a shopkeeper's death closes the shop for 5 days and leaves the till.
- **Bodies:** search, drag, hide, or tip into the water. A body someone finds starts a Hollows investigation, and
  the serial killers notice that talk too.

**Weapon-point and robbery:**
- Hold a weapon on someone for about a second and they put their hands up (unless they're very brave).
- Then take their valuables, or for a shopkeeper, empty the till. They might comply, ring an alarm, or pull a
  flare pistol from under the counter.

**Shops:**
- Haggle once a day: it may work, or prices go up.
- Thieves pay more.
- A closed shop stays closed.

**Bars:** the existing no-weapons rule (warn, refuse service, throw you out) still applies. The Gentleman's
Club still takes weapons at the door.

**Safehouse:** a bunk and a chest on the Portage sleeping pontoon. Rest to heal, pass time and save.

**Crafting:** new recipes for hand-loaded rounds, repair kits and lockpicks.

**Gore:** stains only with 18+ Mature Content on. With it off, there are no wounds and a short cut-away on a
death.

**HUD:** scrap and any bounty top right, the hotbar under it, and an eye icon when someone saw you.

## Tests and performance

- **All pass:** build, validate, boat 7, weapons 8, controller 7, portage 5, raft-collision 7, npc-traits 9,
  npc-life 9, killers 13, freeze 9, interaction 14, people, life-smoke, smoke.
- **Fixed before shipping:** my first version broke the bar rule test and the killers test. Both were fixed and
  rerun (see Reverted).
- **Still failing:** the creature test's `raid` scenario, the same as before.
- **Light route:** 574 draw calls / 329k triangles, against 572 / 330k before this layer.
- **Laptop route:** 270–367 draw calls / 139–208k triangles, about the same as before.
- **Items cost:** 300 loose items around you add about 2 draw calls and 0.09 ms a frame. At most 40 are ever
  awake.

## Reverted

- My duplicate bar rule. It pre-empted the existing one and broke weapons-test.
- Nothing else.

## Not judged by eye (no GPU here)

- How pickups, glints and the popups look in play, and whether items sit nicely on decks.
- How hits feel, and how the knocked-down and dead poses look. A body is the NPC laid flat, not a ragdoll.
- Hands-up and robbery staging with real human models in motion.

## Not built (honest)

- No real physics or ragdolls.
- No bounty-hunter NPCs: the bounty works through Hollows Heat.
- Revenge is simple: a brave friend near you, once a day.
- No new touch buttons. Hold-E and crouch-pickpocket use the existing touch buttons.
- NPC limbs don't react to hits. Zones change damage only.

## Try first

1. On the market raft, look at things on the deck: press E, then hold E. Then open the pack (Tab).
2. Take something marked "not yours" in front of the stallholder. Then try again at night, crouched, from behind.
3. Crouch behind someone working and press E to pickpocket. Pick a locker with a lockpick (one is in the start
   tower).
4. Draw a weapon, hold it on a shopkeeper for a second, and empty the till. Watch the Heat stars.
5. Sell the stolen goods to Sal on the dock. Rest at the bunk on the sleeping pontoon.
