/* Tiny DOM helpers. Everything is built with createElement and textContent: data from the
   server or the content files is never parsed as HTML, so nothing can inject markup. */
export function h(tag, attrs = null, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "dataset") Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const clear = (el) => {
  while (el.firstChild) el.firstChild.remove();
  return el;
};

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Animated number: counts up from 0, unless the person prefers reduced motion. */
export function countUp(value, { suffix = "" } = {}) {
  const el = h("span", { class: "count" }, `${value}${suffix}`);
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || reducedMotion()) return el;
  const start = performance.now();
  const dur = Math.min(900, 300 + n * 40);
  const tick = (t) => {
    const p = Math.min(1, (t - start) / dur);
    el.textContent = `${Math.round(n * (1 - (1 - p) ** 3))}${suffix}`;
    if (p < 1) requestAnimationFrame(tick);
  };
  el.textContent = `0${suffix}`;
  requestAnimationFrame(tick);
  return el;
}

export function dot(kind, label) {
  return h("span", { class: `dot dot-${kind}${kind === "ok" && label === "live" ? " dot-live" : ""}`, "aria-hidden": "true" });
}

/* A status dot with its words (colour is never the only signal). */
export function status(kind, words) {
  return h("span", { class: "status" }, dot(kind), words);
}

export function when(ts) {
  if (!ts) return "—";
  const d = typeof ts === "number" ? new Date(ts) : new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} d ago`;
  return d.toISOString().slice(0, 10);
}

export function pageHead({ eyebrow, title, lede, actions }) {
  return h("header", { class: "page-head" },
    h("div", null,
      eyebrow ? h("p", { class: "eyebrow" }, eyebrow) : null,
      h("h1", { tabindex: "-1", id: "page-title" }, title),
      lede ? h("p", { class: "lede" }, lede) : null),
    actions ? h("div", { class: "page-actions" }, actions) : null);
}

export function section(title, ...children) {
  const id = `s-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return h("section", { class: "section", "aria-labelledby": id }, h("h2", { id }, title), ...children);
}

export function notice(kind, strong, text) {
  return h("div", { class: `notice notice-${kind}`, role: kind === "bad" ? "alert" : null }, dot(kind === "info" ? "off" : kind), h("div", null, strong ? h("strong", null, strong, " ") : null, text));
}

/* Toasts live in one polite live region that exists from the start, so screen readers announce
   them. kind: "ok" (default), "bad" or "info". Each disappears after a few seconds. */
let toastRegion = null;
export function toast(message, kind = null) {
  const k = kind || (/^(couldn't|can't|only admins|too many|something went wrong|please)/i.test(String(message)) ? "bad" : "ok");
  if (!toastRegion || !toastRegion.isConnected) {
    toastRegion = h("div", { class: "toasts", role: "status", "aria-live": "polite" });
    document.body.append(toastRegion);
  }
  const t = h("div", { class: `toast toast-${k}` }, dot(k === "info" ? "off" : k), h("span", null, message));
  toastRegion.append(t);
  while (toastRegion.children.length > 3) toastRegion.firstChild.remove();
  setTimeout(() => {
    t.classList.add("toast-out");
    setTimeout(() => t.remove(), reducedMotion() ? 0 : 200);
  }, 4200);
}

/* Empty state: says what's missing and what to do next. */
export function empty(title, text, action = null) {
  return h("div", { class: "empty-state" }, h("span", { class: "empty-mark", "aria-hidden": "true" }), h("p", { class: "strong-line" }, title), text ? h("p", { class: "small muted" }, text) : null, action);
}

/* Soft hover lighting: cards follow the pointer (CSSOM custom properties, CSP-safe). */
export function lightCards(root) {
  if (reducedMotion()) return;
  root.addEventListener("pointermove", (e) => {
    const card = e.target.closest?.(".card");
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${e.clientX - r.left}px`);
    card.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
}

/* Small stroke icons, drawn with DOM calls (no inline SVG markup). */
const ICONS = {
  search: [["circle", { cx: 7, cy: 7, r: 5 }], ["path", { d: "M11 11l3.5 3.5" }]],
  menu: [["path", { d: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11" }]],
  moon: [["path", { d: "M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1z" }]],
  sun: [["circle", { cx: 8, cy: 8, r: 3 }], ["path", { d: "M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" }]],
};
export function icon(name) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const [tag, attrs] of ICONS[name] || []) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.append(el);
  }
  return svg;
}
