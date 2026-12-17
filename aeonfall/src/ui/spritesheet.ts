/**
 * Scale sheet (debug, ?sprites=1|gray): every world sprite on one logical pixel grid, magnified
 * by a whole number, next to the tile grid and houses for scale. World citizens (4×6) per people
 * (walk, armed) beside a house, the 8×12 portrait citizens, then every animal (walk, idle, asleep).
 */
import { ANIMAL } from "../content/animals";
import { PEOPLES } from "../content/peoples";
import { houseArt } from "../render/citygen";
import { citizenCanvas, citizenStyle } from "../render/citizenArt";
import { FOLK_FEET, FOLK_H, FOLK_W, F_SWING, folkFrame } from "../render/folkart";
import { Tool } from "../content/folklook";
import { microFrame } from "../render/microart";

export function showSpriteSheet(gray = false) {
  const S = 6; // device px per logical px
  const W = 300;
  const H = 150;
  const c = document.createElement("canvas");
  c.width = W * S;
  c.height = H * S;
  c.style.width = `${W * S}px`;
  document.body.innerHTML = "";
  document.body.style.background = "#222";
  document.body.style.margin = "0";
  document.body.appendChild(c);
  const big = c.getContext("2d")!;
  // Draw at 1:1 into a small buffer, then scale up by a whole number (exactly as the game does).
  const buf = document.createElement("canvas");
  buf.width = W;
  buf.height = H;
  const ctx = buf.getContext("2d")!;
  ctx.fillStyle = "#6a9f4e";
  ctx.fillRect(0, 0, W, H);
  // Tile grid (4 px) as faint dots.
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  for (let y = 0; y < H; y += 4) for (let x = 0; x < W; x += 4) ctx.fillRect(x, y, 1, 1);
  const put = (px: Uint32Array, w: number, h: number, x: number, y: number) => {
    const img = ctx.createImageData(w, h);
    new Uint32Array(img.data.buffer).set(px);
    const t = document.createElement("canvas");
    t.width = w;
    t.height = h;
    t.getContext("2d")!.putImageData(img, 0, 0);
    ctx.drawImage(t, x, y);
  };
  // Row 1: world people (8×10) beside a house of their people, feet on the same ground row:
  // standing, walking with an axe, swinging a pick, a soldier with a spear.
  const base = 30;
  let x = 4;
  PEOPLES.forEach((p, i) => {
    for (const [f, o] of [[0, { look: i * 13 }], [1, { look: i * 7 + 21, tool: Tool.Axe }], [F_SWING, { look: i * 5 + 40, tool: Tool.Pick }], [0, { look: i * 3, tool: Tool.Spear, helm: true }]] as const) {
      put(folkFrame(i, f, o), FOLK_W, FOLK_H, x, base - FOLK_FEET);
      x += FOLK_W - 2;
    }
    const hs = houseArt(p.cityStyle, 2, i + 1);
    put(hs.px, hs.w, hs.h, x, base - (hs.h - 3));
    x += hs.w + 4;
  });
  // Row 2: the 8×12 portrait citizens (Codex, inspect panel): walk, walk, armed.
  x = 4;
  PEOPLES.forEach((p) => {
    for (const [f, armed] of [[0, false], [1, false], [0, true]] as const) {
      const c = citizenCanvas(`${p.key}${armed ? "+armed" : ""}`, citizenStyle(p.key, armed), f, false);
      ctx.drawImage(c, x, 50 - (c.height - 2));
      x += c.width + 1;
    }
    x += 6;
  });
  // Animals: walk 0, walk 1, idle, asleep.
  x = 4;
  let y = 56;
  let rowH = 0;
  ANIMAL.forEach((a, sp) => {
    if (!a) return;
    const frames = [0, 1, 4, 5].map((f) => microFrame(sp, 0, f));
    const w = frames.reduce((s, f) => s + f.w + 1, 0) + 4;
    if (x + w > W) { x = 4; y += rowH + 3; rowH = 0; }
    for (const f of frames) {
      put(f.data, f.w, f.h, x, y);
      x += f.w + 1;
      rowH = Math.max(rowH, f.h);
    }
    x += 5;
  });
  big.imageSmoothingEnabled = false;
  if (gray) big.filter = "grayscale(1)";
  big.drawImage(buf, 0, 0, W * S, H * S);
  document.title = "sprites ready";
}
