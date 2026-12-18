import { ANIMAL_LIST, IS_PREDATOR } from "./animals";
import type { BrushPower } from "../sim/protocol";
import type { DivineAct } from "../sim/civ/types";
import type { ForceId } from "../sim/forces";

export type TabId = "terrain" | "peoples" | "creatures" | "nature" | "destruction" | "divine" | "misc";

/** Tabs of the power board, each with an accent colour for its slots. */
export const TABS: { id: TabId; name: string; icon: string; color: string }[] = [
  { id: "terrain", name: "Terrain", icon: "raise", color: "#7ccf4a" },
  { id: "peoples", name: "Peoples", icon: "folk_tidewrights", color: "#f2c94c" },
  { id: "creatures", name: "Creatures", icon: "bleatling", color: "#e8792e" },
  { id: "nature", name: "Nature", icon: "rain", color: "#5fd3e8" },
  { id: "destruction", name: "Ruin", icon: "bomb", color: "#ff5a1f" },
  { id: "divine", name: "Divine", icon: "bless", color: "#e07ad0" },
  { id: "misc", name: "Tools", icon: "inspect", color: "#9a94a8" },
];

export type PowerKind =
  | { kind: "brush"; brush: BrushPower; color: string }
  | { kind: "spawn"; species: number }
  /** Place a settler band of a people (one band per tap). */
  | { kind: "settlers"; people: number }
  | { kind: "tool"; tool: "inspect" }
  /**
   * A force of nature or ruin, cast at the tap. `every` = ms between casts while held;
   * `paint` = keeps casting along a drag; `sized` = uses the brush size.
   */
  | { kind: "force"; force: ForceId; every: number; paint?: boolean; sized?: boolean }
  /** An act of a god on a city (tap it); `pair` acts need a second city. */
  | { kind: "divine"; act: DivineAct; pair?: boolean }
  | { kind: "soon" };

export type PowerDef = {
  id: string;
  name: string;
  tab: TabId;
  icon: string;
  desc: string;
  /** Milestone that brings this power to life (for "coming soon" badges). */
  milestone: number;
  /** Creatures must be witnessed before their spawn power unlocks. */
  discoverable?: boolean;
} & PowerKind;

export const POWERS: PowerDef[] = [
  // Terrain
  { id: "raise", name: "Uplift", tab: "terrain", icon: "raise", desc: "Push the land toward the sky.", milestone: 1, kind: "brush", brush: "raise", color: "#c8f0a0" },
  { id: "lower", name: "Subside", tab: "terrain", icon: "lower", desc: "Let the ground sink. Deep enough and the sea comes in.", milestone: 1, kind: "brush", brush: "lower", color: "#f0c8a0" },
  { id: "water", name: "Deluge", tab: "terrain", icon: "water", desc: "Carve lakes and channels.", milestone: 1, kind: "brush", brush: "water", color: "#8ad0ff" },
  { id: "sand", name: "Dune Dust", tab: "terrain", icon: "sand", desc: "Lay down sand and beaches.", milestone: 1, kind: "brush", brush: "sand", color: "#ffe6a8" },
  { id: "grass", name: "Green Breath", tab: "terrain", icon: "grass", desc: "Fertile meadow springs up.", milestone: 1, kind: "brush", brush: "grass", color: "#a8ff8a" },
  { id: "snow", name: "Hoarfrost", tab: "terrain", icon: "snow", desc: "Blanket the land in snow.", milestone: 1, kind: "brush", brush: "snow", color: "#ffffff" },
  { id: "lava", name: "Magma Vein", tab: "terrain", icon: "lava", desc: "Open the world's molten heart. Creatures beware.", milestone: 1, kind: "brush", brush: "lava", color: "#ff8a3a" },
  { id: "forest", name: "Grove Seed", tab: "terrain", icon: "forest", desc: "Scatter trees fitting the land's climate.", milestone: 1, kind: "brush", brush: "forest", color: "#6ad06a" },
  { id: "clear", name: "Unmake", tab: "terrain", icon: "clear", desc: "Strip trees, rocks and growth from the land.", milestone: 1, kind: "brush", brush: "clear", color: "#ff7a7a" },
  // Peoples
  { id: "folk_stonekin", name: "Stonekin", tab: "peoples", icon: "folk_stonekin", desc: "Settle a band of mountain smiths. They seek hills, ore and a river.", milestone: 4, kind: "settlers", people: 0 },
  { id: "folk_tidewrights", name: "Tidewrights", tab: "peoples", icon: "folk_tidewrights", desc: "Settle a band of sailors and traders. They need the sea.", milestone: 4, kind: "settlers", people: 1 },
  { id: "folk_greenfolk", name: "Greenfolk", tab: "peoples", icon: "folk_greenfolk", desc: "Settle a band of forest healers. They guard the woods jealously.", milestone: 4, kind: "settlers", people: 2 },
  { id: "folk_dunewalkers", name: "Dunewalkers", tab: "peoples", icon: "folk_dunewalkers", desc: "Settle a band of desert riders. Their camps follow the water.", milestone: 4, kind: "settlers", people: 3 },
  { id: "folk_ashborn", name: "Ashborn", tab: "peoples", icon: "folk_ashborn", desc: "Settle a band of fire-mages. They thrive by the vents and hate the cold.", milestone: 4, kind: "settlers", people: 4 },
  { id: "folk_gloamkin", name: "Outer Rim", tab: "peoples", icon: "folk_gloamkin", desc: "Settle a band of hooded watchers. They keep to the rim, never strike first, and destroy whoever does.", milestone: 4, kind: "settlers", people: 5 },
  { id: "folk_mirefolk", name: "Mirefolk", tab: "peoples", icon: "folk_mirefolk", desc: "Settle a band of marsh folk. Dirt poor, endlessly cheerful, and their families are enormous.", milestone: 4, kind: "settlers", people: 6 },
  { id: "folk_gildborn", name: "Gildborn", tab: "peoples", icon: "folk_gildborn", desc: "Settle a band of merchant princes. Few children, gilded domes and more gold than anyone.", milestone: 4, kind: "settlers", people: 7 },
  { id: "folk_lumenari", name: "Lumenari", tab: "peoples", icon: "folk_lumenari", desc: "Settle a band of scholars and inventors. Fastest research: first to steam, engines and jets.", milestone: 4, kind: "settlers", people: 8 },
  { id: "folk_saltreavers", name: "Saltreavers", tab: "peoples", icon: "folk_saltreavers", desc: "Settle a band of sea raiders. The fastest navy afloat; they raid every coast in reach.", milestone: 4, kind: "settlers", people: 9 },
  { id: "folk_cloudsworn", name: "Cloudsworn", tab: "peoples", icon: "folk_cloudsworn", desc: "Settle a band of sky-temple monks. They never start a war, and their wards make them almost unbeatable.", milestone: 4, kind: "settlers", people: 10 },
  { id: "folk_vorsk", name: "Vorsk", tab: "peoples", icon: "folk_vorsk", desc: "Settle a band of fur-clad northerners. They love the cold, build fortress towns and fly the strongest air force in the world. Quiet until they want land or feel threatened.", milestone: 4, kind: "settlers", people: 11 },
  { id: "folk_xyl", name: "Xyl", tab: "peoples", icon: "folk_xyl", desc: "Settle a band of green star visitors. They live only on the lonely islands at the corners of the world, never trade or visit, and never strike first. Strike them and their silver discs fill the sky.", milestone: 4, kind: "settlers", people: 12 },
  { id: "folk_coreborn", name: "Coreborn", tab: "peoples", icon: "folk_coreborn", desc: "Settle a band of humans whose robots do all the work. Their glass cities grow faster and taller than anyone's, run by a thinking Core.", milestone: 4, kind: "settlers", people: 13 },
  // Creatures
  { id: "sp_mystery", name: "???", tab: "creatures", icon: "mystery", desc: "Something stirs at the ley lines.", milestone: 3, kind: "soon", discoverable: true },
  ...ANIMAL_LIST.map((a): PowerDef => ({
    id: `sp_${a.key}`, name: a.name, tab: "creatures", icon: a.key, desc: a.lore.split(/(?<=[.!?]) /)[0], milestone: 1, kind: "spawn", species: a.id,
    // Hunters, livestock and fantastic beasts must be witnessed first.
    discoverable: a.cls === "predator" || a.cls === "fantasy" || a.cls === "livestock" || IS_PREDATOR[a.id] === 1,
  })),
  // Nature
  { id: "rain", name: "Rainfall", tab: "nature", icon: "rain", desc: "A rain cloud drifts over the land: puts out fires, greens parched fields, fills granaries.", milestone: 3, kind: "force", force: "rain", every: 600 },
  { id: "seeds", name: "Fruit of Plenty", tab: "nature", icon: "seeds", desc: "Trees and fruit spring up; nearby towns eat well.", milestone: 3, kind: "force", force: "seeds", every: 250, paint: true, sized: true },
  { id: "bloom", name: "Wildbloom", tab: "nature", icon: "bloom", desc: "Flowers and healing herbs carpet the ground; ash turns green again.", milestone: 3, kind: "force", force: "bloom", every: 250, paint: true, sized: true },
  { id: "lightning", name: "Skyspear", tab: "nature", icon: "lightning", desc: "Call down lightning. Whatever it touches burns.", milestone: 3, kind: "force", force: "lightning", every: 220, paint: true },
  { id: "tornado", name: "Whirlwind", tab: "nature", icon: "tornado", desc: "A wandering twister that uproots trees and flings creatures.", milestone: 3, kind: "force", force: "tornado", every: 800 },
  { id: "blizzard", name: "Hoarfrost Gale", tab: "nature", icon: "blizzard", desc: "A snowstorm that buries the land and smothers fires.", milestone: 3, kind: "force", force: "blizzard", every: 800 },
  { id: "quake", name: "Groundshudder", tab: "nature", icon: "quake", desc: "Split the earth. Towns nearby crumble.", milestone: 3, kind: "force", force: "quake", every: 1200 },
  { id: "volcano", name: "Firemount", tab: "nature", icon: "volcano", desc: "Raise a volcano that spits fire for a while.", milestone: 3, kind: "force", force: "volcano", every: 1500 },
  { id: "drought", name: "Sunscorch", tab: "nature", icon: "drought", desc: "Parch the land; granaries nearby wither.", milestone: 3, kind: "force", force: "drought", every: 500, sized: true },
  // Destruction
  { id: "fire", name: "Kindle", tab: "destruction", icon: "fire", desc: "Set the world alight. Fire spreads through woods and towns.", milestone: 3, kind: "force", force: "fire", every: 90, paint: true, sized: true },
  { id: "bomb", name: "Thunderpot", tab: "destruction", icon: "bomb", desc: "A crude, satisfying explosive.", milestone: 3, kind: "force", force: "bomb", every: 280, paint: true },
  { id: "meteor", name: "Starfall", tab: "destruction", icon: "meteor", desc: "A rock from beyond. Myths will be written.", milestone: 3, kind: "force", force: "meteor", every: 900 },
  { id: "acid", name: "Sourmist", tab: "destruction", icon: "acid", desc: "A corrosive cloud that withers life beneath it.", milestone: 3, kind: "force", force: "acid", every: 800 },
  { id: "sinkhole", name: "Maw", tab: "destruction", icon: "sinkhole", desc: "The ground opens and the sea pours in.", milestone: 3, kind: "force", force: "sinkhole", every: 500, sized: true },
  { id: "plague", name: "Grey Cough", tab: "destruction", icon: "plague", desc: "A sickness sweeps through a town (tap a town).", milestone: 3, kind: "force", force: "plague", every: 800 },
  { id: "ufo", name: "Stranger Craft", tab: "destruction", icon: "ufo", desc: "Visitors with questionable manners. They take what they like.", milestone: 3, kind: "force", force: "ufo", every: 1500 },
  // Divine (tap a city; some need a second city)
  { id: "bless", name: "Boon", tab: "divine", icon: "bless", desc: "Bless a town for a year: fields swell, hearts lift.", milestone: 6, kind: "divine", act: "bless" },
  { id: "gift", name: "Manna", tab: "divine", icon: "gift", desc: "Food and riches rain on a town.", milestone: 6, kind: "divine", act: "gift" },
  { id: "inspire", name: "Kindle Hearts", tab: "divine", icon: "star", desc: "Inspire a town's people and their leader.", milestone: 6, kind: "divine", act: "inspire" },
  { id: "curse", name: "Hex", tab: "divine", icon: "curse", desc: "Curse a town for a year: crops fail, tempers fray.", milestone: 6, kind: "divine", act: "curse" },
  { id: "marriage", name: "Royal Wedding", tab: "divine", icon: "love", desc: "Bind two towns by marriage (tap one, then the other).", milestone: 6, kind: "divine", act: "marriage", pair: true },
  { id: "peace", name: "Dove Sign", tab: "divine", icon: "dove", desc: "Urge two towns toward peace; ends their war.", milestone: 6, kind: "divine", act: "peace", pair: true },
  { id: "rumor", name: "Whisper", tab: "divine", icon: "rumor", desc: "Spread a rumour that sours two towns on each other.", milestone: 6, kind: "divine", act: "rumor", pair: true },
  { id: "incite", name: "Dark Omen", tab: "divine", icon: "war", desc: "Drive one town to war with another.", milestone: 6, kind: "divine", act: "incite", pair: true },
  { id: "revolution", name: "Uprising", tab: "divine", icon: "crown", desc: "Stir the people of a town against their rulers.", milestone: 6, kind: "divine", act: "revolution" },
  // Tools
  { id: "inspect", name: "Divine Eye", tab: "misc", icon: "inspect", desc: "Inspect a tile, a creature or a person.", milestone: 1, kind: "tool", tool: "inspect" },
  { id: "magnet", name: "Lodestone Hand", tab: "misc", icon: "magnet", desc: "Drag to herd creatures and people toward your hand.", milestone: 3, kind: "force", force: "magnet", every: 60, paint: true, sized: true },
];

export const POWER_BY_ID = new Map(POWERS.map((p) => [p.id, p]));
