/* Command palette: press "/" (or Ctrl/Cmd+K, or tap the search icon) to jump to any lead,
   screen or action. Desktop keyboard shortcuts live here too.
   Follows the ARIA combobox + listbox pattern: the input keeps focus, arrows move the
   active option (aria-activedescendant), Enter opens it, Escape closes. */
import { api } from "./api.js";
import { $, clear, el } from "./dom.js";
import { lockNow } from "./lock.js";
import { loadLeads } from "./log.js";
import { closeDialogs, DESTINATIONS, signOut } from "./shell.js";
import { go, state } from "./state.js";

const SHORTCUTS = [
  { keys: "/", label: "Search and commands" },
  { keys: "N", label: "Next best call", go: "followups" },
  { keys: "G then H", label: "Home", go: "welcome" },
  { keys: "G then T", label: "Today", go: "today" },
  { keys: "G then C", label: "Live call", go: "call" },
  { keys: "G then Q", label: "Next best calls", go: "followups" },
  { keys: "G then L", label: "Lead log", go: "log" },
  { keys: "G then K", label: "Free security check", go: "check" },
  { keys: "G then S", label: "Your stats", go: "stats" },
  { keys: "G then P", label: "Practice", go: "practice" },
  { keys: "G then W", label: "Team", go: "wins" },
  { keys: "1 to 6", label: "Pick an outcome after a call" },
  { keys: "?", label: "Show these shortcuts" },
];
const G_KEYS = { h: "welcome", t: "today", c: "call", q: "followups", l: "log", k: "check", s: "stats", p: "practice", w: "wins", a: "admin", r: "recap" };

const ACTIONS = [
  { label: "Next best call", hint: "Open your smart queue", go: "followups", words: "start calling queue follow-ups" },
  { label: "Start a call", hint: "Timer and script", go: "call", words: "dial phone live" },
  { label: "Log a call", hint: "Lead log form", go: "log", words: "new lead save outcome" },
  { label: "Run a free check", hint: "Only after a clear yes", go: "check", words: "security scan website" },
  { label: "Practice a call", hint: "Role-play and get scored", go: "practice", words: "training roleplay" },
  { label: "Give a shout-out", hint: "Team feed", go: "wins", words: "team kudos" },
  { label: "Lock screen", hint: "Needs a click to unlock", run: () => lockNow(), words: "away" },
  { label: "Sign out", hint: "Ends your Access session", run: () => signOut(), words: "log out logout" },
  { label: "Keyboard shortcuts", hint: "Press ? any time", run: () => openPalette("?"), keep: true, words: "keys help" },
];

let options = [];
let active = 0;
let seq = 0;
let leadTimer;

const input = () => $("#pal-input");
const list = () => $("#pal-list");

function matches(q, ...texts) {
  if (!q) return true;
  const hay = texts.join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

function render(groups) {
  const ul = clear(list());
  options = [];
  for (const g of groups) {
    if (!g.items.length) continue;
    ul.append(el("li", { role: "presentation", class: "pal-group", text: g.title }));
    for (const item of g.items) {
      const id = `pal-opt-${options.length}`;
      const li = el("li", { role: "option", id, class: "pal-opt", "aria-selected": "false" },
        el("span", { class: "pal-label", text: item.label }),
        item.hint ? el("span", { class: "pal-hint", text: item.hint }) : null,
        item.keys ? el("kbd", { text: item.keys }) : null);
      const index = options.length;
      li.addEventListener("click", () => choose(index));
      li.addEventListener("pointermove", () => setActive(index, false));
      ul.append(li);
      options.push(item);
    }
  }
  if (!options.length) ul.append(el("li", { role: "presentation", class: "pal-empty", text: "Nothing matches. Try a business name, phone number or screen." }));
  setActive(0);
}

function setActive(i, scroll = true) {
  active = Math.max(0, Math.min(options.length - 1, i));
  for (const li of list().querySelectorAll("[role=option]")) li.setAttribute("aria-selected", String(li.id === `pal-opt-${active}`));
  const cur = options.length ? `pal-opt-${active}` : "";
  if (cur) input().setAttribute("aria-activedescendant", cur);
  else input().removeAttribute("aria-activedescendant");
  if (scroll && cur) document.getElementById(cur)?.scrollIntoView({ block: "nearest" });
}

function choose(i) {
  const item = options[i];
  if (!item) return;
  if (!item.keep) $("#palette").close();
  if (item.lead) {
    go("log");
    const s = $("#lead-search");
    s.value = item.lead.business;
    loadLeads();
    return;
  }
  if (item.go) go(item.go);
  else item.run?.();
}

function update() {
  const q = input().value.trim();
  if (q === "?") {
    render([{ title: "Keyboard shortcuts", items: SHORTCUTS.map((s) => ({ label: s.label, keys: s.keys, go: s.go, keep: !s.go })) }]);
    return;
  }
  const admin = state.me?.user?.role === "admin";
  const screens = DESTINATIONS.filter((d) => (!d.admin || admin) && matches(q, d.label, d.hint, d.view)).map((d) => ({ label: d.label, hint: d.hint, go: d.view }));
  const actions = ACTIONS.filter((a) => matches(q, a.label, a.hint, a.words));
  const base = [{ title: "Actions", items: actions }, { title: "Screens", items: screens }];
  render(base);
  clearTimeout(leadTimer);
  if (q.length < 2) return;
  const mine = ++seq;
  leadTimer = setTimeout(async () => {
    try {
      const r = await api.get(`leads?${admin ? "" : "mine=1&"}q=${encodeURIComponent(q)}`);
      if (mine !== seq || !$("#palette").open) return;
      const leads = r.leads.slice(0, 6).map((l) => ({ label: l.business, hint: [l.contact_name, l.phone_display].filter(Boolean).join(" · "), lead: l }));
      render([{ title: "Leads", items: leads }, ...base]);
    } catch {
      /* searching leads is a nicety; screens and actions still work */
    }
  }, 180);
}

let gUntil = 0;
/* True while a "g then <key>" jump is waiting for its second key (the call screen leaves it alone). */
export const chordPending = () => Date.now() < gUntil;

export function openPalette(query = "") {
  const d = $("#palette");
  closeDialogs(d);
  if (!d.open) d.showModal();
  input().value = query;
  update();
  input().focus();
}

const typing = (t) => t instanceof Element && (t.closest("input, textarea, select, [contenteditable]") !== null);

export function initPalette() {
  $("#search-btn").addEventListener("click", () => openPalette());
  input().addEventListener("input", update);
  input().addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") setActive(active + 1);
    else if (e.key === "ArrowUp") setActive(active - 1);
    else if (e.key === "Home" && e.ctrlKey) setActive(0);
    else if (e.key === "End" && e.ctrlKey) setActive(options.length - 1);
    else if (e.key === "Enter") choose(active);
    else return;
    e.preventDefault();
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openPalette();
      return;
    }
    if (!state.shortcuts || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector("dialog[open]") || document.body.classList.contains("locked")) return;
    const k = e.key.toLowerCase();
    if (Date.now() < gUntil && G_KEYS[k]) {
      gUntil = 0;
      e.preventDefault();
      go(G_KEYS[k] === "admin" && state.me?.user?.role !== "admin" ? "today" : G_KEYS[k]);
      return;
    }
    gUntil = 0;
    if (e.key === "/") {
      e.preventDefault();
      openPalette();
    } else if (e.key === "?") {
      e.preventDefault();
      openPalette("?");
    } else if (k === "g") gUntil = Date.now() + 1500;
    else if (k === "n") go("followups");
  });
}
