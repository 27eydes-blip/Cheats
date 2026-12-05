/* Gleyde Command Center: boot, shell (sidebar of floors + top bar) and the hash router. */
import { get, setCsrf } from "./api.js";
import { h, clear, icon, lightCards } from "./dom.js";
import { FLOORS, EXTRA, ADMIN_PAGES } from "./floors.js";
import { initPalette, openPalette } from "./palette.js";
import { PAGES } from "./pages/index.js";

export const state = { me: null, db: false };

/* Theme: follows the system (prefers-color-scheme) until someone picks one with the switch.
   The choice is kept in this browser only. */
const THEME_KEY = "gleyde-cc-theme";
function storedTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "dark" || t === "light" ? t : null;
  } catch {
    return null;
  }
}
function effectiveTheme() {
  return storedTheme() || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}
function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}
applyTheme(storedTheme());

function themeButton() {
  const btn = h("button", { class: "btn btn-ghost btn-sm theme-btn", type: "button" });
  const paint = () => {
    const dark = effectiveTheme() === "dark";
    btn.replaceChildren(icon(dark ? "sun" : "moon"));
    btn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    btn.title = dark ? "Light mode" : "Dark mode";
  };
  btn.addEventListener("click", () => {
    const next = effectiveTheme() === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: the switch still works for this visit */
    }
    applyTheme(next);
    paint();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", paint);
  paint();
  return btn;
}
let mainEl;
let crumbEl;
let sideEl;
let scrim;

function initials(name) {
  return String(name || "?").slice(0, 2).toUpperCase();
}

function navLink(item, label, num) {
  return h("li", null, h("a", { class: "floor-link", href: item.href, dataset: { route: item.id } },
    h("span", { class: "floor-num", "aria-hidden": "true" }, num ?? "·"),
    h("span", null, label ?? item.name)));
}

function buildShell() {
  const app = document.getElementById("app");
  clear(app);
  const admin = state.me.role === "admin";
  sideEl = h("nav", { class: "side", id: "side", "aria-label": "Floors" },
    h("a", { class: "brand", href: "#/lobby" },
      h("span", { class: "brand-mark", "aria-hidden": "true" }, "G"),
      h("span", null, h("span", { class: "brand-name" }, "Gleyde HQ"), h("span", { class: "brand-sub" }, "Command Center"))),
    h("p", { class: "nav-label", id: "nav-floors" }, "Floors"),
    h("ul", { class: "floors", "aria-labelledby": "nav-floors" }, FLOORS.map((f) => navLink(f, f.name, String(f.num).padStart(2, "0")))),
    h("p", { class: "nav-label", id: "nav-more" }, "Building"),
    h("ul", { class: "floors", "aria-labelledby": "nav-more" }, EXTRA.map((e) => navLink(e, e.name, e.id === "break-glass" ? "!" : "·"))),
    admin ? h("p", { class: "nav-label", id: "nav-admin" }, "Admin") : null,
    admin ? h("ul", { class: "floors", "aria-labelledby": "nav-admin" }, ADMIN_PAGES.map((a) => navLink(a, a.name, "◆"))) : null,
    h("div", { class: "side-foot" }, `Signed in as ${state.me.name}`, h("br"), admin ? "Admin" : "Team member", " · ",
      h("a", { href: "/cdn-cgi/access/logout" }, "Sign out")));

  crumbEl = h("div", { class: "crumb", "aria-live": "polite" });
  const menuBtn = h("button", { class: "btn btn-ghost btn-sm menu-btn", type: "button", "aria-controls": "side", "aria-expanded": "false", "aria-label": "Open floors menu", onClick: () => toggleSide() }, icon("menu"));
  const top = h("header", { class: "top" },
    menuBtn,
    crumbEl,
    h("div", { class: "top-spacer" }),
    h("button", { class: "search-btn", type: "button", "aria-label": "Search (Control K)", onClick: openPalette },
      icon("search"), h("span", { class: "label" }, "Search everything"), h("span", { class: "kbd", "aria-hidden": "true" }, navigator.platform?.includes("Mac") ? "⌘K" : "Ctrl K")),
    themeButton(),
    h("span", { class: "pill" }, h("span", { class: `dot ${state.db ? "dot-ok" : "dot-warn"}`, "aria-hidden": "true" }), state.db ? "Database on" : "Database off"),
    h("span", { class: "me" }, h("span", { class: "avatar", "aria-hidden": "true" }, initials(state.me.name)), h("span", { class: "me-name small" }, state.me.name)));

  mainEl = h("main", { id: "main", tabindex: "-1" });
  scrim = h("div", { class: "scrim", hidden: true, onClick: () => toggleSide(false) });
  app.append(sideEl, h("div", { class: "main-col" }, top, mainEl), scrim);
  sideEl.addEventListener("click", (e) => {
    if (e.target.closest("a")) toggleSide(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sideEl.classList.contains("open")) {
      toggleSide(false);
      menuBtn.focus();
    }
  });
  lightCards(mainEl);
  function toggleSide(force) {
    const open = force ?? !sideEl.classList.contains("open");
    sideEl.classList.toggle("open", open);
    scrim.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
    if (open) sideEl.querySelector("a")?.focus();
  }
}

function parse() {
  const raw = location.hash.replace(/^#\/?/, "") || "lobby";
  const [path, anchor] = raw.split("#");
  const seg = path.split("/").filter(Boolean);
  return { seg, anchor: anchor || null };
}

let renderSeq = 0;
async function route() {
  const { seg, anchor } = parse();
  const key = seg[0] === "admin" ? `admin/${seg[1] || "secrets"}` : seg[0];
  const page = PAGES[key] || PAGES.notfound;
  const mine = ++renderSeq;
  const navId = seg[0] === "admin" ? `admin-${seg[1] || "secrets"}` : seg[0] === "runbook" ? "ops" : seg[0];
  for (const a of document.querySelectorAll(".floor-link")) {
    if (a.dataset.route === navId) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  const floor = FLOORS.find((f) => f.id === navId);
  clear(crumbEl).append(
    floor ? `L${String(floor.num).padStart(2, "0")} / ` : "HQ / ",
    h("strong", null, floor?.name || page.title || "Page"));

  let el;
  if (page.admin && state.me.role !== "admin") el = PAGES.adminonly.render();
  else {
    clear(mainEl).append(h("div", { class: "grid grid-3", "aria-hidden": "true" }, h("div", { class: "skeleton" }), h("div", { class: "skeleton" }), h("div", { class: "skeleton" })));
    try {
      el = await page.render({ seg, anchor, state });
    } catch (err) {
      el = PAGES.error.render(err);
    }
  }
  if (mine !== renderSeq) return;
  clear(mainEl).append(el);
  el.classList.add("page-enter");
  // Wide tables scroll sideways: make each a labelled, keyboard-focusable region.
  for (const w of mainEl.querySelectorAll(".table-wrap")) {
    w.setAttribute("tabindex", "0");
    w.setAttribute("role", "region");
    const heading = w.closest("section")?.querySelector("h2")?.textContent?.trim();
    w.setAttribute("aria-label", w.querySelector("caption")?.textContent?.trim() || (heading ? `${heading} table` : "Table"));
  }
  const title = mainEl.querySelector("h1")?.textContent || "Command Center";
  document.title = `${title} · Gleyde Command Center`;
  if (anchor) {
    const target = document.getElementById(anchor);
    if (target) {
      target.scrollIntoView({ block: "start" });
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      return;
    }
  }
  window.scrollTo(0, 0);
  if (document.activeElement !== document.body || route.started) mainEl.querySelector("h1")?.focus({ preventScroll: true });
  route.started = true;
}

async function boot() {
  try {
    const me = await get("me");
    state.me = me.user;
    state.db = me.db;
    setCsrf(me.csrf);
  } catch (err) {
    const main = document.getElementById("main");
    clear(main).append(h("div", { class: "locked card" },
      h("p", { class: "eyebrow" }, "Gleyde Command Center"),
      h("h1", null, "The building is locked."),
      h("p", { class: "lede" }, err.message || "Please sign in through Cloudflare Access."),
      h("p", null, h("a", { href: "/command/break-glass.html" }, "Break glass still works →"))));
    return;
  }
  buildShell();
  initPalette({ isAdmin: state.me.role === "admin", db: state.db });
  window.addEventListener("hashchange", route);
  route();
}

boot();
