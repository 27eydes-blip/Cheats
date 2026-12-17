/**
 * World-scale people: an 8 × 10 figure (2 tiles wide, 2½ tall) on the same logical pixel grid as
 * the terrain and the cities, with a 1-px dark outline, a soft shadow and a tool in the hand.
 * Original art: a round head with its own skin and hair, a shirt in the people's colour, a belt
 * in their accent, dark trousers and boots. Rows of the figure, top to bottom:
 *   0–1  hair, or the people's headwear (cap, turban, hood, straw hat, helmet for the armed)
 *   2–4  the face: skin, an eye on the front side, a chin (Stonekin may wear a beard)
 *   5–7  shirt with a lit top row, a shaded back arm, the front hand, then the belt
 *   8–9  trousers and boots; walk frames swing the legs
 * The canvas is wider and taller than the figure so a raised spear or a swung axe still fits.
 * Pure: returns RGBA pixels.
 */
import { PEOPLES } from "../content/peoples";
import { Tool } from "../content/folklook";
import { hex, u32 } from "./palette";

/** Figure size. */
export const FIG_W = 8;
export const FIG_H = 10;
/** Where the figure's top-left cell sits on the canvas. */
export const FIG_X = 2;
export const FIG_Y = 2;
/** Canvas size: room for the tool in front and above, the outline and a shadow row. */
export const FOLK_W = 14;
export const FOLK_H = 13;
/** Canvas row of the feet (draw with this row on the ground pixel). */
export const FOLK_FEET = FIG_Y + FIG_H - 1;
/** Canvas column over the ground point (the figure's centre, rounded left). */
export const FOLK_CX = FIG_X + 3;
/** Frames: standing, two walk steps, a tool stroke. */
export const FOLK_FRAMES = 4;
export const F_STAND = 0;
export const F_SWING = 3;

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;

const INK: RGB = [24, 18, 32];
const WHITE: RGB = [255, 248, 236];
const WOOD: RGB = [128, 86, 50];
const IRON: RGB = [214, 218, 228];
const GOLD: RGB = [232, 184, 64];
const BURLAP: RGB = [196, 160, 104];
const HELM: RGB = [150, 156, 172];

/** Hair colours: four natural shades; the Ashborn run to soot, ash-white and ember red. */
const HAIR: RGB[] = [hex("#2a1c16"), hex("#5c3a22"), hex("#a8602c"), hex("#dcb466")];
const ASH_HAIR: RGB[] = [hex("#1a1420"), hex("#3c3246"), hex("#d8d2e2"), hex("#8a2a2a")];
/** Skin: the people's tone, lighter or darker per person. */
const SKIN_T = [0.16, 0, -0.14, -0.28];

// Cell codes.
const H = 1, HL = 2, S = 3, SD = 4, E = 5, B = 6, BL = 7, BD = 8, T = 9, P = 10, K = 11, W = 12, I = 13, G = 14, SK = 15, HT = 16, HTD = 17;

/** Headwear shapes (rows 0–3 of the figure, facing right): 'X' hat, 'x' hat shade, 'h' hair. */
const HEAD: Record<string, string[]> = {
  hair: ["..hhhh..", ".hhhhhh.", ".h......", ".h......"],
  long: ["..hhhh..", ".hhhhhh.", "hh......", "hh......"],
  cap: ["..XXXX..", ".xXXXXXX", ".h......", "........"],
  turban: [".XXXXX..", "XxXXXXX.", ".h......", "........"],
  hood: ["..XXXX..", ".XXXXXX.", "xX......", "xX......"],
  straw: ["...XX...", "xXXXXXXX", ".h......", "........"],
  helm: ["..XXXX..", ".XXXXXX.", ".X......", ".X......"],
};
/** Each people's headwear when worn (looks with style 0–1 wear it; 2 short hair, 3 long hair). */
const HAT_OF: Record<string, string> = {
  stonekin: "cap", tidewrights: "cap", greenfolk: "straw", dunewalkers: "turban", ashborn: "hood", gloamkin: "hood",
};

/** Tool pixels relative to the figure (facing right; the front hand is at (7, 6)). */
const TOOLS: Record<number, [number, number, number][]> = {
  [Tool.None]: [],
  [Tool.Axe]: [[8, 3, W], [8, 4, W], [8, 5, W], [8, 6, W], [8, 7, W], [9, 3, I], [9, 4, I]],
  [Tool.Pick]: [[8, 4, W], [8, 5, W], [8, 6, W], [8, 7, W], [7, 3, I], [8, 3, I], [9, 3, I], [9, 4, I]],
  [Tool.Hoe]: [[8, 2, W], [8, 3, W], [8, 4, W], [8, 5, W], [8, 6, W], [8, 7, W], [9, 2, I], [9, 3, I]],
  [Tool.Rod]: [[8, 7, W], [8, 6, W], [8, 5, W], [9, 4, W], [9, 3, W], [10, 2, W], [10, 1, W], [11, 2, I], [11, 3, I]],
  [Tool.Spear]: [[8, 8, W], [8, 7, W], [8, 6, W], [8, 5, W], [8, 4, W], [8, 3, W], [8, 2, W], [8, 1, W], [8, 0, W], [8, -1, I], [8, -2, I]],
  [Tool.Sword]: [[8, 6, W], [8, 5, G], [9, 5, G], [8, 4, I], [8, 3, I], [8, 2, I], [8, 1, I]],
  [Tool.Sack]: [[0, 4, SK], [-1, 5, SK], [0, 5, SK], [-1, 6, SK], [0, 6, SK], [-1, 7, SK], [0, 7, SK], [1, 4, W]],
};

/** The stroke: the tool brought down in front (a quarter turn about the hand); spears thrust. */
function swung(tool: Tool, px: [number, number, number][]): [number, number, number][] {
  if (tool === Tool.Spear) return [[5, 6, W], [6, 6, W], [7, 6, W], [8, 6, W], [9, 6, W], [10, 6, I], [11, 6, I]];
  if (tool === Tool.Sack || tool === Tool.None) return px;
  // (dx, dy) about the hand at (8, 6) turns to (-dy, dx).
  return px.map(([x, y, c]) => [8 - (y - 6), 6 + (x - 8), c]);
}

export interface FolkOpts {
  tool?: Tool;
  /** 0..63: skin (bits 0–1), hair colour (2–3), hair style or headwear (4–5). */
  look?: number;
  /** Soldiers and raiders wear an iron helmet. */
  helm?: boolean;
}

/** Figure cell (x, y) → canvas index. */
export const figAt = (x: number, y: number) => (y + FIG_Y) * FOLK_W + x + FIG_X;

/**
 * One person, facing right: frame 0 standing, 1–2 walking, 3 a tool stroke.
 * Returns FOLK_W × FOLK_H pixels; the feet stand on canvas row FOLK_FEET.
 */
export function folkFrame(people: number, frame: number, o: FolkOpts = {}): Uint32Array {
  const p = PEOPLES[people];
  const { skin, folk, accent } = p.palette;
  const key = p.cityStyle === "dunewalkers" ? "dunewalkers" : p.key;
  const look = o.look ?? 0;
  const tool = o.tool ?? Tool.None;
  const style = (look >> 4) & 3;
  const k = new Uint8Array(FOLK_W * FOLK_H);
  const set = (x: number, y: number, v: number) => {
    const cx = x + FIG_X;
    const cy = y + FIG_Y;
    if (cx < 0 || cy < 0 || cx >= FOLK_W || cy >= FOLK_H - 1) return;
    k[cy * FOLK_W + cx] = v;
  };
  // Face: rows 2–4 (row 4 is the chin), the eye on the front side, a shaded back cheek.
  for (let x = 2; x <= 6; x++) set(x, 2, S);
  for (let x = 2; x <= 6; x++) set(x, 3, x === 5 ? E : S);
  for (let x = 2; x <= 5; x++) set(x, 4, S);
  set(2, 3, SD);
  // Hair or headwear over the top (the Dunewalkers keep the turban on).
  const head = o.helm ? "helm" : style < 2 || key === "dunewalkers" ? HAT_OF[key] ?? "hair" : style === 2 ? "hair" : "long";
  HEAD[head].forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === "X") set(x, y, HT);
    else if (ch === "x") set(x, y, HTD);
    else if (ch === "h") set(x, y, y === 0 ? HL : H);
  }));
  // Stonekin men wear their beards long: the chin in hair colour.
  if (key === "stonekin" && !(look & 32)) for (let x = 2; x <= 5; x++) set(x, 4, H);
  // Shirt: a lit top row, a shaded back arm, the front hand, the belt.
  for (let x = 1; x <= 6; x++) set(x, 5, x === 1 ? B : BL);
  for (let x = 1; x <= 6; x++) set(x, 6, x === 1 ? BD : B);
  set(7, 6, S);
  for (let x = 1; x <= 6; x++) set(x, 7, T);
  // Legs: standing, then two steps.
  const legs = frame === 1 ? [".PP..PP.", "KK....KK"] : frame === 2 ? ["..PPPP..", "..KKKK.."] : [".PP..PP.", ".KK..KK."];
  legs.forEach((row, y) => [...row].forEach((ch, x) => ch !== "." && set(x, 8 + y, ch === "P" ? P : K)));
  // The tool in the hand (or the sack on the back), brought down on the stroke frame.
  let tp = TOOLS[tool] ?? [];
  if (frame === F_SWING) tp = swung(tool, tp);
  for (const [x, y, c] of tp) set(x, y, c);
  // Colours.
  const sk = hex(skin);
  const t = SKIN_T[look & 3];
  const skinC = t >= 0 ? mix(sk, WHITE, t) : mix(sk, INK, -t);
  const hair = (key === "ashborn" ? ASH_HAIR : HAIR)[(look >> 2) & 3];
  const body = hex(folk.body);
  const hat = o.helm ? HELM : hex(folk.hat);
  const cloth = hex(p.palette.cloth);
  const col: number[] = [];
  col[H] = u32(...hair);
  col[HL] = u32(...mix(hair, WHITE, 0.18));
  col[S] = u32(...skinC);
  col[SD] = u32(...mix(skinC, INK, 0.22));
  col[E] = u32(...INK);
  col[B] = u32(...body);
  col[BL] = u32(...mix(body, WHITE, 0.22));
  col[BD] = u32(...mix(body, INK, 0.3));
  col[T] = u32(...mix(hex(accent), INK, 0.15));
  col[P] = u32(...mix(cloth, INK, 0.7));
  col[K] = u32(...mix([70, 44, 30], INK, 0.35));
  col[W] = u32(...WOOD);
  col[I] = u32(...IRON);
  col[G] = u32(...GOLD);
  col[SK] = u32(...BURLAP);
  col[HT] = u32(...hat);
  col[HTD] = u32(...mix(hat, INK, 0.28));
  const out = new Uint32Array(FOLK_W * FOLK_H);
  for (let i = 0; i < k.length; i++) if (k[i]) out[i] = col[k[i]];
  // A soft shadow row under the feet (the outline crosses it under the boots).
  const sy = FOLK_H - 1;
  for (let x = FIG_X; x < FIG_X + FIG_W; x++) out[sy * FOLK_W + x] = u32(...INK, 80);
  out[sy * FOLK_W + FIG_X - 1] = out[sy * FOLK_W + FIG_X + FIG_W] = u32(...INK, 40);
  // 1-px dark outline (4 neighbours, so corners stay open and the figure reads as a person).
  const line = u32(...INK);
  const filled = (x: number, y: number) => x >= 0 && y >= 0 && x < FOLK_W && y < FOLK_H - 1 && k[y * FOLK_W + x] !== 0;
  for (let y = 0; y < FOLK_H; y++)
    for (let x = 0; x < FOLK_W; x++) {
      if (y < FOLK_H - 1 && k[y * FOLK_W + x]) continue;
      if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) out[y * FOLK_W + x] = line;
    }
  return out;
}
