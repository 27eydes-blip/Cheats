/* Caller dashboard entry point: loads who you are, then shows one view at a time.
   Views: #welcome (home), #today, #call, #check, #log, #followups (the smart queue),
   #stats, #practice, #wins (team feed), #recap, #profile, #admin and #caller-<id>. */
import { initAdmin, initCallerDetail, loadAdmin, loadCallerDetail } from "./admin.js";
import { api, setCsrf } from "./api.js";
import { initCall, isLive, showCall } from "./call.js";
import { initCheck } from "./check.js";
import { parallax } from "/assets/js/glass.js";
import { $, $$, clear, el } from "./dom.js";
import { initEmailDialog } from "./leads-ui.js";
import { initLock, lockNow } from "./lock.js";
import { initLog, loadLeads } from "./log.js";
import { initPalette } from "./palette.js";
import { initPractice, loadPractice } from "./practice.js";
import { initProfile, loadProfile } from "./profile.js";
import { initQueue, loadQueue } from "./queue.js";
import { initRecap, loadRecap } from "./recap.js";
import { sweepRing } from "./ring.js";
import { initShell, onLockRequest, renderAccount } from "./shell.js";
import { initStats, loadStats } from "./stats.js";
import { state } from "./state.js";
import { initTeam, loadTeam } from "./team.js";
import { loadWelcome } from "./welcome.js";

const VIEWS = ["welcome", "today", "call", "check", "log", "followups", "stats", "practice", "wins", "recap", "profile", "admin", "caller"];
const ADMIN_VIEWS = new Set(["admin", "caller"]);
const INK_FOR = { caller: "admin", recap: "stats" }; // sub-pages light up their parent tab
const loaded = new Set();
let current = null;
let callerId = null;

const STREAK_SEGMENTS = 10; // purely visual: one segment per streak day, up to two working weeks

/* The indicator that glides to the active tab (bottom bar on phones, left rail on desktop). */
function inkTarget() {
  const tab = INK_FOR[current] || current;
  const a = $(`[data-tab="${tab}"]`);
  const more = $("#more-btn");
  more.classList.remove("is-current");
  if (!a) return null;
  if (a.offsetParent === null) { // a secondary tab hidden on phones: light up "More" instead
    more.classList.add("is-current");
    return more;
  }
  return a;
}

function moveInk() {
  const ink = $("#tab-ink");
  if (!ink) return;
  const a = inkTarget();
  if (!a) {
    ink.classList.remove("on");
    return;
  }
  const navEl = ink.parentElement;
  const nav = navEl.getBoundingClientRect();
  const r = a.getBoundingClientRect();
  ink.style.width = `${r.width}px`;
  ink.style.height = `${r.height}px`;
  const first = !ink.classList.contains("on");
  if (first) ink.style.transition = "none"; // appear in place on load; glide only between tabs
  ink.style.transform = `translate(${r.left - nav.left - navEl.clientLeft}px, ${r.top - nav.top - navEl.clientTop}px)`;
  if (first) {
    void ink.offsetWidth;
    ink.style.transition = "";
  }
  ink.classList.add("on");
}

async function loadToday() {
  try {
    const [r, fu] = await Promise.all([api.get("today"), api.get("followups")]);
    for (const k of ["calls", "conversations", "checks", "audits"]) $(`#st-${k}`).textContent = String(r.stats[k]);
    const conv = r.stats.conversations;
    const pct = Math.min(1, conv / r.goal);
    sweepRing($("#ring-fill"), pct);
    $("#ring-num").textContent = String(conv);
    $("#ring-of").textContent = `of ${r.goal}`;
    $("#ring-note").textContent = conv >= r.goal ? "Goal reached. Excellent work today." : `${r.goal - conv} more to reach today's goal.`;
    $("#streak-num").textContent = String(r.streak);
    $("#streak-unit").textContent = r.streak === 1 ? "day" : "days";
    clear($("#streak-bar")).append(...Array.from({ length: STREAK_SEGMENTS }, (_, i) => el("span", { class: i < r.streak ? "on" : "" })));
    $("#fu-count").textContent = fu.queue.length ? String(fu.queue.length) : "";
    const board = clear($("#board"));
    if (!r.leaderboard.length) board.append(el("li", { class: "empty", text: "No one on the board yet this week." }));
    for (const p of r.leaderboard) {
      const active = p.audits + p.conversations > 0;
      const cls = [p.rank === 1 && active ? "first" : "", p.you ? "me" : ""].filter(Boolean).join(" ");
      board.append(el("li", { class: cls },
        el("span", { class: p.rank <= 3 && active ? `rank medal m${p.rank}` : "rank", text: String(p.rank) }),
        el("span", { class: p.you ? "you" : "", text: p.you ? `${p.first_name} (you)` : p.first_name }),
        el("span", { class: "nums", text: `${p.audits} audits · ${p.conversations} conv.` })));
    }
  } catch (err) {
    $("#ring-note").textContent = err.message;
  }
}

const LOADERS = {
  welcome: loadWelcome, today: loadToday, followups: loadQueue, wins: loadTeam, log: loadLeads, admin: loadAdmin, call: showCall,
  stats: loadStats, recap: loadRecap, practice: loadPractice, profile: loadProfile, caller: () => loadCallerDetail(callerId),
};
const ALWAYS_RELOAD = new Set(["call", "caller", "followups", "welcome"]); // cheap, and their data changes minute to minute

const titleFor = (view) => `${$(`[data-view="${view}"] h2`)?.textContent || "Caller"} | Gleyde Caller`;

function show(hash, { focus = true } = {}) {
  let view = hash;
  const m = /^caller-(\d{1,9})$/.exec(hash);
  if (m) {
    view = "caller";
    callerId = Number(m[1]);
  }
  if (!VIEWS.includes(view) || (view === "caller" && !m) || (ADMIN_VIEWS.has(view) && state.me.user.role !== "admin")) view = "welcome";
  current = view;
  for (const s of $$("[data-view]")) s.hidden = s.dataset.view !== view;
  const tab = INK_FOR[view] || view;
  for (const a of $$("[data-tab]")) {
    if (a.dataset.tab === tab) a.setAttribute("aria-current", view === tab ? "page" : "true");
    else a.removeAttribute("aria-current");
  }
  moveInk();
  document.title = titleFor(view);
  if (!loaded.has(view) || state.stale.has(view) || ALWAYS_RELOAD.has(view)) {
    loaded.add(view);
    state.stale.delete(view);
    Promise.resolve(LOADERS[view]?.()).then(() => {
      if (current === view) document.title = titleFor(view);
    });
  }
  if (focus) $(`[data-view="${view}"] h2`)?.focus();
}

function greeting(name) {
  const h = new Date().getHours();
  return `${h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"}, ${name}`;
}

async function boot() {
  try {
    state.me = await api.get("me");
  } catch (err) {
    const f = $("#fatal");
    f.textContent = err.status === 401 || err.status === 403
      ? `${err.message} If you think this is a mistake, ask your admin.`
      : err.message;
    f.hidden = false;
    clear($("#who"));
    for (const s of $$("[data-view]")) s.hidden = true;
    return;
  }
  setCsrf(state.me.csrf);
  const { user } = state.me;
  $("#greeting").textContent = greeting(user.first_name);
  if (user.role === "admin") for (const li of $$("[data-admin-only]")) li.hidden = false;

  initShell();
  initEmailDialog();
  initLog();
  initCheck();
  initCall();
  initQueue();
  initStats();
  initRecap();
  initPractice();
  initTeam();
  initProfile(renderAccount);
  initPalette();
  initLock({ isBusy: isLive });
  onLockRequest(() => lockNow());
  parallax($(".welcome")); // hero glow follows the mouse a little; off for touch and reduced motion
  if (user.role === "admin") {
    initAdmin();
    initCallerDetail();
  }

  window.addEventListener("hashchange", () => show(location.hash.slice(1)));
  window.addEventListener("resize", moveInk);
  document.fonts?.ready.then(moveInk);
  show(location.hash.slice(1) || "welcome", { focus: false });
}

boot();
