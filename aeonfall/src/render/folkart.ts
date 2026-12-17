/**
 * World-scale citizens: about one tile (a 5-row figure + tinted outline), with a clear head,
 * a body in the people's own colour and a headwear silhouette per people. Same logical pixel
 * grid as the terrain and the cities. Pure: returns RGBA pixels.
 */
import { PEOPLES } from "../content/peoples";
import { hex, u32 } from "./palette";

export const FOLK_W = 9;
export const FOLK_H = 9;

const mix = (a: string, b: string, t: number) => {
  const A = hex(a);
  const B = hex(b);
  return u32(...([0, 1, 2].map((i) => Math.round(A[i] + (B[i] - A[i]) * t)) as [number, number, number]));
};

/** Headwear around the head: [x, y] offsets from the head's top-left (x 3, y 2). */
const HATS: Record<string, [number, number][]> = {
  stonekin: [[0, 0], [1, 0], [2, 0]], // iron helm
  tidewrights: [[-1, 0], [0, 0], [1, 0], [2, 0], [3, 0]], // wide sailor's hat
  greenfolk: [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1]], // leaf hood framing the face
  dunewalkers: [[0, 0], [1, 0], [2, 0], [3, 0]], // turban with a trailing end
  ashborn: [[0, 0], [1, 0], [2, 0], [1, -1], [0, 1], [2, 1]], // pointed cowl
};

/**
 * One citizen frame. frame 0/1 = walk steps; armed adds a spear. Returns FOLK_W × FOLK_H pixels,
 * feet on row FOLK_H − 2 (the outline row below them is the last row).
 */
export function folkFrame(people: number, frame: number, armed = false): Uint32Array {
  const p = PEOPLES[people];
  const { skin, folk } = p.palette;
  const key = p.cityStyle === "dunewalkers" ? "dunewalkers" : p.key;
  const W = FOLK_W;
  const H = FOLK_H;
  const k = new Uint8Array(W * H); // 0 empty, 1 hat, 2 skin, 3 body, 4 body shade, 5 legs, 6 spear, 7 tip, 8 skin shade
  const set = (x: number, y: number, v: number) => {
    if (x >= 0 && y >= 0 && x < W && y < H) k[y * W + x] = v;
  };
  // About one tile: headwear (row 2) over a 3-px face (row 3), shoulders 5 px (row 4), hips 3 px
  // (row 5) and legs (row 6).
  set(3, 3, 2); set(4, 3, 2); set(5, 3, 8);
  for (const [dx, dy] of HATS[key] ?? HATS.stonekin) set(3 + dx, 2 + dy, 1);
  set(2, 4, 3); set(3, 4, 3); set(4, 4, 3); set(5, 4, 3); set(6, 4, 4);
  set(3, 5, 3); set(4, 5, 3); set(5, 5, 4);
  if (frame === 0) { set(3, 6, 5); set(5, 6, 5); } else { set(4, 6, 5); }
  if (armed) {
    for (let y = 1; y <= 6; y++) set(7, y, 6);
    set(7, 0, 7);
  }
  const out = new Uint32Array(W * H);
  const col = [
    0,
    u32(...hex(folk.hat)),
    u32(...hex(skin)),
    u32(...hex(folk.body)),
    mix(folk.body, "#1a1424", 0.28),
    mix(folk.body, "#1a1424", 0.55),
    u32(122, 88, 56),
    u32(220, 220, 228),
    mix(skin, "#1a1424", 0.22),
  ];
  const line = mix(folk.body, "#1a1424", 0.62);
  for (let i = 0; i < k.length; i++) if (k[i]) out[i] = col[k[i]];
  // Outline: a dark tint of the body colour around every filled pixel (not black).
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (k[y * W + x]) continue;
      const n = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < W && yy < H && k[yy * W + xx] !== 0;
      if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) out[y * W + x] = line;
    }
  return out;
}
