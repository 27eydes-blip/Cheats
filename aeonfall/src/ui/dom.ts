import { citizenCanvas, citizenStyle, STYLES } from "../render/citizenArt";
import { ICONS } from "../render/icons";
import { bakeURL } from "../render/pixelart";
import { ANIMAL_BY_KEY } from "../content/animals";
import { animalFrame, F_IDLE } from "../render/animalart";

/** An animal's idle frame, centred in a square and scaled ×3 (×4 for small ones). */
export function animalIconURL(sp: number, silhouette: boolean, variant = 0): string {
  const f = animalFrame(sp, variant, F_IDLE);
  const side = Math.max(f.w, f.h);
  const scale = side <= 9 ? 4 : side <= 13 ? 3 : 2;
  const c = document.createElement("canvas");
  c.width = c.height = side * scale;
  const ctx = c.getContext("2d")!;
  const tmp = document.createElement("canvas");
  tmp.width = f.w;
  tmp.height = f.h;
  const t = tmp.getContext("2d")!;
  const img = t.createImageData(f.w, f.h);
  const px = new Uint32Array(img.data.buffer);
  for (let i = 0; i < px.length; i++) px[i] = silhouette && f.data[i] >>> 24 ? 0xff3a3350 : f.data[i];
  t.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, Math.floor((side - f.w) / 2) * scale, (side - f.h) * scale, f.w * scale, f.h * scale);
  return c.toDataURL();
}

type Attrs = Record<string, string | number | boolean | ((ev: Event) => void) | undefined>;

/** Minimal hyperscript helper. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c != null) el.append(c);
  return el;
}

const iconCache = new Map<string, string>();
/** Portrait of a people: the 8×12 citizen sprite (citizenArt.ts), magnified ×4 with hard pixels. */
function citizenIconURL(people: string, silhouette: boolean): string {
  const src = citizenCanvas(people, citizenStyle(people), 0, false);
  const c = document.createElement("canvas");
  c.width = src.width * 4;
  c.height = src.height * 4;
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  g.drawImage(src, 0, 0, c.width, c.height);
  if (silhouette) {
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#1a1424";
    g.fillRect(0, 0, c.width, c.height);
  }
  return c.toDataURL();
}

export function iconURL(name: string, silhouette = false): string {
  const key = `${name}:${silhouette}`;
  let url = iconCache.get(key);
  if (!url) {
    const an = ANIMAL_BY_KEY.get(name);
    const people = name.startsWith("folk_") ? name.slice(5) : "";
    url = an ? animalIconURL(an.id, silhouette)
      : people && STYLES[people] ? citizenIconURL(people, silhouette)
      : bakeURL(ICONS[name] ?? ICONS.mystery, 4, silhouette);
    iconCache.set(key, url);
  }
  return url;
}

export function icon(name: string, cls = "icon", silhouette = false): HTMLImageElement {
  return h("img", { class: cls, src: iconURL(name, silhouette), alt: "", draggable: "false" });
}

let toastHost: HTMLElement | null = null;
export function toast(text: string, kind: "" | "good" | "gold" = "", ms = 2200): void {
  if (!toastHost) {
    toastHost = h("div", { class: "toasts", "aria-live": "polite" });
    document.body.append(toastHost);
  }
  const host = toastHost;
  // Collapse duplicates so spamming a locked power doesn't stack toasts.
  for (const el of Array.from(host.children)) if (el.textContent === text) el.remove();
  const el = h("div", { class: `toast px-panel ${kind}` }, text);
  host.append(el);
  while (host.children.length > 3) host.firstElementChild?.remove();
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 400);
  }, ms);
}
