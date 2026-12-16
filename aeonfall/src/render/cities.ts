/**
 * Draws cities: generated sprites when zoomed in, distinct icon shapes + labels when zoomed out,
 * chimney/vent smoke, night lights, and the optional relation overlay.
 */
import { PEOPLES } from "../content/peoples";
import { CityFlag, type CityView, type CivView, MAX_CITIES } from "../sim/civ/types";
import { CITY_ICONS, type CityArt, cityArt } from "./citygen";
import { PAL } from "./palette";
import { TILE_PX } from "./terrain";

/** Zoom (screen px per texture px, before DPR) at which full city sprites replace icons. */
export const CITY_SPRITE_ZOOM = 1.35;

interface Baked {
  art: CityArt;
  canvas: HTMLCanvasElement | OffscreenCanvas;
}

function bakeArt(a: CityArt): HTMLCanvasElement | OffscreenCanvas {
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(a.w, a.h) : Object.assign(document.createElement("canvas"), { width: a.w, height: a.h });
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const img = ctx.createImageData(a.w, a.h);
  new Uint32Array(img.data.buffer).set(a.px);
  ctx.putImageData(img, 0, 0);
  return c;
}

function bakeIcon(rows: string[], b1: string, b2: string): HTMLCanvasElement {
  const pad = 1;
  const w = rows[0].length + pad * 2;
  const h = rows.length + pad * 2;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  // Light outline ring so the shape reads on any ground.
  ctx.fillStyle = "#f4f0e6";
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      if (rows[y][x] !== ".") ctx.fillRect(x, y, 3, 3);
    }
  }
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      const ch = rows[y][x];
      if (ch === ".") continue;
      ctx.fillStyle = ch === "B" ? b1 : ch === "b" ? b2 : ch === "w" ? PAL.w : PAL.k;
      ctx.fillRect(x + pad, y + pad, 1, 1);
    }
  }
  return c;
}

const BADGES: [number, string][] = [
  [CityFlag.AtWar, "#e83a3a"],
  [CityFlag.Starving, "#f0a020"],
  [CityFlag.Flooded, "#4f8ccc"],
  [CityFlag.Frozen, "#e8f4ff"],
  [CityFlag.Blessed, "#ffe27a"],
  [CityFlag.Cursed, "#9a5ad6"],
];

export class CityLayer {
  view: CivView | null = null;
  showRelations = false;
  selected = -1;
  private readonly cache = new Map<string, Baked>();
  private readonly icons = new Map<number, HTMLCanvasElement>();

  private art(c: CityView): Baked {
    const style = PEOPLES[c.people].cityStyle;
    const key = `${style}|${c.tier}|${c.id % 3}|${c.dir}`;
    let b = this.cache.get(key);
    if (!b) {
      const art = cityArt(style, c.tier, c.id % 3, c.dir);
      b = { art, canvas: bakeArt(art) };
      this.cache.set(key, b);
    }
    return b;
  }

  private icon(people: number, ruler: number): HTMLCanvasElement {
    const key = people * 16 + ruler;
    let c = this.icons.get(key);
    if (!c) {
      // Shape from the culture, banner colours from the ruler (a conquered city flies new colours).
      const [b1, b2] = PEOPLES[ruler].palette.banner;
      c = bakeIcon(CITY_ICONS[PEOPLES[people].cityStyle], b1, b2);
      this.icons.set(key, c);
    }
    return c;
  }

  /** Sprites (zoomed in) or icons (zoomed out). */
  drawCities(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, dpr: number, vw: number, vh: number) {
    const v = this.view;
    if (!v) return;
    const near = zoom >= CITY_SPRITE_ZOOM;
    for (const c of v.cities) {
      const wx = c.x * TILE_PX;
      const wy = c.y * TILE_PX;
      const sx = ox + wx * z;
      const sy = oy + wy * z;
      if (sx < -400 || sy < -400 || sx > vw + 400 || sy > vh + 400) continue;
      if (near) {
        const { art, canvas } = this.art(c);
        ctx.drawImage(canvas, Math.round(sx - art.ax * z), Math.round(sy - art.ay * z), Math.round(art.w * z), Math.round(art.h * z));
      } else {
        const ic = this.icon(c.people, c.ruler);
        const s = Math.max(2, Math.round((c.tier >= 4 ? 2.2 : c.tier >= 2 ? 1.8 : 1.5) * dpr));
        ctx.drawImage(ic, Math.round(sx - (ic.width * s) / 2), Math.round(sy - ic.height * s + s), ic.width * s, ic.height * s);
      }
      if (c.id === this.selected) {
        ctx.strokeStyle = "#fff3a8";
        ctx.lineWidth = Math.max(1, dpr);
        const r = (3 + c.tier) * TILE_PX * z;
        ctx.beginPath();
        ctx.ellipse(sx, sy, r, r * 0.7, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  /** Forge and vent smoke (zoomed in only). */
  drawSmoke(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, time: number) {
    const v = this.view;
    if (!v || zoom < CITY_SPRITE_ZOOM) return;
    for (const c of v.cities) {
      const { art } = this.art(c);
      if (!art.smoke.length) continue;
      const bx = ox + (c.x * TILE_PX - art.ax) * z;
      const by = oy + (c.y * TILE_PX - art.ay) * z;
      for (let s = 0; s < art.smoke.length && s < 4; s++) {
        const p = art.smoke[s];
        for (let k = 0; k < 3; k++) {
          const ph = (time / 1600 + k / 3 + c.id * 0.17 + s * 0.31) % 1;
          const size = (1.5 + ph * 2) * z;
          ctx.fillStyle = `rgba(120,112,120,${(0.55 * (1 - ph)).toFixed(3)})`;
          ctx.fillRect(Math.round(bx + (p.x + Math.sin(ph * 6 + k) * 1.5 + ph * 3) * z - size / 2), Math.round(by + (p.y - ph * 12) * z), Math.round(size), Math.round(size));
        }
      }
    }
  }

  /** Additive lights: windows, lanterns, lighthouse lamps, vents. */
  drawLights(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, darkness: number, time: number) {
    const v = this.view;
    if (!v) return;
    const near = zoom >= CITY_SPRITE_ZOOM;
    for (const c of v.cities) {
      if (!near) {
        // A single warm glow per city when zoomed out.
        const r = (2 + c.tier) * z * 1.5;
        ctx.fillStyle = `rgba(255,190,100,${(0.25 * darkness).toFixed(3)})`;
        ctx.fillRect(ox + c.x * TILE_PX * z - r, oy + c.y * TILE_PX * z - r * 1.4, r * 2, r * 2);
        continue;
      }
      const { art } = this.art(c);
      const bx = ox + (c.x * TILE_PX - art.ax) * z;
      const by = oy + (c.y * TILE_PX - art.ay) * z;
      for (let k = 0; k < art.lights.length; k++) {
        const l = art.lights[k];
        const flick = 0.75 + 0.25 * Math.sin(time * 0.004 + k * 1.7 + c.id);
        const r = l.r * z;
        ctx.globalAlpha = Math.min(1, darkness * 1.3 * flick);
        ctx.fillStyle = l.c;
        ctx.fillRect(bx + l.x * z - r / 2, by + l.y * z - r / 2, r, r);
        ctx.globalAlpha = Math.min(1, darkness * 0.35 * flick);
        ctx.fillRect(bx + l.x * z - r * 1.5, by + l.y * z - r * 1.5, r * 3, r * 3);
      }
      ctx.globalAlpha = 1;
    }
  }

  /** Lines between cities coloured by relation (green / gray / red), wars dashed. */
  drawRelations(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, dpr: number, time: number) {
    const v = this.view;
    if (!v || !this.showRelations) return;
    const pos = new Map(v.cities.map((c) => [c.id, c]));
    const P = (c: CityView) => [ox + c.x * TILE_PX * z, oy + c.y * TILE_PX * z] as const;
    for (let i = 0; i < v.cities.length; i++) {
      for (let j = i + 1; j < v.cities.length; j++) {
        const a = v.cities[i];
        const b = v.cities[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const s = v.pairs[a.id * MAX_CITIES + b.id];
        if (d > 90 || (Math.abs(s) < 20 && d > 45)) continue;
        const [x0, y0] = P(a);
        const [x1, y1] = P(b);
        ctx.lineWidth = Math.max(1, Math.round(dpr * (Math.abs(s) >= 60 ? 2.5 : Math.abs(s) >= 20 ? 1.6 : 1)));
        ctx.strokeStyle = s >= 60 ? "rgba(90,240,110,0.95)" : s >= 20 ? "rgba(120,220,120,0.7)" : s <= -60 ? "rgba(255,50,50,0.95)" : s <= -20 ? "rgba(240,110,80,0.75)" : "rgba(200,200,210,0.35)";
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }
    ctx.setLineDash([6 * dpr, 4 * dpr]);
    ctx.lineDashOffset = -time / 40;
    ctx.strokeStyle = "#ff3030";
    ctx.lineWidth = Math.max(2, Math.round(3 * dpr));
    for (const w of v.wars) {
      const a = pos.get(w.a);
      const b = pos.get(w.b);
      if (!a || !b) continue;
      const [x0, y0] = P(a);
      const [x1, y1] = P(b);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  /** Name labels with banner chip, tier pips and status badges. */
  drawLabels(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, dpr: number, vw: number, vh: number) {
    const v = this.view;
    if (!v) return;
    const near = zoom >= CITY_SPRITE_ZOOM;
    const fs = Math.round((near ? 11 : 10) * dpr);
    ctx.font = `bold ${fs}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const c of v.cities) {
      if (zoom < 0.55 && c.tier < 3) continue;
      const sx = ox + c.x * TILE_PX * z;
      let sy = oy + c.y * TILE_PX * z;
      if (sx < -100 || sy < -100 || sx > vw + 100 || sy > vh + 100) continue;
      sy += near ? (3 + c.tier) * TILE_PX * z * 0.75 + 2 * dpr : 4 * dpr;
      const text = c.name;
      const tw = ctx.measureText(text).width;
      const [b1, b2] = PEOPLES[c.ruler].palette.banner;
      const pad = 3 * dpr;
      const bw = tw + pad * 2 + fs;
      const bx = Math.round(sx - bw / 2);
      ctx.fillStyle = "rgba(16,12,24,0.78)";
      ctx.fillRect(bx, Math.round(sy), Math.round(bw), Math.round(fs + pad * 1.4));
      // Banner chip (two colours).
      ctx.fillStyle = b1;
      ctx.fillRect(bx + pad, Math.round(sy + pad * 0.7), Math.round(fs * 0.55), Math.round(fs));
      ctx.fillStyle = b2;
      ctx.fillRect(bx + pad + Math.round(fs * 0.55), Math.round(sy + pad * 0.7), Math.round(fs * 0.25), Math.round(fs));
      ctx.fillStyle = "#f4f0e6";
      ctx.fillText(text, Math.round(sx + fs / 2), Math.round(sy + pad * 0.7));
      // Tier pips under the label.
      const py = Math.round(sy + fs + pad * 1.4 + dpr);
      const pip = Math.max(2, Math.round(2 * dpr));
      for (let t = 0; t < c.tier; t++) {
        ctx.fillStyle = c.tier === 5 ? "#ffd23f" : "#f4f0e6";
        ctx.fillRect(Math.round(sx - (c.tier * (pip + dpr)) / 2 + t * (pip + dpr)), py, pip, pip);
      }
      // Status badges to the right of the label.
      let k = 0;
      for (const [flag, col] of BADGES) {
        if (!(c.flags & flag)) continue;
        ctx.fillStyle = "#140f1c";
        ctx.fillRect(Math.round(bx + bw + 2 * dpr + k * (fs * 0.7 + dpr)), Math.round(sy), Math.round(fs * 0.7 + 2), Math.round(fs * 0.7 + 2));
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(bx + bw + 3 * dpr + k * (fs * 0.7 + dpr)), Math.round(sy + dpr), Math.round(fs * 0.7 - dpr), Math.round(fs * 0.7 - dpr));
        k++;
      }
    }
  }
}
