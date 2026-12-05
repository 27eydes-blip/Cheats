/* Keyboard shortcuts, the "?" help panel and the first-time welcome tour.
   Shortcuts never fire while you type in a field. The tour is shown once per member in this
   browser (localStorage keyed by role and first name, never an email) and can be replayed. */
import { h } from "./dom.js";
import { openPalette } from "./palette.js";

const GO = {
  l: ["#/lobby", "Lobby"], o: ["#/ops", "Operations"], c: ["#/signals", "What changed"], d: ["#/deploy", "Deploy"],
  s: ["#/sales", "Sales floor"], t: ["#/tasks", "Tasks"], w: ["#/checklist", "Setup wizard"], r: ["#/risks", "Risks & fixes"],
  p: ["#/people", "People"], b: ["/command/break-glass", "Break glass"],
};
const ADMIN_GO = { f: ["#/admin/preflight", "Preflight (admin)"] };

let helpDlg;
let tourDlg;
let lastFocus = null;

/* combo(...) = pressed together (Ctrl + K); seq(...) = one after the other (g then w). */
function keys(joiner, list) {
  return h("span", { class: "keys" }, list.map((k, i) => [i ? h("span", { class: "muted" }, joiner) : null, h("kbd", null, k)]));
}
const combo = (...k) => keys(" + ", k);
const seq = (...k) => keys(" then ", k);

function dialogShell(cls, label, ...body) {
  const d = h("dialog", { class: `modal ${cls}`, "aria-labelledby": `${cls}-title` }, ...body);
  d.addEventListener("close", () => lastFocus?.focus?.());
  d.addEventListener("click", (e) => {
    if (e.target === d) d.close();
  });
  document.body.append(d);
  return d;
}

export function openHelp() {
  if (!helpDlg || helpDlg.open) return;
  lastFocus = document.activeElement;
  helpDlg.showModal();
  helpDlg.querySelector("button")?.focus();
}

function buildHelp(isAdmin) {
  const go = { ...GO, ...(isAdmin ? ADMIN_GO : {}) };
  const close = h("button", { class: "btn btn-ghost btn-sm", type: "button", "aria-label": "Close shortcuts" }, "Close");
  helpDlg = dialogShell("help", "Keyboard shortcuts",
    h("div", { class: "modal-head" }, h("h2", { id: "help-title" }, "Keyboard shortcuts"), close),
    h("div", { class: "help-cols" },
      h("dl", { class: "keys-list" },
        h("dt", null, combo("Ctrl", "K")), h("dd", null, "Search everything (⌘K on a Mac)"),
        h("dt", null, combo("/")), h("dd", null, "Search everything"),
        h("dt", null, combo("?")), h("dd", null, "This panel"),
        h("dt", null, combo("Shift", "D")), h("dd", null, "Light or dark mode"),
        h("dt", null, combo("Esc")), h("dd", null, "Close a panel or the floors menu")),
      h("dl", { class: "keys-list" }, Object.entries(go).map(([k, [, name]]) => [h("dt", null, seq("g", k)), h("dd", null, name)]))),
    h("p", { class: "small dim" }, "Shortcuts are off while you type in a field. ", h("button", { class: "linkish", type: "button", id: "replay-tour" }, "Replay the welcome tour")));
  close.addEventListener("click", () => helpDlg.close());
  helpDlg.querySelector("#replay-tour").addEventListener("click", () => {
    helpDlg.close();
    openTour();
  });
}

/* ------------------------------------------------------------ Welcome tour */
const TOUR_KEY = (me) => `gleyde-cc-tour:v1:${me.role}:${String(me.name || "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 20)}`;
let tourMe = null;
function tourSteps(isAdmin) {
  return [
    ["Welcome to Gleyde HQ", "The Command Center is the team's private headquarters. Each floor in the sidebar is one part of the company. The Lobby shows live status of the site, deploys and CI."],
    ["Status you can trust", "Every system page says when it was last checked against the code. Anything not proven says \"needs confirming\", and anything not built says \"planned\". Shield and Sentinel are not live: never tell anyone monitoring is running."],
    ["Find anything fast", "Press Ctrl K (⌘K on a Mac) or / to search floors, systems, runbooks, tasks and clients. Press ? for every shortcut."],
    isAdmin
      ? ["Your admin tools", "The Setup wizard lists every step left, in order. Preflight checks this deployment for each setting, database and migration (yes or no only). Secrets are never shown here."]
      : ["When something breaks", "Operations has a runbook for each system. Break glass is a plain page that works even when everything else is down, and it prints."],
  ];
}
function buildTour(isAdmin) {
  const steps = tourSteps(isAdmin);
  let i = 0;
  const title = h("h2", { id: "tour-title" });
  const body = h("p", { class: "lede" });
  const count = h("p", { class: "mono small dim" });
  const back = h("button", { class: "btn btn-ghost", type: "button" }, "Back");
  const next = h("button", { class: "btn", type: "button" });
  const skip = h("button", { class: "btn btn-ghost", type: "button" }, "Skip tour");
  const dots = h("ol", { class: "tour-dots", "aria-hidden": "true" }, steps.map(() => h("li")));
  tourDlg = dialogShell("tour", "Welcome tour", count, title, body, dots, h("div", { class: "modal-actions" }, skip, back, next));
  const paint = () => {
    const [t, b] = steps[i];
    title.textContent = t;
    body.textContent = b;
    count.textContent = `Step ${i + 1} of ${steps.length}`;
    back.disabled = i === 0;
    next.textContent = i === steps.length - 1 ? "Start" : "Next";
    [...dots.children].forEach((d, j) => d.classList.toggle("on", j === i));
  };
  const finish = () => {
    try {
      localStorage.setItem(TOUR_KEY(tourMe), "done");
    } catch {
      /* private mode: the tour may show again next visit */
    }
    tourDlg.close();
  };
  back.addEventListener("click", () => {
    i = Math.max(0, i - 1);
    paint();
  });
  next.addEventListener("click", () => {
    if (i === steps.length - 1) finish();
    else {
      i += 1;
      paint();
      next.focus();
    }
  });
  skip.addEventListener("click", finish);
  tourDlg.addEventListener("cancel", finish);
  tourDlg.resetTour = () => {
    i = 0;
    paint();
  };
  paint();
}
export function openTour() {
  if (!tourDlg || tourDlg.open) return;
  lastFocus = document.activeElement;
  tourDlg.resetTour();
  tourDlg.showModal();
  tourDlg.querySelector(".btn:not(.btn-ghost)")?.focus();
}

export function initHelp({ me, toggleTheme }) {
  const isAdmin = me.role === "admin";
  tourMe = me;
  buildHelp(isAdmin);
  buildTour(isAdmin);
  const go = { ...GO, ...(isAdmin ? ADMIN_GO : {}) };
  let pendingG = 0;
  document.addEventListener("keydown", (e) => {
    const el = document.activeElement;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName || "") || el?.isContentEditable;
    if (typing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
    if (e.key === "?") {
      e.preventDefault();
      openHelp();
    } else if (e.key === "D" && e.shiftKey) {
      e.preventDefault();
      toggleTheme();
    } else if (e.key === "g") {
      pendingG = Date.now();
    } else if (pendingG && Date.now() - pendingG < 1200 && go[e.key]) {
      e.preventDefault();
      pendingG = 0;
      location.href = go[e.key][0];
    } else {
      pendingG = 0;
    }
  });
  let seen = false;
  try {
    seen = localStorage.getItem(TOUR_KEY(me)) === "done";
  } catch {
    seen = true; // no storage: don't nag on every visit
  }
  if (!seen && !navigator.webdriver) setTimeout(openTour, 400);
  return { openHelp, openPalette };
}
