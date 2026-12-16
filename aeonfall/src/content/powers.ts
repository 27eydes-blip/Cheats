import type { BrushPower } from "../sim/protocol";

export type TabId = "terrain" | "peoples" | "creatures" | "nature" | "destruction" | "misc";

export const TABS: { id: TabId; name: string; icon: string }[] = [
  { id: "terrain", name: "Terrain", icon: "raise" },
  { id: "peoples", name: "Peoples", icon: "folk_tidewrights" },
  { id: "creatures", name: "Creatures", icon: "bleatling" },
  { id: "nature", name: "Nature", icon: "rain" },
  { id: "destruction", name: "Ruin", icon: "bomb" },
  { id: "misc", name: "Misc", icon: "bless" },
];

export type PowerKind =
  | { kind: "brush"; brush: BrushPower; color: string }
  | { kind: "spawn"; species: number }
  /** Place a settler band of a people (one band per tap). */
  | { kind: "settlers"; people: number }
  | { kind: "tool"; tool: "inspect" }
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
  // Creatures
  { id: "sp_bleatling", name: "Bleatling", tab: "creatures", icon: "bleatling", desc: "Cloud-wooled grazers.", milestone: 1, kind: "spawn", species: 0 },
  { id: "sp_tuskhog", name: "Tuskhog", tab: "creatures", icon: "tuskhog", desc: "Bristled rooters.", milestone: 1, kind: "spawn", species: 1 },
  { id: "sp_emberfox", name: "Emberfox", tab: "creatures", icon: "emberfox", desc: "Dusk-glowing hunters.", milestone: 1, kind: "spawn", species: 2, discoverable: true },
  { id: "sp_glimfin", name: "Glimfin", tab: "creatures", icon: "glimfin", desc: "Silver shoaling fish.", milestone: 1, kind: "spawn", species: 3 },
  { id: "sp_wyrm", name: "Cinder Wyrm", tab: "creatures", icon: "wyrm", desc: "Born where magma meets old bones.", milestone: 3, kind: "soon", discoverable: true },
  { id: "sp_mystery", name: "???", tab: "creatures", icon: "mystery", desc: "Something stirs at the ley lines.", milestone: 3, kind: "soon", discoverable: true },
  // Nature
  { id: "rain", name: "Rainfall", tab: "nature", icon: "rain", desc: "Clouds that quench fires and feed rivers.", milestone: 3, kind: "soon" },
  { id: "seeds", name: "Fruit of Plenty", tab: "nature", icon: "seeds", desc: "Drop fruit and seeds.", milestone: 3, kind: "soon" },
  { id: "lightning", name: "Skyspear", tab: "nature", icon: "lightning", desc: "Call down lightning.", milestone: 3, kind: "soon" },
  { id: "tornado", name: "Whirlwind", tab: "nature", icon: "tornado", desc: "A wandering twister.", milestone: 3, kind: "soon" },
  { id: "quake", name: "Groundshudder", tab: "nature", icon: "quake", desc: "Split the earth.", milestone: 3, kind: "soon" },
  // Destruction
  { id: "fire", name: "Kindle", tab: "destruction", icon: "fire", desc: "Set the world alight.", milestone: 3, kind: "soon" },
  { id: "bomb", name: "Thunderpot", tab: "destruction", icon: "bomb", desc: "A crude, satisfying explosive.", milestone: 3, kind: "soon" },
  { id: "meteor", name: "Starfall", tab: "destruction", icon: "meteor", desc: "A rock from beyond. Myths will be written.", milestone: 3, kind: "soon" },
  { id: "acid", name: "Sourmist", tab: "destruction", icon: "acid", desc: "Corrosive rain.", milestone: 3, kind: "soon" },
  { id: "ufo", name: "Stranger Craft", tab: "destruction", icon: "ufo", desc: "Visitors with questionable manners.", milestone: 3, kind: "soon" },
  // Misc
  { id: "inspect", name: "Divine Eye", tab: "misc", icon: "inspect", desc: "Inspect a tile or creature.", milestone: 1, kind: "tool", tool: "inspect" },
  { id: "bless", name: "Boon", tab: "misc", icon: "bless", desc: "Bless a mortal.", milestone: 6, kind: "soon" },
  { id: "curse", name: "Hex", tab: "misc", icon: "curse", desc: "Curse a mortal.", milestone: 6, kind: "soon" },
  { id: "magnet", name: "Lodestone Hand", tab: "misc", icon: "magnet", desc: "Pick up and move creatures.", milestone: 3, kind: "soon" },
  { id: "wizard", name: "Summon Seer", tab: "misc", icon: "wizard", desc: "A wandering wizard.", milestone: 6, kind: "soon" },
];

export const POWER_BY_ID = new Map(POWERS.map((p) => [p.id, p]));
