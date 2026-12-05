/* Gleyde Command Center: boot, shell (sidebar of floors + top bar) and the hash router. */
import { get, setCsrf } from "./api.js";
import { h, clear, icon, lightCards } from "./dom.js";
import { FLOORS, EXTRA, ADMIN_PAGES } from "./floors.js";
import { initPalette, openPalette } from "./palette.js";
import { PAGES } from "./pages/index.js";
import { initHelp, openHelp } from "./help.js";
import { SYSTEMS } from "./content/systems.js";
import { RUNBOOKS } from "./content/runbooks.js";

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

let toggleTheme = () => {};
function themeButton() {
  const btn = h("button", { class: "btn btn-ghost btn-sm theme-btn", type: "button" });
  const paint = () => {
    const dark = effectiveTheme() === "dark";
    btn.replaceChildren(icon(dark ? "sun" : "moon"));
    btn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    btn.title = dark ? "Light mode" : "Dark mode";
  };
  toggleTheme = () => {
    const next = effectiveTheme() === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: the switch still works for this visit */
    }
    applyTheme(next);
    paint();
  };
  btn.addEventListener("click", () => toggleTheme());
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", paint);
  paint();
  return btn;
}
const KEY_HINT = navigator.platform?.includes("Mac") ? "⌘K" : "Ctrl K";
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

  crumbEl = h("nav", { class: "crumb", "aria-label": "Breadcrumb" });
  const menuBtn = h("button", { class: "btn btn-ghost btn-sm menu-btn", type: "button", "aria-controls": "side", "aria-expanded": "false", "aria-label": "Open floors menu", onClick: () => toggleSide() }, icon("menu"));
  const top = h("header", { class: "top" },
    menuBtn,
    crumbEl,
    h("div", { class: "top-spacer" }),
    h("button", { class: "search-btn", type: "button", "aria-label": `Search everything ${KEY_HINT}`, onClick: openPalette },
      icon("search"), h("span", { class: "label" }, "Search everything"), h("span", { class: "kbd", "aria-hidden": "true" }, KEY_HINT)),
    h("button", { class: "btn btn-ghost btn-sm help-btn", type: "button", "aria-label": "? Keyboard shortcuts and help", title: "Shortcuts (?)", onClick: openHelp }, "?"),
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

/* Breadcrumbs: HQ › floor › item. The last crumb is the current page. */
function crumbs(seg, page) {
  const trail = [{ name: "HQ", href: "#/lobby" }];
  const floorOf = (id) => FLOORS.find((f) => f.id === id);
  if (seg[0] === "admin") {
    trail.push({ name: "Admin" }, { name: page.title || "Admin" });
  } else if (seg[0] === "runbook") {
    const rb = RUNBOOKS.find((r) => r.id === seg[1]);
    const sys = SYSTEMS.find((s) => s.id === rb?.system);
    trail.push({ name: "Operations", href: "#/ops" });
    if (sys) trail.push({ name: sys.name, href: `#/ops/${sys.id}` });
    trail.push({ name: rb?.title || "Runbook" });
  } else {
    const f = floorOf(seg[0]);
    const label = f ? `L${String(f.num).padStart(2, "0")} ${f.name}` : page.title || "Page";
    if (seg[1] && seg[0] === "ops") {
      trail.push({ name: label, href: "#/ops" }, { name: SYSTEMS.find((s) => s.id === seg[1])?.name || seg[1] });
    } else trail.push({ name: label });
  }
  return h("ol", null, trail.map((c, i) => {
    const last = i === trail.length - 1;
    return h("li", null, last ? h("strong", { "aria-current": "page" }, c.name) : c.href ? h("a", { href: c.href }, c.name) : h("span", null, c.name));
  }));
}

/* A page-shaped placeholder while a floor loads (still under reduced motion). */
function skeleton() {
  return h("div", { class: "skel-page", "aria-busy": "true", "aria-label": "Loading" },
    h("div", { class: "skeleton skel-line skel-eyebrow" }), h("div", { class: "skeleton skel-line skel-title" }), h("div", { class: "skeleton skel-line skel-lede" }),
    h("div", { class: "grid grid-4 skel-grid" }, [1, 2, 3, 4].map(() => h("div", { class: "skeleton" }))),
    h("div", { class: "skeleton skel-block" }));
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
  clear(crumbEl).append(crumbs(seg, page));

  let el;
  if (page.admin && state.me.role !== "admin") el = PAGES.adminonly.render();
  else {
    clear(mainEl).append(skeleton());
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
      h("p", null, h("a", { href: "/command/break-glass" }, "Break glass still works →"))));
    return;
  }
  buildShell();
  initPalette({ isAdmin: state.me.role === "admin", db: state.db });
  initHelp({ me: state.me, toggleTheme: () => toggleTheme() });
  window.addEventListener("hashchange", route);
  route();
}

boot();
