/**
 * Draws cities: generated sprites when zoomed in, distinct icon shapes + labels when zoomed out,
 * chimney/vent smoke, night lights, and the optional relation overlay.
 */
import type { TownSpec } from "./townfolk";
import { pixelHalo } from "./halo";
import { PEOPLES, People } from "../content/peoples";
import { turretCount, turretXY } from "../sim/civ/gloam";
import { CityFlag, type CityView, type CivView, MAX_CITIES, type RuinView } from "../sim/civ/types";
import { CITY_ICONS, type CityArt, cityArt, ruinArt, TIER_R } from "./citygen";
import { drawCityLights, drawDust, drawLife, dustAt } from "./citylife";
import { PAL } from "./palette";
import { TILE_PX } from "./terrain";

/** Zoom (screen px per texture px, before DPR) at which full city sprites replace icons. */
export const CITY_SPRITE_ZOOM = 1.35;

/** Zoom below which cities are drawn as icons (cluster blocks between this and CITY_SPRITE_ZOOM). */
export const CITY_CLUSTER_ZOOM = 0.85;

interface Baked {
  art: CityArt;
  canvas: HTMLCanvasElement | OffscreenCanvas;
  /** Second sway frame (palms), if any. */
  canvas2: HTMLCanvasElement | OffscreenCanvas | null;
}

function bakeArt(px: Uint32Array, w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const img = ctx.createImageData(w, h);
  new Uint32Array(img.data.buffer).set(px);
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
  showPolitics = false;
  selected = -1;
  /** Current season (0–3) and world time, set by the renderer each frame. */
  season = 1;
  worldTicks = 0;
  private readonly cache = new Map<string, Baked>();
  private readonly icons = new Map<number, HTMLCanvasElement>();

  /** Baked art, LRU-capped (seasons and wear make many combinations, only visible ones are baked). */
  private bake(key: string, make: () => CityArt): Baked {
    let b = this.cache.get(key);
    if (b) {
      this.cache.delete(key);
      this.cache.set(key, b);
      return b;
    }
    const art = make();
    b = { art, canvas: bakeArt(art.px, art.w, art.h), canvas2: art.px2 ? bakeArt(art.px2, art.w, art.h) : null };
    this.cache.set(key, b);
    if (this.cache.size > 160) this.cache.delete(this.cache.keys().next().value!);
    return b;
  }

  private art(c: CityView, lod = false): Baked {
    const style = PEOPLES[c.people].cityStyle;
    const wear = c.age < 25 ? 0 : c.age < 70 ? 1 : 2;
    const season = this.season;
    return this.bake(`${style}|${c.tier}|${c.id % 3}|${c.dir}|${lod ? "lod" : `${season}|${wear}`}`, () => cityArt(style, c.tier, c.id % 3, c.dir, { season, wear, lod }));
  }

  private ruin(r: RuinView): Baked {
    const style = PEOPLES[r.people].cityStyle;
    const grown = r.age < 8 ? 0 : r.age < 40 ? 0.5 : 1;
    return this.bake(`ruin|${style}|${r.tier}|${r.v}|${r.burned}|${grown}`, () => ruinArt(style, r.tier, r.v, r.burned, grown));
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

  /** Festival colours for a city whose state is celebrating (party colour, banner, gold). */
  /** Debug/screenshot hook: every town celebrates (render only; the sim is unchanged). */
  debugFestival = false;

  private festival(c: CityView): string[] | null {
    const p = this.view?.polities.find((q) => q.id === c.pol);
    if (!p?.festival && !(this.debugFestival && p)) return null;
    const [b1, b2] = PEOPLES[c.ruler].palette.banner;
    return [p.partyColor, b1, "#f2c94c", b2];
  }

  /**
   * Level of detail: far = icon, mid = cluster (blocks only), near = full buildings, with
   * hard cuts between levels.
   */
  drawCities(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, dpr: number, vw: number, vh: number, time = 0) {
    const v = this.view;
    if (!v) return;
    // Hard cuts between levels: a half-transparent town over the terrain read as a glitch.
    const near = zoom >= CITY_SPRITE_ZOOM ? 1 : 0;
    const mid = zoom >= CITY_CLUSTER_ZOOM ? 1 : 0;
    // Ruins (only up close).
    if (near > 0) {
      ctx.globalAlpha = near;
      for (const r of v.ruins) {
        const sx = ox + r.x * TILE_PX * z;
        const sy = oy + r.y * TILE_PX * z;
        if (sx < -400 || sy < -400 || sx > vw + 400 || sy > vh + 400) continue;
        const { art, canvas } = this.ruin(r);
        ctx.drawImage(canvas, Math.round(sx - art.ax * z), Math.round(sy - art.ay * z), Math.round(art.w * z), Math.round(art.h * z));
      }
      ctx.globalAlpha = 1;
    }
    const frame = Math.floor(time / 650) & 1;
    for (const c of v.cities) {
      const wx = c.x * TILE_PX;
      const wy = c.y * TILE_PX;
      const sx = ox + wx * z;
      const sy = oy + wy * z;
      if (sx < -400 || sy < -400 || sx > vw + 400 || sy > vh + 400) continue;
      if (near > 0) {
        const { art, canvas, canvas2 } = this.art(c);
        const bx = Math.round(sx - art.ax * z);
        const by = Math.round(sy - art.ay * z);
        ctx.globalAlpha = near;
        ctx.drawImage(frame && canvas2 ? canvas2 : canvas, bx, by, Math.round(art.w * z), Math.round(art.h * z));
        ctx.globalAlpha = 1;
        if (near >= 1) {
          const style = PEOPLES[c.people].cityStyle;
          drawLife(ctx, art, bx, by, z, {
            time, darkness: 0, season: this.season, banner: PEOPLES[c.ruler].palette.banner, festival: this.festival(c),
            flooded: (c.flags & CityFlag.Flooded) !== 0, dust: style === "dunewalkers" ? dustAt(this.worldTicks, c.id, this.season) : 0,
            desert: style === "dunewalkers", seed: c.id,
          });
        }
      }
      if (near < 1 && mid > 0) {
        const { art, canvas } = this.art(c, true);
        ctx.globalAlpha = mid * (1 - near);
        ctx.drawImage(canvas, Math.round(sx - art.ax * z), Math.round(sy - art.ay * z), Math.round(art.w * z), Math.round(art.h * z));
        ctx.globalAlpha = 1;
      }
      if (mid < 1) {
        const ic = this.icon(c.people, c.ruler);
        const s = Math.max(2, Math.round((c.tier >= 4 ? 2.2 : c.tier >= 2 ? 1.8 : 1.5) * dpr));
        ctx.globalAlpha = 1 - mid;
        ctx.drawImage(ic, Math.round(sx - (ic.width * s) / 2), Math.round(sy - ic.height * s + s), ic.width * s, ic.height * s);
        ctx.globalAlpha = 1;
      }
      if (mid > 0 && c.ruler === People.Gloamkin) drawTurrets(ctx, c, ox, oy, z, time);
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

  /**
   * Towns drawn up close: the sprite's world-pixel origin, its building footprints (people and
   * animals there are behind a building) and the box around the town.
   */
  towns(zoom: number): (TownSpec & { cx: number; cy: number; hw: number; hh: number })[] {
    const v = this.view;
    if (!v || zoom < CITY_SPRITE_ZOOM) return [];
    const out = [];
    for (const c of v.cities) {
      const { art } = this.art(c);
      const wx = c.x * TILE_PX;
      const wy = c.y * TILE_PX;
      const R = TIER_R[Math.max(1, Math.min(5, c.tier))];
      out.push({
        id: c.id, ox: Math.round(wx - art.ax), oy: Math.round(wy - art.ay), cx: wx, cy: wy, hw: R * 1.1 + 6, hh: R + 8,
        footprints: art.footprints,
      });
    }
    return out;
  }

  /** Dust storms over desert towns (drawn above entities, below the night wash). */
  drawWeather(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, time: number) {
    const v = this.view;
    if (!v || zoom < CITY_CLUSTER_ZOOM) return;
    for (const c of v.cities) {
      if (PEOPLES[c.people].cityStyle !== "dunewalkers") continue;
      const d = dustAt(this.worldTicks, c.id, this.season);
      if (d <= 0) continue;
      const { art } = this.art(c);
      drawDust(ctx, art, ox + (c.x * TILE_PX - art.ax) * z, oy + (c.y * TILE_PX - art.ay) * z, z, d, time);
    }
  }

  /** Forge and vent smoke (zoomed in only). */
  drawSmoke(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, time: number) {
    const v = this.view;
    if (!v || zoom < CITY_SPRITE_ZOOM) return;
    const smokeOf = (art: CityArt, x: number, y: number, id: number, faint: boolean) => {
      const bx = ox + (x * TILE_PX - art.ax) * z;
      const by = oy + (y * TILE_PX - art.ay) * z;
      for (let s = 0; s < art.smoke.length && s < 5; s++) {
        const p = art.smoke[s];
        for (let k = 0; k < 3; k++) {
          const ph = (time / 1600 + k / 3 + id * 0.17 + s * 0.31) % 1;
          const size = (1 + ph * 2) * z;
          ctx.fillStyle = faint ? `rgba(70,64,70,${(0.4 * (1 - ph)).toFixed(3)})` : `rgba(150,142,150,${(0.5 * (1 - ph)).toFixed(3)})`;
          ctx.fillRect(Math.round(bx + (p.x + Math.sin(ph * 6 + k) * 1.5 + ph * 3) * z - size / 2), Math.round(by + (p.y - ph * 12) * z), Math.round(size), Math.round(size));
        }
      }
    };
    for (const c of v.cities) {
      const { art } = this.art(c);
      if (art.smoke.length) smokeOf(art, c.x, c.y, c.id, false);
    }
    for (const r of v.ruins) {
      const { art } = this.ruin(r);
      if (art.smoke.length) smokeOf(art, r.x, r.y, r.v, true);
    }
  }

  /** Additive lights: windows, lamps, lanterns, lighthouse lamps, vents. */
  drawLights(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, darkness: number, time: number) {
    const v = this.view;
    if (!v) return;
    const near = zoom >= CITY_SPRITE_ZOOM;
    for (const c of v.cities) {
      if (!near) {
        // A single warm glow per city when zoomed out.
        // A few warm window sparkles per city when zoomed out (no blobs).
        const s = Math.max(1, Math.round(z * 2));
        const cxs = Math.round(ox + c.x * TILE_PX * z);
        const cys = Math.round(oy + c.y * TILE_PX * z);
        const n = 1 + c.tier;
        for (let i = 0; i < n; i++) {
          const dx = (((c.id * 7 + i * 13) % 9) - 4) * s;
          const dy = (((c.id * 5 + i * 11) % 7) - 4) * s;
          pixelHalo(ctx, cxs + dx, cys + dy, s, "#ffc870", darkness * (0.7 + 0.3 * Math.sin(time * 0.003 + i)), 1);
        }
        continue;
      }
      const { art } = this.art(c);
      drawCityLights(ctx, art, ox + (c.x * TILE_PX - art.ax) * z, oy + (c.y * TILE_PX - art.ay) * z, z, darkness, time, c.id, this.festival(c));
    }
  }

  /**
   * Politics overlay: each state's colour (ruling party, junta or movement banner), lines binding a
   * federation's districts to its capital, a legitimacy ring, and a pulsing warning on backsliding democracies.
   */
  drawPolitics(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, dpr: number, time: number) {
    const v = this.view;
    if (!v || !this.showPolitics) return;
    const pos = new Map(v.cities.map((c) => [c.id, c]));
    const P = (c: CityView) => [ox + c.x * TILE_PX * z, oy + c.y * TILE_PX * z] as const;
    const r0 = Math.max(7 * dpr, 2.2 * TILE_PX * z);
    ctx.save();
    ctx.font = `${Math.round(10 * dpr)}px monospace`;
    ctx.textAlign = "center";
    for (const p of v.polities) {
      const cap = pos.get(p.capital);
      if (!cap) continue;
      const [cx, cy] = P(cap);
      // Federation ties.
      ctx.strokeStyle = p.partyColor;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = Math.max(1, Math.round(2 * dpr));
      for (const id of p.cities) {
        const c = pos.get(id);
        if (!c || id === p.capital) continue;
        const [x, y] = P(c);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      for (const id of p.cities) {
        const c = pos.get(id);
        if (!c) continue;
        const [x, y] = P(c);
        const r = id === p.capital ? r0 * 1.35 : r0;
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = p.partyColor;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        // Legitimacy ring: the filled arc is the share of legitimacy.
        ctx.globalAlpha = 0.95;
        ctx.lineWidth = Math.max(2, Math.round(3 * dpr));
        ctx.strokeStyle = "#0d0b14";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = p.legitimacy >= 60 ? "#5af06e" : p.legitimacy >= 35 ? "#f2c94c" : "#ff3a3a";
        ctx.beginPath();
        ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * p.legitimacy) / 100);
        ctx.stroke();
        if (p.civilWar) {
          ctx.setLineDash([4 * dpr, 4 * dpr]);
          ctx.lineDashOffset = -time / 60;
          ctx.strokeStyle = "#ff3030";
          ctx.beginPath();
          ctx.arc(x, y, r + 4 * dpr, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      // Label: the state type. Far out, only multi-city states are labelled (at their centre) to avoid clutter.
      ctx.globalAlpha = 1;
      const big = p.cities.length >= 3;
      const danger = (p.democratic && p.backsliding >= 50) || p.stage >= 3;
      if (big || z >= 1.6 * dpr || danger) {
        let lx = cx;
        let ly = cy - r0 * 1.35 - 6 * dpr;
        if (big) {
          let sx = 0;
          let sy = 0;
          let n = 0;
          for (const id of p.cities) {
            const c = pos.get(id);
            if (!c) continue;
            const [x, y] = P(c);
            sx += x;
            sy += y;
            n++;
          }
          lx = sx / n;
          ly = sy / n + 4 * dpr;
          ctx.font = `bold ${Math.round(12 * dpr)}px monospace`;
        } else ctx.font = `${Math.round(10 * dpr)}px monospace`;
        const label = big ? `${p.name} · ${p.typeName}` : p.typeName;
        const tw = ctx.measureText(label).width + 8 * dpr;
        const th = big ? 16 * dpr : 13 * dpr;
        ctx.fillStyle = "rgba(13,11,20,0.82)";
        ctx.fillRect(lx - tw / 2, ly - th + 3 * dpr, tw, th);
        ctx.fillStyle = p.partyColor;
        ctx.fillRect(lx - tw / 2, ly + 3 * dpr, tw, 2 * dpr);
        ctx.fillStyle = "#f4eedc";
        ctx.fillText(label, lx, ly);
        if (danger) {
          const pulse = 0.5 + 0.5 * Math.sin(time / 180);
          ctx.globalAlpha = 0.6 + 0.4 * pulse;
          ctx.fillStyle = "#ff3a3a";
          ctx.beginPath();
          ctx.arc(lx + tw / 2 + 7 * dpr, ly - 4 * dpr, 6 * dpr, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fff";
          ctx.fillText("!", lx + tw / 2 + 7 * dpr, ly);
          ctx.globalAlpha = 1;
        }
      }
      if (p.festival) {
        // Election season: little gold sparks over the capital.
        ctx.fillStyle = "#f2c94c";
        for (let i = 0; i < 6; i++) {
          const a = time / 400 + i * 1.05;
          ctx.globalAlpha = 0.5 + 0.5 * Math.sin(time / 120 + i);
          ctx.fillRect(cx + Math.cos(a) * r0 * 1.8, cy + Math.sin(a) * r0 * 1.2 - r0, 2 * dpr, 2 * dpr);
        }
      }
    }
    ctx.restore();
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
  drawLabels(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, zoom: number, dpr: number, vw: number, vh: number, time = 0) {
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
      // Just below the town's southern edge (the plan's vertical radius), or under the icon.
      sy += near ? (TIER_R[Math.max(1, Math.min(5, c.tier))] * 0.9 + 6) * z : 4 * dpr;
      const text = c.name;
      const tw = ctx.measureText(text).width;
      const [b1, b2] = PEOPLES[c.ruler].palette.banner;
      const pad = 3 * dpr;
      const bw = tw + pad * 2 + fs;
      const bx = Math.round(sx - bw / 2);
      const bh = Math.round(fs + pad * 1.4);
      // Ribbon: dark band with notched ends in the ruler's colour.
      ctx.fillStyle = "rgba(16,12,24,0.82)";
      ctx.fillRect(bx, Math.round(sy), Math.round(bw), bh);
      ctx.fillStyle = b1;
      ctx.fillRect(bx, Math.round(sy + bh - dpr), Math.round(bw), Math.max(1, Math.round(dpr)));
      const notch = Math.round(bh / 2);
      for (const [ex, dirn] of [[bx, -1], [bx + bw, 1]] as const) {
        ctx.beginPath();
        ctx.moveTo(ex, sy);
        ctx.lineTo(ex + dirn * notch, sy);
        ctx.lineTo(ex + dirn * notch * 0.45, sy + bh / 2);
        ctx.lineTo(ex + dirn * notch, sy + bh);
        ctx.lineTo(ex, sy + bh);
        ctx.closePath();
        ctx.fillStyle = "rgba(16,12,24,0.82)";
        ctx.fill();
      }
      // The people's flag on a little pole, waving.
      const fx = bx + pad;
      const fy = Math.round(sy + pad * 0.5);
      const cw = Math.max(1, Math.round(fs / 6));
      ctx.fillStyle = "#c8b48a";
      ctx.fillRect(fx, fy - Math.round(dpr * 2), Math.max(1, Math.round(dpr)), Math.round(fs + dpr * 2));
      for (let i = 0; i < 5; i++) {
        const wy = Math.round(Math.sin(time / 260 - i * 0.9 + c.id) * dpr * (i > 0 ? 1 : 0));
        ctx.fillStyle = b1;
        ctx.fillRect(fx + Math.round(dpr) + i * cw, fy + wy, cw, Math.round(fs * 0.35));
        ctx.fillStyle = b2;
        ctx.fillRect(fx + Math.round(dpr) + i * cw, fy + wy + Math.round(fs * 0.35), cw, Math.round(fs * 0.25));
      }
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

/**
 * The Gloamkin watchtower turrets on the ring around their towns (same spots the sim shoots
 * from): a slim black tower, a lantern room with a red lens that blinks, and a slowly sweeping
 * searchlight.
 */
function drawTurrets(ctx: CanvasRenderingContext2D, c: { id: number; x: number; y: number; tier: number }, ox: number, oy: number, z: number, time: number) {
  const n = turretCount(c.tier);
  const p = z;
  for (let k = 0; k < n; k++) {
    const [tx, ty] = turretXY(c.x, c.y, c.tier, c.id, k);
    const bx = Math.round(ox + tx * TILE_PX * z);
    const by = Math.round(oy + ty * TILE_PX * z);
    // Searchlight: a faint red wedge that sweeps.
    const a = time / 1400 + k * 1.7 + c.id;
    ctx.fillStyle = "rgba(255,40,64,0.10)";
    ctx.beginPath();
    ctx.moveTo(bx, by - 9 * p);
    ctx.lineTo(bx + Math.cos(a - 0.22) * 26 * p, by - 9 * p + Math.sin(a - 0.22) * 18 * p + 9 * p);
    ctx.lineTo(bx + Math.cos(a + 0.22) * 26 * p, by - 9 * p + Math.sin(a + 0.22) * 18 * p + 9 * p);
    ctx.closePath();
    ctx.fill();
    // Shadow, shaft, lantern room, cap.
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(bx - 2 * p, by, 5 * p, p);
    ctx.fillStyle = "#0d0b14";
    ctx.fillRect(bx - 2 * p, by - 8 * p, 5 * p, 9 * p);
    ctx.fillStyle = "#2c2a38";
    ctx.fillRect(bx - p, by - 7 * p, 2 * p, 7 * p);
    ctx.fillStyle = "#46425a";
    ctx.fillRect(bx - 3 * p, by - 11 * p, 7 * p, 3 * p);
    ctx.fillStyle = "#3a2458";
    ctx.fillRect(bx - 2 * p, by - 13 * p, 5 * p, 2 * p);
    ctx.fillRect(bx, by - 14 * p, p, p);
    const on = ((time / 400 + k * 0.6) % 3) < 2.4;
    ctx.fillStyle = on ? "#ff2040" : "#7a1f2b";
    ctx.fillRect(bx, by - 10 * p, p, p);
    if (on) {
      ctx.fillStyle = "rgba(255,32,64,0.35)";
      ctx.fillRect(bx - p, by - 11 * p, 3 * p, 3 * p);
    }
  }
}
