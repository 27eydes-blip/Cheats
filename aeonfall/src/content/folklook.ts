/**
 * What a person looks like and holds, packed into the render flags of a folk entity.
 * Shared by the sim (which packs it) and the renderer (which draws it).
 *
 * Folk flag bits (role > 0): 0 facing left, 1 still, 2–4 role, 5–10 look, 11–13 tool,
 * 14 swing frame (the tool is mid-stroke), 15–17 the load carried home.
 */

/** What a worker carries home in their arms: shows their job at a glance. */
export const enum Load {
  None = 0,
  Log = 1,
  Fish = 2,
  Stone = 3,
  Ore = 4,
  Sheaf = 5,
}
export const LOAD_NAMES = ["", "a log", "a fish", "a block of stone", "a lump of ore", "a sheaf of grain"] as const;
export const enum Tool {
  None = 0,
  Axe = 1,
  Pick = 2,
  Hoe = 3,
  Rod = 4,
  Spear = 5,
  Sword = 6,
  Sack = 7,
}
export const TOOL_COUNT = 8;
export const TOOL_NAMES = ["empty hands", "axe", "pickaxe", "hoe", "fishing rod", "spear", "sword", "sack"] as const;

/** 64 looks: skin tone (bits 0–1), hair colour (2–3), hair style or headwear (4–5). */
export const LOOK_COUNT = 64;

/** A stable look for a person from their id (a well-mixed hash, so neighbours differ). */
export function lookOf(id: number): number {
  let h = Math.imul(id + 0x9e37, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) % LOOK_COUNT;
}

/** Role ids, as in the sim's Role enum (kept here so content does not import the sim). */
const CITIZEN = 1, SETTLER = 2, SOLDIER = 3, RAIDER = 4;
const CIVIL_TOOLS = [Tool.None, Tool.Axe, Tool.Pick, Tool.Hoe, Tool.Rod, Tool.None, Tool.Axe, Tool.Hoe];

/** The tool a person carries by default for their role (jobs may override it). */
export function toolFor(role: number, look: number): Tool {
  if (role === SOLDIER) return Tool.Spear;
  if (role === RAIDER) return look & 1 ? Tool.Sword : Tool.Axe;
  if (role === SETTLER) return Tool.Sack;
  if (role === CITIZEN) return CIVIL_TOOLS[(look >> 2) & 7];
  return Tool.None;
}

/** Folk flag bits 5–14 for a person. */
export function folkBits(look: number, tool: Tool, swing: boolean, load: Load = Load.None): number {
  return ((look & 63) << 5) | ((tool & 7) << 11) | (swing ? 1 << 14 : 0) | ((load & 7) << 15);
}

export const flagLook = (flags: number) => (flags >> 5) & 63;
export const flagTool = (flags: number) => ((flags >> 11) & 7) as Tool;
export const flagSwing = (flags: number) => (flags & (1 << 14)) !== 0;
export const flagLoad = (flags: number) => ((flags >> 15) & 7) as Load;
