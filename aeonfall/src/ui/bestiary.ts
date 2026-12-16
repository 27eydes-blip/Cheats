/**
 * Debug page (?bestiary=1 / ?bestiary=gray): every species with its class icon, three colour
 * variants (the last is rare), the 4-frame walk, idle and sleep frames, the winter coat, and a
 * one-line summary. Used for the visual review (docs/screenshots/bestiary*.png).
 */
import { ANIMAL_CLASSES, ANIMAL_LIST, type AnimalDef } from "../content/animals";
import { animalFrame, F_IDLE, F_SLEEP } from "../render/animalart";
import { iconURL } from "./dom";

const S = 4;
const BG: Record<string, string> = {
  land: "#5cb43c", air: "#8ab8e8", water: "#3c8fd0", sea: "#1d4a9a", deep: "#14275e", shore: "#4a9cd8",
};
const HAB_BG: Record<string, string> = { desert: "#e3b86a", sand: "#e9d39a", savanna: "#b9b452", tundra: "#a8b8a8", snow: "#e8f0f8", ash: "#4a4448", taiga: "#3f7a5a", autumn: "#c98a3a", mountain: "#6a6470", hills: "#8a7a5a", jungle: "#2f8a3a", swamp: "#4f6b4a" };

function frameCanvas(sp: number, v: number, f: number, winter = false): HTMLCanvasElement {
  const fr = animalFrame(sp, v, f, winter);
  const c = document.createElement("canvas");
  c.width = fr.w;
  c.height = fr.h;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(fr.w, fr.h);
  new Uint32Array(img.data.buffer).set(fr.data);
  ctx.putImageData(img, 0, 0);
  const big = document.createElement("canvas");
  big.width = fr.w * S;
  big.height = fr.h * S;
  const b = big.getContext("2d")!;
  b.imageSmoothingEnabled = false;
  b.drawImage(c, 0, 0, big.width, big.height);
  big.style.imageRendering = "pixelated";
  return big;
}

function card(a: AnimalDef): HTMLElement {
  const el = document.createElement("div");
  const ground = a.move === "land" || a.move === "shore" ? HAB_BG[a.habitat[0]] ?? BG.land : BG[a.move];
  el.style.cssText = `background:${ground};border:3px solid #0d0b14;padding:6px;display:flex;flex-direction:column;gap:4px;box-shadow:inset 0 0 0 2px #ffffff22`;
  const head = document.createElement("div");
  head.style.cssText = "display:flex;align-items:center;gap:6px;background:#0d0b14cc;padding:3px 6px";
  const ic = document.createElement("img");
  ic.src = iconURL(`cls_${a.cls}`);
  ic.style.cssText = "width:16px;height:16px;image-rendering:pixelated";
  const cls = ANIMAL_CLASSES[a.cls];
  head.append(ic);
  head.insertAdjacentHTML("beforeend", `<b style="color:${cls.color}">${a.name}</b><span style="opacity:.75;font-size:11px">${cls.name} · ${a.size}</span>`);
  el.append(head);
  const row = (label: string, ...cs: HTMLCanvasElement[]) => {
    const r = document.createElement("div");
    r.style.cssText = "display:flex;align-items:flex-end;gap:6px;flex-wrap:wrap;min-height:30px";
    const l = document.createElement("span");
    l.textContent = label;
    l.style.cssText = "font-size:10px;background:#0d0b14aa;padding:1px 3px;width:44px";
    r.append(l, ...cs);
    el.append(r);
  };
  row("variants", ...a.variants.map((_, v) => frameCanvas(a.id, v, F_IDLE)));
  el.lastElementChild!.insertAdjacentHTML("beforeend", `<span style="font-size:10px;background:#0d0b14aa;padding:1px 3px">${a.variants.map((v) => v.name + (v.rare ? "★" : "")).join(" · ")}</span>`);
  row("walk", ...[0, 1, 2, 3].map((f) => frameCanvas(a.id, 0, f)));
  const extra = [frameCanvas(a.id, 0, F_SLEEP)];
  if (a.winter === "coat") extra.push(frameCanvas(a.id, 0, F_IDLE, true));
  row(a.winter === "coat" ? "sleep · winter" : "sleep", ...extra);
  const info = document.createElement("div");
  info.style.cssText = "font-size:10px;background:#0d0b14cc;padding:3px 5px;line-height:1.35";
  const prey = a.prey?.length ? ` · hunts ${a.prey.join(", ")}` : "";
  info.textContent = `${a.diet} · ${a.group.kind} ${a.group.min}–${a.group.max} · ${a.active} · winter: ${a.winter}${prey}`;
  el.append(info);
  return el;
}

export function showBestiary(gray: boolean): void {
  document.body.innerHTML = "";
  document.body.style.cssText = "margin:0;background:#120e1a;color:#f4f0e6;font:13px monospace;";
  const root = document.createElement("div");
  root.id = "sheet";
  root.style.cssText = `display:inline-block;padding:14px;${gray ? "filter:grayscale(1);" : ""}`;
  document.body.append(root);
  root.insertAdjacentHTML("beforeend", `<div style="font-size:16px;margin-bottom:10px">AEONFALL bestiary — ${ANIMAL_LIST.length} species · variants (★ rare), 4-frame walk, sleep, winter coat${gray ? " — grayscale" : ""}</div>`);
  const legend = document.createElement("div");
  legend.style.cssText = "display:flex;gap:14px;margin-bottom:10px";
  for (const [k, c] of Object.entries(ANIMAL_CLASSES)) legend.insertAdjacentHTML("beforeend", `<span><img src="${iconURL(`cls_${k}`)}" style="width:16px;image-rendering:pixelated;vertical-align:middle"> <span style="color:${c.color}">${c.name}</span></span>`);
  root.append(legend);
  const grid = document.createElement("div");
  grid.style.cssText = "display:grid;grid-template-columns:repeat(4, 330px);gap:8px";
  const order = ["herbivore", "predator", "bird", "fish", "insect", "livestock", "fantasy"];
  for (const a of ANIMAL_LIST.slice().sort((x, y) => order.indexOf(x.cls) - order.indexOf(y.cls) || x.id - y.id)) grid.append(card(a));
  root.append(grid);
}
