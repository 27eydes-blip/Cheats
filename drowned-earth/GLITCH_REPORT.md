# Glitch pass and shooting people

Tag before this work: `shoot-start`. Pictures are in `shots/glitch/` (local only; shots/ is git-ignored).

## 1. Shot NPCs die

**Why shooting barely hurt people.** The hit test checked one point at chest height inside a narrow cone (about 2° for most guns). That caused three problems:
- **Head and leg shots missed.** From 4 m, a head shot is about 6° off that point, so it missed the person entirely. Leg shots missed the same way.
- **Bystanders got hit.** A missed shot could hit whoever stood behind on the same line, which made zones look random.
- **Kills took far too many shots.** With most shots missing, one person took 9 torso shots from the Salt King.

**Fixes:**
- **Hit test:** people are now a standing body, a capsule from the feet to the top of the head (`Arms.targets`). The exact hit height and side offset decide the zone (`Interaction.hitPerson`):
  - head: ×2.2 damage
  - torso: ×1
  - arm: ×0.6
  - leg: ×0.7, plus a stagger
- **Bodies and the flare gun:** shots pass over bodies to whoever is behind, and the flare gun now burns people too. Before, it only lit them up and did no damage.
- **Death:** a short ragdoll fall, about 0.55 s tipping over from the feet the way the shot pushed them, one small bounce, then lying still (`NPC.update`). It used to snap flat instantly.
- **Loot:** the first thing in their pockets, or a few coins if they're empty, drops beside the body. The rest stays on the body, which stays where it fell and can be searched.
- **Consequences** use the existing systems: Living-NPC death (grief and funeral), witnesses' memories and reactions, Heat, bounty if seen, shop closing.
- **No children:** they are never targets. Creatures, killers and Hollows keep their own health.

**Test:** `scripts/shoot-test.mjs` passed on repeated runs.
- **Every weapon:** all 20 ranged weapons, including the Salt King, damage the person they hit.
- **Zones** (Salt King, one shot each):

  | Zone | Damage |
  |---|---|
  | head | 102 |
  | torso | 46 |
  | leg | 33, plus stagger |

- **Kill:** dead after 3 torso shots. The ragdoll ends lying flat, an item drops, and the body is kept and searchable. The Living NPC dies, Heat goes 0 → 100, the bounty rises, and 2 witnesses remember it.

## 2. Glitches

| # | Glitch | Cause | Fix |
|---|---|---|---|
| 1 | First-person Salt King looked like a floating blocky chunk | It was one merged slab (barrel, slide and frame boxes) in a rusty steel colour. The generic grip was stuck on at an angle, and it was held where a long gun sits. | Rebuilt as a ≈28 cm pistol: chrome slide with rear serrations and sights, heavy chrome barrel with brass tide rings and a ported muzzle, dark frame, trigger guard, trigger, hammer, and a raked wooden grip with a brass medallion. Added a low-rust `chrome` material. Each weapon can now set its own hold (`vm` in weapons.json); the Salt King sits closer and higher, with its sights on the eye line when aiming. |
| 2 | Hands-up pose: stiff, wide legs and no real raised hands | Surrender reused the "hands over ears" layer on top of whatever the person was doing. At low Standing (Deep-Born) people keep 2.4 m away, so someone aimed at from closer kept stepping back, and a moving person drops the pose. | A real `handsUp` layer (arms up and out, palms forward, chest and head drawn in, a slight tremble) blending in and out over ~0.35 s. The surrendering person switches to the plain standing idle, so the legs stay relaxed, and stands still. Their routine comes back when it ends or they're robbed (`endSurrender`). |
| 3 | Plain white box on a raft near a blue tarp | The raft `tank` structure was a bare 2 m off-white cube, next to the blue rain-catcher tarp on Portage's water raft and three others. | It's now a rainwater tote: pallet, milky tank with algae lines, galvanised cage, cap, valve and a hose to the catcher. Same footprint and collider. |
| 4 | Frame drop when Heat stacks to 4 stars | Every member of a Hollow squad was built as a full person in the same frame: a 44 ms HollowForce spike. | Squad members arrive one per frame, sharing the one-person-a-frame budget with townsfolk. `scripts/firefight-perf.mjs` (Laptop, 4★, Salt King fire and punches for 40 s): worst logic frame 53.7 → 29.7 ms, none over 50 ms. |
| 5 | Shots hitting bystanders and missing heads | See section 1. | Capsule hit test. |
| 6 | NaN / errors / stuck people | None found. Across the shooting and firefight tests there were no page errors and no NaN positions; the longest anyone was stuck was 8 s, a seated resident whose seat was blocked, and the stuck handler moved them on. | Nothing to fix. |

## Not judged (no GPU here)
- **Ragdoll and hands-up in motion.** I only have stills of the fall and the raised hands; neither has been seen moving.
- **Salt King look.** How it reads with real lighting, bloom and the muzzle flash.
- **Real frame rate.** Logic time is measured; GPU time in a firefight is not.
