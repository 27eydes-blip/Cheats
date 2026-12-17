/**
 * World-scale citizens: a 4 × 6 figure (about half a tile tall), drawn on the same logical pixel
 * grid as the terrain and the cities, with a 1-px dark outline and a 1-px soft shadow under the
 * feet (6 × 8 plus the shadow row). Rows, top to bottom:
 *   1    head or hat, 2–3 px wide: the hat / hair colour tells the peoples apart
 *   2    a 1-px light face
 *   3–4  a 4-px body in the people's saturated shirt colour, a 1-px hand or tool on the front side
 *   5–6  dark legs; the walk frame moves one leg pixel
 * Pure: returns RGBA pixels. The 8 × 12 citizens of citizenArt.ts are for portraits only.
 */
import { PEOPLES } from "../content/peoples";
import { hex, u32 } from "./palette";

/** Canvas size: 4 × 6 figure, 1-px outline all round, one shadow row under the outline. */
export const FOLK_W = 6;
export const FOLK_H = 9;
/** Canvas row of the feet (draw with this row on the ground pixel). */
export const FOLK_FEET = 6;
/** Canvas column over the ground point (the figure's centre, rounded left). */
export const FOLK_CX = 2;

/** Headwear per people: [x, y] cells of the 4×6 figure (x 0..3, y 0..1) in the hat colour. */
const HATS: Record<string, [number, number][]> = {
  stonekin: [[0, 0], [1, 0], [2, 0], [0, 1]], // iron helm with a cheek guard
  tidewrights: [[0, 0], [1, 0], [2, 0], [3, 0]], // wide sailor's hat
  greenfolk: [[1, 0], [2, 0], [0, 1]], // leaf hood falling behind
  dunewalkers: [[0, 0], [1, 0], [2, 0]], // turban
  ashborn: [[0, 0], [1, 0], [2, 0], [0, 1]], // cowl
};

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;

const INK: RGB = [26, 20, 36];
const WHITE: RGB = [255, 248, 236];

/**
 * One citizen frame: frame 0/1 = walk steps; `armed` swaps the hand for a spear held upright on
 * the front side. Returns FOLK_W × FOLK_H pixels; the feet stand on canvas row FOLK_FEET.
 */
export function folkFrame(people: number, frame: number, armed = false): Uint32Array {
  const p = PEOPLES[people];
  const { skin, folk } = p.palette;
  const key = p.cityStyle === "dunewalkers" ? "dunewalkers" : p.key;
  const W = FOLK_W;
  const H = FOLK_H;
  // 0 empty, 1 hat, 2 face, 3 shirt, 4 shirt shade, 5 legs, 6 hand, 7 shaft, 8 tip
  const k = new Uint8Array(W * H);
  const set = (x: number, y: number, v: number) => {
    k[(y + 1) * W + x + 1] = v;
  };
  // Head: the face row (2 px, centred) under the hat.
  set(1, 1, 2);
  set(2, 1, 2);
  for (const [x, y] of HATS[key] ?? HATS.stonekin) set(x, y, 1);
  // Body: 4 px, two rows; the back column a shade darker.
  for (const y of [2, 3]) for (let x = 0; x < 4; x++) set(x, y, x === 0 ? 4 : 3);
  // Hand or tool on the front (right) side.
  if (armed) {
    set(3, 3, 7);
    set(3, 2, 7);
    set(3, 1, 7);
    set(3, 0, 8);
  } else set(3, 3, 6);
  // Legs: frame 1 moves the back foot one pixel back.
  set(1, 4, 5);
  set(2, 4, 5);
  set(frame & 1 ? 0 : 1, 5, 5);
  set(2, 5, 5);
  const body = hex(folk.body);
  const face = mix(hex(skin), WHITE, 0.3);
  const col = [
    0,
    u32(...hex(folk.hat)),
    u32(...face),
    u32(...body),
    u32(...mix(body, INK, 0.25)),
    u32(...mix(body, INK, 0.78)),
    u32(...face),
    u32(122, 88, 56),
    u32(226, 228, 236),
  ];
  const out = new Uint32Array(W * H);
  for (let i = 0; i < k.length; i++) if (k[i]) out[i] = col[k[i]];
  // 1-px dark outline around the figure (4 neighbours: the corners stay open, so it reads as a
  // person, not a box, on any ground).
  const line = u32(...mix(body, INK, 0.86));
  const filled = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && k[y * W + x] !== 0;
  for (let y = 0; y < H - 1; y++)
    for (let x = 0; x < W; x++) {
      if (k[y * W + x]) continue;
      if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) out[y * W + x] = line;
    }
  // Soft shadow under the feet: one half-transparent row.
  for (let x = 1; x <= 4; x++) out[(H - 1) * W + x] = u32(...INK, 90);
  return out;
}
