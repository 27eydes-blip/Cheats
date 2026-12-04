/* Tiny DOM helpers. Everything from the server is inserted as text (textContent),
   never as HTML, so a lead named "<img onerror=...>" can only ever show as words. */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* el("p", { class: "x", text: "hi" }, child, ...). Attributes are set with setAttribute;
   "text" sets textContent; "on" adds listeners. No innerHTML anywhere. */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "text") node.textContent = String(v);
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c instanceof Node ? c : String(c));
  return node;
}

export function clear(node) {
  node.replaceChildren();
  return node;
}

let toastTimer;
export function toast(message) {
  const t = $("#toast");
  t.textContent = message;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 3500);
}

export function setStatus(node, message, kind = "") {
  node.textContent = message || "";
  node.className = `form-status ${kind}`.trim();
}

/* Shows server field errors next to their inputs (ids follow "<prefix>-<field>-err"). */
export function showFieldErrors(form, prefix, fields = {}) {
  for (const p of $$(".field-error", form)) p.textContent = "";
  for (const i of $$("[aria-invalid]", form)) i.removeAttribute("aria-invalid");
  let first = null;
  for (const [name, msg] of Object.entries(fields)) {
    const err = document.getElementById(`${prefix}-${name}-err`);
    if (err) err.textContent = msg;
    const input = form.elements.namedItem(name);
    if (input && typeof input.setAttribute === "function") {
      input.setAttribute("aria-invalid", "true");
      first ||= input;
    }
  }
  if (first && typeof first.focus === "function") first.focus();
}

export const fmtTime = (ms) => new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/* SVG elements, same rules as el(): attributes only, never markup from strings. */
const SVG_NS = "http://www.w3.org/2000/svg";
export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) node.setAttribute(k, String(v));
  for (const c of children.flat()) if (c) node.append(c);
  return node;
}

export const fmtDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
export const fmtClock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/* "Today 9:02 AM", "Yesterday 4:15 PM", "Dec 2, 4:15 PM". */
export function fmtWhen(ms) {
  if (!ms) return "Not recorded yet";
  const d = new Date(ms);
  const now = new Date();
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return `Today, ${fmtClock(ms)}`;
  if (sameDay(d, y)) return `Yesterday, ${fmtClock(ms)}`;
  return fmtTime(ms);
}

export const money = (cents) => (cents / 100).toLocaleString([], { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 ? 2 : 0 });
