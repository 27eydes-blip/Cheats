/**
 * City showcase pages (debug, used for docs/screenshots/cities/):
 *  - ?styles=1|gray   every style at tiers 1, 3, 5 by day, night and winter, plus old/ruined towns and the far icon.
 *  - ?dunes=1|gray    the Dunewalker oasis-republic: all tiers by day, dusk, night, dust storm and festival.
 *  - ?lod=1           the three zoom levels (icon, cluster, buildings) for each style.
 * Cells are drawn with the same art (citygen) and live layer (citylife) as the game.
 */
import { PEOPLES, type CityStyle } from "../content/peoples";
import { CITY_ICONS, type CityArt, cityArt, ruinArt } from "../render/citygen";
import { drawCityLights, drawDust, drawLife } from "../render/citylife";
import { PAL } from "../render/palette";

const BG: Record<string, [string, string, string]> = {
  stonekin: ["#7f8a4e", "#6f7a44", "#8e9a58"],
  tidewrights: ["#d9c48a", "#3c8fd0", "#cbb67c"],
  greenfolk: ["#4ea333", "#3f8f2a", "#5cb43c"],
  dunewalkers: ["#e3b86a", "#d4a85c", "#ecc67c"],
  ashborn: ["#4a4448", "#3c3840", "#565058"],
  gloamkin: ["#2e2a38", "#24202c", "#3a3446"],
  mirefolk: ["#5a6a3a", "#4a7a6a", "#6a7a44"],
  gildborn: ["#e8d8b0", "#d8c490", "#f4e8c8"],
  lumenari: ["#6a7a5a", "#5a6a4a", "#7a8a6a"],
  saltreavers: ["#8a8a7a", "#3c6f9a", "#9a9a88"],
  cloudsworn: ["#c8ccd8", "#b8bcc8", "#dcdee8"],
  vorsk: ["#dce4ee", "#c8d2de", "#eef2f8"],
  xyl: ["#2a4a3e", "#1e3a30", "#3a5e4e"],
  coreborn: ["#c8d4e0", "#b0bccc", "#dce6f0"],
};
const WINTER_BG: [string, string, string] = ["#e8eef8", "#cdd8ec", "#f4f8ff"];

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

interface Cond {
  season: number;
  darkness: number;
  wash?: string;
  festival?: string[] | null;
  dust?: number;
  ruin?: "old" | "burned" | "overgrown";
}

const DAY: Cond = { season: 1, darkness: 0 };
const NIGHT: Cond = { season: 1, darkness: 0.95, wash: "rgba(10,16,52,0.6)" };
const WINTER: Cond = { season: 3, darkness: 0 };
const DUSK: Cond = { season: 1, darkness: 0.35, wash: "rgba(214,96,64,0.26)" };

/** Terrain-like ground behind a cell (pixel noise; a coast for the Tidewrights). */
function ground(ctx: CanvasRenderingContext2D, style: string, w: number, h: number, s: number, winter: boolean, waterX: number) {
  const [b0, b1, b2] = winter && style !== "dunewalkers" && style !== "ashborn" ? WINTER_BG : BG[style];
  ctx.fillStyle = b0;
  ctx.fillRect(0, 0, w, h);
  let r = style.length * 977 + w;
  for (let k = 0; k < (w * h) / (s * s * 6); k++) {
    r = (r * 1103515245 + 12345) >>> 0;
    const x = r % w;
    r = (r * 1103515245 + 12345) >>> 0;
    const y = r % h;
    ctx.fillStyle = k & 1 ? b1 : b2;
    ctx.fillRect(x - (x % s), y - (y % s), s, s);
  }
  if (style === "tidewrights") {
    ctx.fillStyle = winter ? "#5a8ec0" : "#3c8fd0";
    ctx.fillRect(waterX, 0, w, h);
    ctx.fillStyle = winter ? "#8ab0d8" : "#5aa8e0";
    for (let y = s * 3; y < h; y += s * 7) ctx.fillRect(waterX + ((y * 7) % (w - waterX)) * 0.6, y, s * 3, s);
    ctx.fillStyle = winter ? "#e8eef8" : "#e9d39a";
    ctx.fillRect(waterX - s * 2, 0, s * 2, h);
  }
}

function scene(style: CityStyle, tier: number, c: Cond, w: number, h: number, s0: number, banner: [string, string], seed = 1): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const art = c.ruin === "burned" ? ruinArt(style, tier, seed, true, 0.05) : c.ruin === "overgrown" ? ruinArt(style, tier, seed, false, 0.9)
    : cityArt(style, tier, seed, 0, { season: c.season, wear: c.ruin === "old" ? 2 : 0 });
  let s = s0;
  if (s <= 0) s = Math.max(1, Math.floor(Math.min((w - 16) / art.w, (h - 16) / art.h) * 4) / 4);
  const bx = Math.round(w / 2 - (art.w * s) / 2);

  const waterX = style === "tidewrights" ? Math.round(bx + (art.ax + TIDE_SHORE[tier]) * s) : w;
  ground(ctx, style, w, h, s, c.season === 3, waterX);
  const by = Math.round(h / 2 - (art.h * s) / 2);
  ctx.drawImage(artCanvas(art), bx, by, art.w * s, art.h * s);
  const time = 2600 + tier * 777;
  const life = { time, darkness: c.darkness, season: c.season, banner, festival: c.festival ?? null, dust: c.dust ?? 0, desert: style === "dunewalkers", seed };
  drawLife(ctx, art, bx, by, s, life);
  if (c.dust) drawDust(ctx, art, bx, by, s, c.dust, time);
  if (c.wash) {
    ctx.fillStyle = c.wash;
    ctx.fillRect(0, 0, w, h);
  }
  if (c.darkness > 0.15) {
    ctx.globalCompositeOperation = "lighter";
    drawCityLights(ctx, art, bx, by, s, c.darkness, time, seed, c.festival ?? null);
    ctx.globalCompositeOperation = "source-over";
  }
  return cv;
}
/** Where the shore is relative to the centre (sprite px), so the harbour reaches open water. */
const TIDE_SHORE = [0, 6, 8, 10, 13, 16];

function icon(style: CityStyle, banner: [string, string], w: number, h: number): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d")!;
  ground(ctx, style, w, h, 4, false, w);
  const rows = CITY_ICONS[style];
  const s = 6;
  const ox = Math.round(w / 2 - (rows[0].length * s) / 2);
  const oy = Math.round(h / 2 - (rows.length * s) / 2);
  ctx.fillStyle = "#f4f0e6";
  for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) if (rows[y][x] !== ".") ctx.fillRect(ox + (x - 1) * s, oy + (y - 1) * s, s * 3, s * 3);
  for (let y = 0; y < rows.length; y++)
    for (let x = 0; x < rows[y].length; x++) {
      const ch = rows[y][x];
      if (ch === ".") continue;
      ctx.fillStyle = ch === "B" ? banner[0] : ch === "b" ? banner[1] : ch === "w" ? PAL.w : PAL.k;
      ctx.fillRect(ox + x * s, oy + y * s, s, s);
    }
  return cv;
}

function page(title: string, gray: boolean, cols: string): HTMLElement {
  document.body.innerHTML = "";
  document.body.style.cssText = "margin:0;background:#120e1a;color:#f4f0e6;font:13px monospace;";
  const root = document.createElement("div");
  root.id = "sheet";
  root.style.cssText = `display:inline-block;padding:14px;${gray ? "filter:grayscale(1);" : ""}`;
  document.body.append(root);
  const head = document.createElement("div");
  head.textContent = title + (gray ? " (grayscale)" : "");
  head.style.cssText = "margin-bottom:10px;font-size:16px;font-weight:bold";
  root.append(head);
  const grid = document.createElement("div");
  grid.style.cssText = `display:grid;grid-template-columns:${cols};gap:6px;align-items:center`;
  root.append(grid);
  return grid;
}
const label = (grid: HTMLElement, html: string) => {
  const d = document.createElement("div");
  d.innerHTML = html;
  grid.append(d);
};

export function showStyleSheet(gray: boolean): void {
  const W = 230;
  const H = 210;
  const grid = page("AEONFALL cities: five styles, tiers 1 / 3 / 5, by day, night and winter", gray, `110px repeat(9, ${W}px)`);
  label(grid, "");
  for (const t of [1, 3, 5]) for (const c of ["day", "night", "winter"]) label(grid, `Tier ${t} · ${c}`);
  for (const p of PEOPLES) {
    label(grid, `<b>${p.name}</b><br><span style="opacity:.7">${p.cityStyle}</span>`);
    for (const t of [1, 3, 5])
      for (const c of [DAY, NIGHT, WINTER]) grid.append(scene(p.cityStyle, t, c, W, H, 0, p.palette.banner));
  }
  // Age and ruin, plus the far-zoom icon.
  label(grid, "");
  for (const l of ["Tier 4 · new", "Tier 4 · old (wear)", "Ruin · burned", "Ruin · overgrown", "Far-zoom icon"]) label(grid, l);
  for (let k = 0; k < 4; k++) label(grid, "");
  for (const p of PEOPLES) {
    label(grid, `<b>${p.name}</b>`);
    grid.append(scene(p.cityStyle, 4, DAY, W, H, 0, p.palette.banner));
    grid.append(scene(p.cityStyle, 4, { ...DAY, ruin: "old" }, W, H, 0, p.palette.banner));
    grid.append(scene(p.cityStyle, 4, { ...DAY, ruin: "burned" }, W, H, 0, p.palette.banner));
    grid.append(scene(p.cityStyle, 4, { ...DAY, season: 0, ruin: "overgrown" }, W, H, 0, p.palette.banner));
    grid.append(icon(p.cityStyle, p.palette.banner, W, H));
    for (let k = 0; k < 4; k++) label(grid, "");
  }
}

/** The Dunewalker oasis-republic: every tier in five moods. */
export function showDunesSheet(gray: boolean): void {
  const W = 330;
  const H = 300;
  const dunes = PEOPLES.find((p) => p.cityStyle === "dunewalkers")!;
  const grid = page("Dunewalkers: the oasis republic, tiers 1 to 5", gray, `120px repeat(5, ${W}px)`);
  label(grid, "");
  for (const l of ["Day", "Dusk", "Night", "Dust storm", "Election festival (night)"]) label(grid, l);
  const names = ["", "Tents", "Mud brick", "Sandstone", "Domes", "Capital"];
  const fest = ["#2a9d8f", "#e9c46a", "#e76f51", "#f4ecd8"];
  for (let t = 1; t <= 5; t++) {
    label(grid, `<b>Tier ${t}</b><br>${names[t]}`);
    grid.append(scene("dunewalkers", t, DAY, W, H, 0, dunes.palette.banner));
    grid.append(scene("dunewalkers", t, DUSK, W, H, 0, dunes.palette.banner));
    grid.append(scene("dunewalkers", t, NIGHT, W, H, 0, dunes.palette.banner));
    grid.append(scene("dunewalkers", t, { season: 1, darkness: 0.1, dust: 1, wash: "rgba(140,90,40,0.18)" }, W, H, 0, dunes.palette.banner));
    grid.append(scene("dunewalkers", t, { ...NIGHT, darkness: 0.8, wash: "rgba(10,16,52,0.5)", festival: fest }, W, H, 0, dunes.palette.banner));
  }
  label(grid, "<b>Spring</b><br>blooming oasis");
  for (const t of [2, 3, 4, 5]) grid.append(scene("dunewalkers", t, { season: 0, darkness: 0 }, W, H, 0, dunes.palette.banner));
  grid.append(icon("dunewalkers", dunes.palette.banner, W, H));
}

/** The three zoom levels per style. */
export function showLodSheet(): void {
  const grid = page("Zoom levels: icon, cluster, buildings", false, "110px repeat(3, 230px)");
  label(grid, "");
  for (const l of ["Far: icon", "Mid: cluster", "Near: buildings"]) label(grid, l);
  for (const p of PEOPLES) {
    label(grid, `<b>${p.name}</b>`);
    grid.append(icon(p.cityStyle, p.palette.banner, 230, 180));
    const cv = document.createElement("canvas");
    cv.width = 230;
    cv.height = 180;
    const ctx = cv.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ground(ctx, p.cityStyle, 230, 180, 2, false, 230);
    const a = cityArt(p.cityStyle, 4, 1, 0, { lod: true });
    ctx.drawImage(artCanvas(a), Math.round(115 - a.ax * 1.2), Math.round(110 - a.ay * 1.2), a.w * 1.2, a.h * 1.2);
    grid.append(cv);
    grid.append(scene(p.cityStyle, 4, DAY, 230, 180, 0, p.palette.banner));
  }
}
