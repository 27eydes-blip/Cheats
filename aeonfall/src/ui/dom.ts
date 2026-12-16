import { ICONS } from "../render/icons";
import { bakeURL } from "../render/pixelart";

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
export function iconURL(name: string, silhouette = false): string {
  const key = `${name}:${silhouette}`;
  let url = iconCache.get(key);
  if (!url) {
    url = bakeURL(ICONS[name] ?? ICONS.mystery, 4, silhouette);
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
