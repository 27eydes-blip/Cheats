/* Command palette and global search. Cmd/Ctrl+K or "/" opens it; the top bar's search button
   does the same on phones. Searches the static content instantly, then tasks and clients on
   the server. An accessible combobox: arrow keys move, Enter opens, Escape closes. */
import { get } from "./api.js";
import { h, clear, icon } from "./dom.js";
import { buildIndex, searchIndex } from "./content/index.js";

let dialog;
let input;
let list;
let results = [];
let active = 0;
let index = [];
let seq = 0;
let lastFocus = null;
let dbOn = false;

export function initPalette({ isAdmin, db }) {
  dbOn = db;
  index = buildIndex(isAdmin);
  input = h("input", {
    type: "text", id: "palette-input", role: "combobox", "aria-expanded": "true", "aria-controls": "palette-list",
    "aria-autocomplete": "list", autocomplete: "off", spellcheck: "false", placeholder: "Jump to a floor, system, runbook, task or client…",
    "aria-label": "Search the Command Center",
  });
  list = h("ul", { id: "palette-list", class: "palette-list", role: "listbox", "aria-label": "Results" });
  dialog = h("dialog", { class: "palette", "aria-label": "Command palette" },
    h("div", { class: "palette-input" }, h("span", { class: "dim" }, icon("search")), input, h("span", { class: "kbd" }, "esc")),
    list,
    h("div", { class: "palette-foot", "aria-hidden": "true" }, h("span", null, "↑↓ move"), h("span", null, "↵ open"), h("span", null, "esc close")));
  document.body.append(dialog);

  input.addEventListener("input", () => update());
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[active]);
    }
  });
  dialog.addEventListener("close", () => lastFocus?.focus?.());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
    if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing && !dialog.open)) {
      e.preventDefault();
      openPalette();
    }
  });
}

export function openPalette() {
  if (!dialog || dialog.open) return;
  lastFocus = document.activeElement;
  input.value = "";
  dialog.showModal();
  input.focus();
  update();
}

function render() {
  clear(list);
  let group = null;
  results.forEach((r, i) => {
    const g = r.group || (r.kind.startsWith("Floor") ? "Floors" : "Results");
    if (g !== group) {
      group = g;
      list.append(h("li", { class: "palette-group", role: "presentation" }, g));
    }
    const opt = h("li", {
      class: "palette-opt", role: "option", id: `pal-${i}`, "aria-selected": i === active ? "true" : "false",
      onClick: () => choose(r), onMousemove: () => {
        if (active !== i) {
          active = i;
          mark();
        }
      },
    }, h("span", null, r.title), h("span", { class: "kind" }, r.kind));
    list.append(opt);
  });
  if (!results.length) list.append(h("li", { class: "empty", role: "presentation" }, "No matches. Try a system name, a setting like RESEND_API_KEY, or a client."));
  mark();
}

function mark() {
  for (const el of list.querySelectorAll(".palette-opt")) el.setAttribute("aria-selected", el.id === `pal-${active}` ? "true" : "false");
  const cur = list.querySelector(`#pal-${active}`);
  if (cur) {
    input.setAttribute("aria-activedescendant", cur.id);
    cur.scrollIntoView({ block: "nearest" });
  } else input.removeAttribute("aria-activedescendant");
}

function move(d) {
  if (!results.length) return;
  active = (active + d + results.length) % results.length;
  mark();
}

function choose(r) {
  if (!r) return;
  dialog.close();
  if (r.href.startsWith("#")) location.hash = r.href;
  else location.href = r.href;
}

async function update() {
  const q = input.value.trim();
  const mine = ++seq;
  results = searchIndex(index, q).map((e) => ({ ...e, group: e.kind.startsWith("Floor") ? "Floors" : "Pages and runbooks" }));
  active = 0;
  render();
  if (!dbOn || q.length < 2) return;
  await new Promise((r) => setTimeout(r, 140));
  if (mine !== seq) return;
  try {
    const data = await get(`search?q=${encodeURIComponent(q)}`);
    if (mine !== seq) return;
    const extra = [
      ...data.tasks.map((t) => ({ kind: "Task", title: t.title, href: `#/tasks#task-${t.id}`, group: "Tasks and clients" })),
      ...data.clients.map((c) => ({ kind: "Client", title: c.business, href: `#/sales#client-${c.id}`, group: "Tasks and clients" })),
    ];
    if (extra.length) {
      results = [...results, ...extra];
      render();
    }
  } catch {
    /* static results still stand */
  }
}
