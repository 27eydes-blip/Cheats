/**
 * Country borders. A country is a polity (a government over one or more towns); a town
 * outside any polity is a country of its own. Every land cell within a town's reach belongs to
 * the town that claims it most strongly, and so to its country. The map is kept at two cells
 * per tile: a faint tint inside, and a bright line along every border (each side draws its
 * own colour, so a shared border reads as two coloured lines, like a printed atlas).
 */
import { People } from "../content/peoples";
import type { CivView } from "../sim/civ/types";
import { TILE_PX } from "./terrain";

/** Distinct country colours (original palette). */
const COLORS = [
  "#e84a4a", "#3a8ae8", "#f2c94c", "#7ccf4a", "#b05ae0", "#e8892e", "#3ad0c0", "#e07ad0",
  "#c8c8d8", "#8a5a34", "#5a6ae8", "#a8e05a", "#e85a8a", "#2ab07a", "#d0a040", "#6a4ad0",
];

/** The Vorsk border and country colour (the People's Liberation Army of the North). */
export const VORSK_RED = "#d0141c";

/** Sub-cells per tile. */
const SUB = 2;

function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise over sub-cells (period 12). */
function wobble(x: number, y: number): number {
  const S = 12;
  const gx = Math.floor(x / S);
  const gy = Math.floor(y / S);
  const fx = x / S - gx;
  const fy = y / S - gy;
  const a = hash(gx, gy), b = hash(gx + 1, gy), c = hash(gx, gy + 1), d = hash(gx + 1, gy + 1);
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export class Territory {
  private canvas: HTMLCanvasElement | null = null;
  private signature = "";
  /** Country id per sub-cell (-1 none). */
  private owner: Int32Array;
  readonly W: number;
  readonly H: number;
  /** Country colours by id, for the legend and labels. */
  readonly colorOf = new Map<number, string>();
  /** Countries under the Gloamkin: a shadow veil over their land and blood-red borders. */
  private readonly veiled = new Set<number>();

  constructor(w: number, h: number, private readonly isLand: (tx: number, ty: number) => boolean) {
    this.W = w * SUB;
    this.H = h * SUB;
    this.owner = new Int32Array(this.W * this.H);
  }

  /** How far (tiles) a town's claim reaches. */
  static reach(tier: number, pop: number): number {
    return 13 + tier * 3.2 + Math.min(6, Math.sqrt(pop) * 0.5);
  }

  /** Recompute when towns, tiers or allegiances changed. */
  update(view: CivView | null): void {
    if (!view) return;
    const sig = view.cities.map((c) => `${c.id}:${c.x | 0}:${c.y | 0}:${c.tier}:${c.pol}:${c.ruler}`).join("|");
    if (sig === this.signature) return;
    this.signature = sig;
    const { W, H, owner } = this;
    owner.fill(-1);
    const best = new Float32Array(W * H).fill(Infinity);
    const countryOf = (c: CivView["cities"][number]) => (c.pol >= 0 ? 1000 + c.pol : c.id);
    for (const c of view.cities) {
      const R = Territory.reach(c.tier, c.pop);
      const country = countryOf(c);
      const x0 = Math.max(0, Math.floor((c.x - R) * SUB));
      const x1 = Math.min(W - 1, Math.ceil((c.x + R) * SUB));
      const y0 = Math.max(0, Math.floor((c.y - R) * SUB));
      const y1 = Math.min(H - 1, Math.ceil((c.y + R) * SUB));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = (x + 0.5) / SUB - c.x;
          const dy = (y + 0.5) / SUB - c.y;
          // A slightly squashed disc: towns sprawl along the ground more than up and down.
          // Ragged edges: a little value noise so borders wander like real ones.
          const d = Math.sqrt(dx * dx + dy * dy * 1.1) / R + (wobble(x, y) - 0.5) * 0.14;
          if (d > 1) continue;
          const k = y * W + x;
          if (d < best[k]) {
            if (!this.isLand(Math.floor(x / SUB), Math.floor(y / SUB))) continue;
            best[k] = d;
            owner[k] = country;
          }
        }
      }
    }
    // Colours: stable per country, nudged so neighbouring countries of the same people differ.
    this.colorOf.clear();
    this.veiled.clear();
    for (const c of view.cities) {
      const id = countryOf(c);
      if (this.colorOf.has(id)) continue;
      if (c.ruler === People.Gloamkin) {
        this.veiled.add(id);
        this.colorOf.set(id, "#e8203a");
        continue;
      }
      // The Vorsk state always flies deep red; no one else takes the red from the list.
      if (c.ruler === People.Vorsk) {
        this.colorOf.set(id, VORSK_RED);
        continue;
      }
      let k = ((id % 997) * 7 + c.ruler * 3) % COLORS.length;
      if (COLORS[k] === "#e84a4a") k = (k + 1) % COLORS.length;
      this.colorOf.set(id, COLORS[k]);
    }
    this.paint();
  }

  private paint() {
    const { W, H, owner } = this;
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.canvas.width = W;
      this.canvas.height = H;
    }
    const ctx = this.canvas.getContext("2d")!;
    const img = ctx.createImageData(W, H);
    const px = new Uint32Array(img.data.buffer);
    const cols = new Map<number, [number, number, number]>();
    for (const [id, hex] of this.colorOf) cols.set(id, rgb(hex));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const k = y * W + x;
        const o = owner[k];
        if (o < 0) continue;
        const c = cols.get(o) ?? [255, 255, 255];
        // Distance (in sub-cells, up to 3) to the nearest cell of another country.
        let ring = 4;
        for (let r = 1; r <= 3 && ring === 4; r++) {
          if (x < r || y < r || x >= W - r || y >= H - r || owner[k - r] !== o || owner[k + r] !== o || owner[k - r * W] !== o || owner[k + r * W] !== o) ring = r;
        }
        let a = 52;
        let r = c[0], g = c[1], b = c[2];
        if (this.veiled.has(o) && ring > 2) {
          // The shadow veil: dark violet, mottled, deeper inside.
          const n = hash(x >> 1, y >> 1) & 15;
          r = 22 + (n >> 2);
          g = 12;
          b = 40 + n;
          a = ring === 3 ? 150 : 96 + (n & 7);
          px[k] = (a << 24) | (b << 16) | (g << 8) | r;
          continue;
        }
        if (ring <= 2) {
          // The border line itself, light on its outer cell, full colour inside it.
          a = 240;
          if (ring === 1) {
            r = Math.min(255, r + 40);
            g = Math.min(255, g + 40);
            b = Math.min(255, b + 40);
          }
        } else if (ring === 3) {
          a = 150;
          r = (r * 0.55) | 0;
          g = (g * 0.55) | 0;
          b = (b * 0.55) | 0;
        }
        px[k] = (a << 24) | (b << 16) | (g << 8) | r;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  /** Draw the borders over the terrain. `alpha` fades them at very close zoom. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, vw: number, vh: number, alpha: number): void {
    if (!this.canvas || alpha <= 0) return;
    const s = (TILE_PX * z) / SUB; // screen px per sub-cell
    // Only the visible part of the map.
    const sx0 = Math.max(0, Math.floor(-ox / s));
    const sy0 = Math.max(0, Math.floor(-oy / s));
    const sx1 = Math.min(this.W, Math.ceil((vw - ox) / s) + 1);
    const sy1 = Math.min(this.H, Math.ceil((vh - oy) / s) + 1);
    if (sx1 <= sx0 || sy1 <= sy0) return;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.canvas, sx0, sy0, sx1 - sx0, sy1 - sy0, Math.round(ox + sx0 * s), Math.round(oy + sy0 * s), Math.round((sx1 - sx0) * s), Math.round((sy1 - sy0) * s));
    ctx.globalAlpha = prev;
  }

  /** Country id at a tile (-1 none). */
  countryAt(tx: number, ty: number): number {
    const x = Math.floor(tx * SUB);
    const y = Math.floor(ty * SUB);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return -1;
    return this.owner[y * this.W + x];
  }
}
