/**
 * Procedural city sprites — one style per people, five tiers each, plus far-zoom icons.
 * Pure (no DOM): returns RGBA pixels so tests can compare silhouettes and palettes.
 *
 * Each style differs in layout pattern, building silhouettes, a signature landmark and palette:
 *  - Stonekin:    terraced stone rings stepping up to a keep, crenellated wall + gatehouse, forge chimney.
 *  - Tidewrights: a straight pier into the water lined with stilt houses, lighthouse, docked ships.
 *  - Greenfolk:   scattered round tree-houses on platforms, rope bridges, a glowing shrine, no walls.
 *  - Dunewalkers: a loose ring of striped tents around a well, banners on poles, small adobe core.
 *  - Ashborn:     a tight cluster of tall basalt towers, glowing vents, a black obsidian spire.
 */
import type { CityStyle } from "../content/peoples";

export interface CityArt {
  w: number;
  h: number;
  /** RGBA packed little-endian (ImageData Uint32 view order). */
  px: Uint32Array;
  /** Pixel the city's centre tile maps to. */
  ax: number;
  ay: number;
  /** Night lights (sprite px) and their colours. */
  lights: { x: number; y: number; c: string; r: number }[];
  /** Chimney / vent tops that emit smoke. */
  smoke: { x: number; y: number }[];
}

const hexU32 = (h: string): number => {
  const v = parseInt(h.slice(1), 16);
  return ((255 << 24) | ((v & 255) << 16) | (((v >> 8) & 255) << 8) | ((v >> 16) & 255)) >>> 0;
};

class Raster {
  readonly px: Uint32Array;
  constructor(readonly w: number, readonly h: number) {
    this.px = new Uint32Array(w * h);
  }
  set(x: number, y: number, c: number) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.px[y * this.w + x] = c;
  }
  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.px[y * this.w + x];
  }
  rect(x: number, y: number, w: number, h: number, c: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  disc(cx: number, cy: number, r: number, c: number, sy = 1) {
    for (let y = Math.floor(cy - r * sy) - 1; y <= cy + r * sy + 1; y++) {
      for (let x = Math.floor(cx - r) - 1; x <= cx + r + 1; x++) {
        const dx = x + 0.5 - cx;
        const dy = (y + 0.5 - cy) / sy;
        if (dx * dx + dy * dy <= r * r) this.set(x, y, c);
      }
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let k = 0; k <= n; k++) this.set(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, c);
  }
  /** Filled triangle with apex (ax, ay) and base from (bx0, by) to (bx1, by). */
  tri(ax: number, ay: number, bx0: number, bx1: number, by: number, c: number, c2?: number) {
    for (let y = Math.round(ay); y <= by; y++) {
      const t = (y - ay) / Math.max(1, by - ay);
      const l = ax + (bx0 - ax) * t;
      const r = ax + (bx1 - ax) * t;
      for (let x = Math.round(l); x <= Math.round(r); x++) this.set(x, y, c2 !== undefined && ((x - Math.round(l)) >> 1) & 1 ? c2 : c);
    }
  }
  /** Dark 1-px outline around everything drawn (reads well on any terrain). */
  outline(c: number) {
    const src = this.px.slice();
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (src[y * this.w + x]) continue;
        const n = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < this.w && yy < this.h && src[yy * this.w + xx] && src[yy * this.w + xx] !== c;
        if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) this.px[y * this.w + x] = c;
      }
    }
  }
}

/** Small deterministic PRNG for layout jitter. */
function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** Footprint radius (sprite px, 4 px per tile) per tier. */
export const TIER_R = [0, 9, 13, 17, 22, 27];

const C = (h: string) => hexU32(h);
const OUTLINE = C("#140f1c");

export function cityArt(style: CityStyle, tier: number, variant = 0, dir = 0): CityArt {
  tier = Math.max(1, Math.min(5, tier));
  const R = TIER_R[tier];
  const top = style === "ashborn" ? 26 + tier * 4 : style === "tidewrights" ? 16 : 12; // room for tall things
  const w = R * 2 + 8 + (style === "tidewrights" ? R : 0) * 2;
  const h = R * 2 + 8 + top + (style === "tidewrights" ? R * 2 : 0);
  const r = new Raster(w, h);
  const ax = Math.floor(w / 2);
  const ay = Math.floor(h - R - 4 - (style === "tidewrights" ? R : 0));
  const art: CityArt = { w, h, px: r.px, ax, ay, lights: [], smoke: [] };
  const rnd = rand(variant * 7919 + tier * 104729 + style.length * 31);
  switch (style) {
    case "stonekin": drawStonekin(r, art, tier, R, rnd); break;
    case "tidewrights": drawTidewrights(r, art, tier, R, rnd, dir); break;
    case "greenfolk": drawGreenfolk(r, art, tier, R, rnd); break;
    case "dunewalkers": drawDunewalkers(r, art, tier, R, rnd); break;
    case "ashborn": drawAshborn(r, art, tier, R, rnd); break;
  }
  r.outline(OUTLINE);
  return art;
}

// ---------------------------------------------------------------- Stonekin
function drawStonekin(r: Raster, art: CityArt, tier: number, R: number, rnd: () => number) {
  const stone = [C("#a39a8a"), C("#8c8476"), C("#756d62"), C("#5e584f")];
  const face = [C("#6a6358"), C("#57514a"), C("#48433d"), C("#3a3632")];
  const slate = C("#3a4a6a");
  const slateHi = C("#5a6a8e");
  const { ax, ay } = art;
  // Terraces: stacked rounded rectangles, each one step higher (drawn up the screen) and smaller.
  const steps = Math.min(4, 1 + Math.ceil(tier * 0.75));
  for (let s = 0; s < steps; s++) {
    const hw = Math.round(R * (1 - s * 0.2));
    const hh = Math.round(R * 0.62 * (1 - s * 0.2));
    const cy = ay - s * 4;
    r.rect(ax - hw, cy - hh, hw * 2, hh * 2, stone[s]);
    r.rect(ax - hw, cy + hh - 2, hw * 2, 3, face[s]); // front face of the step
    // houses on each terrace
    const n = 2 + Math.floor(hw / 5);
    for (let k = 0; k < n; k++) {
      const hx = ax - hw + 3 + Math.floor((k * (hw * 2 - 6)) / Math.max(1, n - 1));
      if (Math.abs(hx - ax) < 4 && s === steps - 1) continue;
      r.rect(hx - 1, cy - hh + 1, 3, 2, slate);
      r.set(hx, cy - hh, slateHi);
      if (rnd() < 0.5) art.lights.push({ x: hx, y: cy - hh + 2, c: "#ffd27a", r: 1.5 });
    }
  }
  // Keep with forge chimney on the top terrace.
  const ky = ay - (steps - 1) * 4;
  r.rect(ax - 4, ky - 9, 8, 7, stone[0]);
  r.rect(ax - 4, ky - 10, 8, 1, slate);
  for (let x = -4; x <= 3; x += 2) r.set(ax + x, ky - 11, stone[1]); // battlements
  r.rect(ax - 1, ky - 5, 2, 3, OUTLINE); // door
  r.rect(ax + 3, ky - 15, 2, 7, C("#3a3632")); // chimney
  r.set(ax + 3, ky - 8, C("#ff8a2a"));
  r.set(ax + 4, ky - 8, C("#ffd23f"));
  art.smoke.push({ x: ax + 4, y: ky - 16 });
  art.lights.push({ x: ax + 4, y: ky - 8, c: "#ff8a2a", r: 3 });
  if (tier >= 2) {
    // Crenellated outer wall with a gatehouse on the front.
    const hw = R + 2;
    const hh = Math.round(R * 0.62) + 3;
    const wall = C("#8a8478");
    for (let x = -hw; x <= hw; x++) {
      r.set(ax + x, ay - hh, wall);
      r.set(ax + x, ay + hh, wall);
      r.set(ax + x, ay + hh + 1, face[1]);
      if (((x + hw) & 1) === 0) {
        r.set(ax + x, ay - hh - 1, wall);
        r.set(ax + x, ay + hh - 1, wall);
      }
    }
    for (let y = -hh; y <= hh + 1; y++) {
      r.set(ax - hw, ay + y, wall);
      r.set(ax + hw, ay + y, wall);
    }
    // Corner towers.
    for (const sx of [-1, 1]) {
      r.rect(ax + sx * hw - 1, ay - hh - 3, 3, 4, stone[0]);
      r.rect(ax + sx * hw - 1, ay + hh - 3, 3, 5, stone[0]);
    }
    if (tier >= 4) {
      // Tall corner keeps with banners.
      for (const sx of [-1, 1]) {
        r.rect(ax + sx * hw - 2, ay - hh - 8, 5, 8, stone[1]);
        r.rect(ax + sx * hw - 2, ay - hh - 9, 5, 1, slate);
        r.line(ax + sx * hw, ay - hh - 9, ax + sx * hw, ay - hh - 14, C("#3a3632"));
        r.rect(ax + sx * hw + 1, ay - hh - 14, 3, 2, C("#e0b040"));
        art.lights.push({ x: ax + sx * hw, y: ay - hh - 5, c: "#ffd27a", r: 1.5 });
      }
    }
    // Gatehouse: two towers and an arch.
    r.rect(ax - 5, ay + hh - 4, 3, 6, stone[0]);
    r.rect(ax + 3, ay + hh - 4, 3, 6, stone[0]);
    r.rect(ax - 5, ay + hh - 5, 11, 2, stone[1]);
    r.rect(ax - 1, ay + hh - 2, 3, 4, OUTLINE);
    r.set(ax - 4, ay + hh - 6, slate);
    r.set(ax + 4, ay + hh - 6, slate);
    art.lights.push({ x: ax, y: ay + hh, c: "#ffb050", r: 2 });
  }
}

// ---------------------------------------------------------------- Tidewrights
function drawTidewrights(r: Raster, art: CityArt, tier: number, R: number, rnd: () => number, dir: number) {
  const plank = C("#9a6a3a");
  const plankDk = C("#6a4424");
  const stilt = C("#4f321f");
  const wallW = C("#e8e0cc");
  const roofs = [C("#2e66c4"), C("#d8e4f0"), C("#3fa0c8"), C("#c83a3a")];
  const { ax, ay } = art;
  const vx = [1, 0, -1, 0][dir];
  const vy = [0, 1, 0, -1][dir];
  const len = Math.round(R * 1.7);
  // Main pier (2-3 px wide) from the shore out over the water.
  for (let k = -3; k <= len; k++) {
    const x = ax + vx * k;
    const y = ay + vy * k;
    if (vx) {
      r.set(x, y, plank);
      r.set(x, y + 1, plank);
      r.set(x, y + 2, plankDk);
      if (k % 4 === 0) r.set(x, y + 3, stilt);
    } else {
      r.set(x, y, plank);
      r.set(x + 1, y, plank);
      r.set(x + 2, y, plankDk);
    }
  }
  // Stilt houses in rows along both sides of the pier, spaced along its length.
  const houses = 2 + tier * 2;
  const spacing = Math.max(6, Math.floor((len - 4) / Math.ceil(houses / 2)));
  for (let n = 0; n < houses; n++) {
    const side = n % 2 === 0 ? -1 : 1;
    const k = -2 + Math.floor(n / 2) * spacing + ((rnd() * 2) | 0);
    if (k > len - 7) break;
    const px = ax + vx * k + (vx ? 0 : side * 6);
    const py = ay + vy * k + (vx ? side * 6 : 0);
    const hx = px - 2;
    const hy = py - 3;
    r.rect(hx, hy, 5, 3, wallW);
    r.rect(hx - 1, hy - 2, 7, 2, roofs[n % roofs.length]);
    r.set(hx + 2, hy - 3, roofs[n % roofs.length]);
    r.set(hx + 2, hy + 1, OUTLINE);
    r.set(hx, hy + 3, stilt);
    r.set(hx + 4, hy + 3, stilt);
    r.set(hx, hy + 4, stilt);
    r.set(hx + 4, hy + 4, stilt);
    r.set(hx + 2, hy + 3, stilt);
    // walkway to the pier
    if (vx) r.line(px, py + (side < 0 ? 2 : -3), px, ay + (side < 0 ? -1 : 2), plankDk);
    if (rnd() < 0.7) art.lights.push({ x: hx + 1, y: hy + 1, c: "#ffd27a", r: 1.5 });
  }
  // Market square on the shore end (tier 3+): striped awnings.
  if (tier >= 3) {
    const mx = ax - vx * 6 - 4;
    const my = ay - vy * 6 - 3;
    r.rect(mx, my, 9, 6, C("#c8b48a"));
    for (let k = 0; k < 3; k++) r.tri(mx + 1 + k * 3, my - 2, mx + k * 3, mx + 2 + k * 3, my, k % 2 ? C("#c83a3a") : C("#f2c94c"));
  }
  // Lighthouse at the pier head: tall, white with red bands, lamp on top.
  const lx = ax + vx * len;
  const ly = ay + vy * len;
  const tall = 10 + tier * 2;
  for (let y = 0; y < tall; y++) {
    const c = ((y >> 2) & 1) ? C("#c83a3a") : C("#f4f0e6");
    const half = y < tall - 3 ? 2 : 1;
    r.rect(lx - half, ly - y, half * 2 + 1, 1, c);
  }
  r.rect(lx - 1, ly - tall - 2, 3, 2, C("#ffd23f"));
  r.set(lx, ly - tall - 3, C("#3a3632"));
  art.lights.push({ x: lx, y: ly - tall - 1, c: "#fff3a8", r: 5 });
  // Docked ships with white sails.
  const ships = Math.min(4, tier);
  for (let s = 0; s < ships; s++) {
    const k = len + 4 - s * 9;
    const side = s % 2 === 0 ? 1 : -1;
    const sx = ax + vx * k + (vx ? 0 : side * 9);
    const sy = ay + vy * k + (vx ? side * 10 : 0);
    r.rect(sx - 3, sy, 7, 2, C("#6a4424"));
    r.rect(sx - 2, sy + 2, 5, 1, C("#4f321f"));
    r.line(sx, sy - 7, sx, sy, C("#3a2a1a"));
    r.tri(sx + 1, sy - 7, sx + 1, sx + 4, sy - 1, C("#f4f0e6"));
  }
}

// ---------------------------------------------------------------- Greenfolk
function drawGreenfolk(r: Raster, art: CityArt, tier: number, R: number, rnd: () => number) {
  const canopy = [C("#1f6a32"), C("#2f8a3a"), C("#4fae46")];
  const trunk = C("#5a3a22");
  const plat = C("#a8784a");
  const leafRoof = C("#7cbf4a");
  const rope = C("#d8c08a");
  const { ax, ay } = art;
  const n = [0, 3, 4, 6, 8, 10][tier];
  const pts: { x: number; y: number; s: number }[] = [];
  // Scattered trees, kept apart (rough Poisson disk).
  for (let k = 0; k < n * 20 && pts.length < n; k++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * R * 0.95;
    const x = ax + Math.cos(a) * d;
    const y = ay + Math.sin(a) * d * 0.75;
    const s = 4 + Math.floor(rnd() * 2) + (tier >= 4 ? 1 : 0);
    if (pts.some((p) => Math.hypot(p.x - x, p.y - y) < p.s + s + 2)) continue;
    pts.push({ x, y, s });
  }
  pts.sort((p, q) => p.y - q.y);
  // Rope bridges with lanterns between neighbouring trees (drawn first, under the canopies).
  for (let i = 0; i < pts.length; i++) {
    let best = -1;
    let bd = Infinity;
    for (let j = 0; j < pts.length; j++) {
      if (j === i) continue;
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
      if (d < bd && j > i) {
        bd = d;
        best = j;
      }
    }
    if (best < 0 || bd > R * 1.1) continue;
    const p = pts[i];
    const q = pts[best];
    const steps = Math.ceil(bd);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const sag = Math.sin(t * Math.PI) * 2;
      r.set(p.x + (q.x - p.x) * t, p.y + 1 + (q.y - p.y) * t + sag, rope);
    }
    art.lights.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 + 3, c: "#ffe27a", r: 2 });
  }
  // Tree-houses: trunk, platform, hut, round canopy above.
  for (const p of pts) {
    r.rect(p.x - 1, p.y - 1, 2, 5, trunk);
    r.rect(p.x - p.s + 1, p.y, p.s * 2 - 1, 1, plat);
    r.disc(p.x, p.y - p.s, p.s, canopy[0]);
    r.disc(p.x - 1, p.y - p.s - 1, p.s - 1, canopy[1]);
    r.disc(p.x - 2, p.y - p.s - 2, Math.max(1, p.s - 3), canopy[2]);
    // hut on the platform
    r.rect(p.x - 2, p.y - 3, 4, 3, C("#c8a070"));
    r.rect(p.x - 3, p.y - 4, 6, 1, leafRoof);
    r.set(p.x, p.y - 2, C("#3a2a1a"));
    art.lights.push({ x: p.x, y: p.y - 2, c: "#ffd27a", r: 1.5 });
  }
  // Shrine: white standing stone with a green-gold glow, in a clearing at the centre.
  r.disc(ax, ay + 2, 3, C("#9ad07a"), 0.6);
  r.rect(ax - 1, ay - 4, 3, 6, C("#e8f0e0"));
  r.set(ax, ay - 5, C("#e8f0e0"));
  r.set(ax, ay - 2, C("#5fe8b0"));
  art.lights.push({ x: ax, y: ay - 3, c: "#7affc8", r: 4 });
}

// ---------------------------------------------------------------- Dunewalkers
function drawDunewalkers(r: Raster, art: CityArt, tier: number, R: number, rnd: () => number) {
  const cloth = [[C("#e8792e"), C("#f4e0b0")], [C("#c83a3a"), C("#f2c94c")], [C("#f4e0b0"), C("#b05a2a")]];
  const { ax, ay } = art;
  // The well at the centre: stone ring and dark water.
  r.disc(ax, ay, 3.5, C("#b8a888"), 0.7);
  r.disc(ax, ay, 2, C("#2a5a9a"), 0.7);
  r.set(ax - 1, ay - 1, C("#8ac8f0"));
  r.line(ax - 3, ay - 5, ax + 3, ay - 5, C("#6a4424"));
  r.line(ax - 3, ay - 5, ax - 3, ay - 1, C("#6a4424"));
  r.line(ax + 3, ay - 5, ax + 3, ay - 1, C("#6a4424"));
  // Palms by the water.
  if (tier >= 2) {
    for (const sx of [-6, 7]) {
      r.line(ax + sx, ay - 1, ax + sx + 1, ay - 8, C("#8a5a34"));
      r.line(ax + sx - 3, ay - 7, ax + sx + 4, ay - 9, C("#3f9a3a"));
      r.line(ax + sx - 2, ay - 10, ax + sx + 4, ay - 7, C("#5cb43c"));
    }
  }
  // Adobe core (later tiers): flat-roofed blocks with dark doors.
  if (tier >= 3) {
    const adobe = C("#d8a868");
    r.rect(ax - 9, ay - 9, 6, 5, adobe);
    r.rect(ax - 9, ay - 10, 6, 1, C("#e8c088"));
    r.set(ax - 7, ay - 6, OUTLINE);
    if (tier >= 4) {
      r.rect(ax + 4, ay - 10, 6, 6, adobe);
      r.rect(ax + 4, ay - 11, 6, 1, C("#e8c088"));
      r.set(ax + 6, ay - 6, OUTLINE);
    }
  }
  // A loose ring of tents (gaps left as paths), striped cloth, with banners between.
  const n = [0, 4, 6, 8, 10, 12][tier];
  const ring = R * 0.92;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rnd() * 0.3 + 0.2;
    const x = ax + Math.cos(a) * ring;
    const y = ay + 2 + Math.sin(a) * ring * 0.72;
    const s = 4 + (rnd() < 0.3 ? 1 : 0);
    const cl = cloth[k % cloth.length];
    r.tri(x, y - s - 2, x - s, x + s, y + 1, cl[0], cl[1]);
    r.set(x, y - s - 3, C("#3a2a1a"));
    r.rect(x - 1, y - 1, 2, 2, OUTLINE); // entrance
    if (rnd() < 0.6) art.lights.push({ x, y: y - 1, c: "#ffb050", r: 1.5 });
    if (k % 2 === 1) {
      // Banner pole between tents.
      const b = a + Math.PI / n;
      const bx = ax + Math.cos(b) * (ring + 3);
      const by = ay + Math.sin(b) * (ring + 3) * 0.7;
      r.line(bx, by, bx, by - 9, C("#4f321f"));
      r.rect(bx + 1, by - 9, 3, 2, C("#c83a3a"));
      r.set(bx + 1, by - 7, C("#f2c94c"));
    }
  }
}

// ---------------------------------------------------------------- Ashborn
function drawAshborn(r: Raster, art: CityArt, tier: number, R: number, rnd: () => number) {
  const basalt = [C("#2a2438"), C("#3b3350"), C("#4a4260")];
  const ember = C("#ff5a1f");
  const emberHi = C("#ffd23f");
  const { ax, ay } = art;
  // Cracked dark ground with glowing vents.
  r.disc(ax, ay + 1, R * 0.75, C("#4a4448"), 0.55);
  const vents = 1 + tier;
  for (let k = 0; k < vents; k++) {
    const vx = ax + (rnd() - 0.5) * R * 1.3;
    const vy = ay + 2 + (rnd() - 0.5) * R * 0.5;
    r.rect(vx - 1, vy, 3, 1, ember);
    r.set(vx, vy, emberHi);
    art.lights.push({ x: vx, y: vy, c: "#ff7a2a", r: 3 });
    art.smoke.push({ x: vx, y: vy - 1 });
  }
  // Tight cluster of tall towers (back to front), pointed or flat tops, lit slit windows.
  const n = [0, 3, 5, 7, 9, 11][tier];
  const towers: { x: number; h: number; w: number }[] = [];
  for (let k = 0; k < n; k++) {
    const x = ax + Math.round((k - (n - 1) / 2) * (R * 1.3 / Math.max(1, n)) + (rnd() - 0.5) * 2);
    const h = 9 + Math.floor(rnd() * (6 + tier * 3));
    towers.push({ x, h, w: 3 + (rnd() < 0.4 ? 1 : 0) });
  }
  towers.sort((p, q) => q.h - p.h);
  for (const t of towers) {
    const base = ay + 2 - (Math.abs(t.x - ax) < R * 0.4 ? 0 : 1);
    r.rect(t.x - (t.w >> 1), base - t.h, t.w, t.h, basalt[0]);
    r.rect(t.x - (t.w >> 1), base - t.h, 1, t.h, basalt[2]); // lit edge
    r.tri(t.x, base - t.h - 3, t.x - (t.w >> 1), t.x - (t.w >> 1) + t.w - 1, base - t.h, basalt[1]);
    for (let y = base - t.h + 3; y < base - 2; y += 4) {
      r.set(t.x, y, ember);
      art.lights.push({ x: t.x, y, c: "#ff8a3a", r: 1.5 });
    }
  }
  // The obsidian spire: tallest thing in the city, with a burning tip.
  const sh = 20 + tier * 5;
  for (let y = 0; y < sh; y++) {
    const half = y < sh * 0.5 ? 2 : y < sh * 0.85 ? 1 : 0;
    r.rect(ax - half, ay - y, half * 2 + 1, 1, y % 5 === 2 ? C("#5a2f8a") : C("#140f1c"));
  }
  r.set(ax, ay - sh, emberHi);
  r.set(ax, ay - sh - 1, ember);
  art.lights.push({ x: ax, y: ay - sh, c: "#ff5a1f", r: 5 });
}

// ---------------------------------------------------------------- far-zoom icons
/** 11×11 icon shapes, one distinct silhouette per style. B = banner colour 1, b = banner colour 2, k = outline, w = light. */
export const CITY_ICONS: Record<CityStyle, string[]> = {
  stonekin: [ // castle with battlements and gate
    "...........",
    ".B.B...B.B.",
    ".BBB...BBB.",
    ".BBBB.BBBB.",
    ".BBBBBBBBB.",
    ".BBbBBBbBB.",
    ".BBBBBBBBB.",
    ".BBBBkBBBB.",
    ".BBBkkkBBB.",
    ".BBBkkkBBB.",
    "...........",
  ],
  tidewrights: [ // anchor
    ".....B.....",
    "....BbB....",
    ".....B.....",
    "..BBBBBBB..",
    ".....B.....",
    ".....B.....",
    "B....B....B",
    "BB...B...BB",
    ".BB..B..BB.",
    "..BBBBBBB..",
    "....BBB....",
  ],
  greenfolk: [ // round tree
    "...BBBBB...",
    "..BBBbBBB..",
    ".BBbBBBBBB.",
    ".BBBBBBbBB.",
    ".BBBBBBBBB.",
    "..BBBBBBB..",
    "...BBBBB...",
    ".....b.....",
    ".....b.....",
    "....bbb....",
    "...........",
  ],
  dunewalkers: [ // tent with pennant
    ".....bbb...",
    ".....bb....",
    ".....B.....",
    "....BBB....",
    "...BBbBB...",
    "...BbBbB...",
    "..BBbBbBB..",
    "..BbBbBbB..",
    ".BBbBkBbBB.",
    "BBBbBkBbBBB",
    "...........",
  ],
  ashborn: [ // spire flanked by towers
    ".....b.....",
    ".....B.....",
    ".....B.....",
    "....BBB....",
    ".B..BbB..B.",
    ".B..BBB..B.",
    "BBB.BbB.BBB",
    "BbB.BBB.BbB",
    "BBB.BbB.BBB",
    "BBBBBBBBBBB",
    "...........",
  ],
};
