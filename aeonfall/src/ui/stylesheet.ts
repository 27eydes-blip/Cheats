/**
 * Debug page (?styles=1): every city style at tiers 1, 3 and 5 plus the far-zoom icons, in colour
 * and in grayscale. Used for the visual review of city styles (docs/screenshots/city-styles/).
 */
import { PEOPLES } from "../content/peoples";
import { CITY_ICONS, type CityArt, cityArt } from "../render/citygen";
import { PAL } from "../render/palette";

const SCALE = 4;
const BG: Record<string, [string, string]> = {
  stonekin: ["#8a7a5a", "#7a6a4e"],
  tidewrights: ["#e9d39a", "#3c8fd0"],
  greenfolk: ["#5cb43c", "#4ea333"],
  dunewalkers: ["#e3b86a", "#d4a85c"],
  ashborn: ["#4a4448", "#3c3840"],
};

function artCanvas(a: CityArt): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = a.w;
  c.height = a.h;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(a.w, a.h);
  new Uint32Array(img.data.buffer).set(a.px);
  ctx.putImageData(img, 0, 0);
  return c;
}

function cell(style: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const [b0, b1] = BG[style];
  ctx.fillStyle = b0;
  ctx.fillRect(0, 0, w, h);
  // Pixel noise so the ground reads as terrain.
  let s = style.length * 977;
  for (let k = 0; k < (w * h) / 60; k++) {
    s = (s * 1103515245 + 12345) >>> 0;
    const x = s % w;
    s = (s * 1103515245 + 12345) >>> 0;
    const y = s % h;
    ctx.fillStyle = b1;
    ctx.fillRect(x - (x % SCALE), y - (y % SCALE), SCALE, SCALE);
  }
  if (style === "tidewrights") {
    ctx.fillStyle = BG.tidewrights[1];
    ctx.fillRect(w * 0.45, 0, w, h);
    ctx.fillStyle = "#e9d39a";
    ctx.fillRect(w * 0.45 - SCALE * 2, 0, SCALE * 2, h);
  }
  draw(ctx, w, h);
  return c;
}

export function showStyleSheet(gray: boolean): void {
  document.body.innerHTML = "";
  document.body.style.cssText = "margin:0;background:#120e1a;color:#f4f0e6;font:14px monospace;";
  const root = document.createElement("div");
  root.id = "sheet";
  root.style.cssText = `display:inline-block;padding:16px;${gray ? "filter:grayscale(1);" : ""}`;
  document.body.append(root);
  const head = document.createElement("div");
  head.textContent = `AEONFALL city styles — tiers 1, 3, 5 (zoomed in) and far-zoom icons${gray ? " — grayscale" : ""}`;
  head.style.cssText = "margin-bottom:12px;font-size:16px";
  root.append(head);
  const grid = document.createElement("div");
  grid.style.cssText = "display:grid;grid-template-columns:140px repeat(3, 300px) 200px;gap:8px;align-items:center";
  root.append(grid);
  for (const label of ["", "Tier 1 · Hamlet", "Tier 3 · Town", "Tier 5 · Capital", "Far zoom"]) {
    const d = document.createElement("div");
    d.textContent = label;
    grid.append(d);
  }
  for (const p of PEOPLES) {
    const name = document.createElement("div");
    name.innerHTML = `<b>${p.name}</b><br><span style="opacity:.7">${p.cityStyle}</span>`;
    grid.append(name);
    for (const tier of [1, 3, 5]) {
      const art = cityArt(p.cityStyle, tier, 1, 0);
      const src = artCanvas(art);
      grid.append(cell(p.cityStyle, (ctx, w, h) => {
        const s = 3;
        const dx = p.cityStyle === "tidewrights" ? Math.round(w * 0.45 - art.ax * s) : Math.round(w / 2 - art.ax * s);
        ctx.drawImage(src, dx, Math.round(h * 0.66 - art.ay * s), art.w * s, art.h * s);
      }, 300, 300));
    }
    grid.append(cell(p.cityStyle, (ctx, w, h) => {
      const icon = CITY_ICONS[p.cityStyle];
      const s = 6;
      const ox = Math.round(w / 2 - (icon[0].length * s) / 2);
      const oy = Math.round(h / 2 - (icon.length * s) / 2 - 10);
      const [b1, b2] = p.palette.banner;
      // Outline first (1 icon px around the shape), so the icon reads on any ground.
      ctx.fillStyle = "#f4f0e6";
      for (let y = 0; y < icon.length; y++) {
        for (let x = 0; x < icon[y].length; x++) {
          if (icon[y][x] === ".") continue;
          ctx.fillRect(ox + (x - 1) * s, oy + (y - 1) * s, s * 3, s * 3);
        }
      }
      for (let y = 0; y < icon.length; y++) {
        for (let x = 0; x < icon[y].length; x++) {
          const ch = icon[y][x];
          if (ch === ".") continue;
          ctx.fillStyle = ch === "B" ? b1 : ch === "b" ? b2 : ch === "w" ? PAL.w : PAL.k;
          ctx.fillRect(ox + x * s, oy + y * s, s, s);
        }
      }
      ctx.fillStyle = "#f4f0e6";
      ctx.font = "bold 13px monospace";
      ctx.textAlign = "center";
      ctx.fillText(p.name, w / 2, h - 14);
    }, 200, 160));
  }
}
