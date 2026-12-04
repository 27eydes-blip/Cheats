/* The frame around every screen: the account menu, the "More" sheet on phones, sign-out,
   and closing dialogs. Sign-in itself is Cloudflare Access; signing out uses Access's own
   logout path, after the page has wiped everything sensitive it was showing. */
import { setAvatar } from "./art.js";
import { $, $$, clear, el, fmtWhen } from "./dom.js";
import { state } from "./state.js";

export const LOGOUT_PATH = "/cdn-cgi/access/logout";

/* Every destination, for the "More" sheet and the command palette. */
export const DESTINATIONS = [
  { view: "welcome", label: "Home", hint: "Welcome screen" },
  { view: "today", label: "Today", hint: "Your goal, numbers and leaderboard" },
  { view: "call", label: "Live call", hint: "Timer, script and objections" },
  { view: "followups", label: "Next best calls", hint: "Your smart call queue" },
  { view: "log", label: "Lead log", hint: "Log a call, your leads" },
  { view: "check", label: "Free security check", hint: "Only after the owner says yes" },
  { view: "stats", label: "Your stats", hint: "Funnel, best hours, badges" },
  { view: "practice", label: "Practice", hint: "Role-play a call and get scored" },
  { view: "wins", label: "Team", hint: "Wins and shout-outs" },
  { view: "recap", label: "Weekly recap", hint: "Last week's highlights" },
  { view: "profile", label: "Your profile", hint: "Name, goal, hours, sign-in" },
  { view: "admin", label: "Admin", hint: "Callers, settings, export", admin: true },
];

export function closeDialogs(except) {
  for (const d of $$("dialog[open]")) if (d !== except) d.close();
}

/* Removes everything sensitive from the page, then leaves through Access's logout. */
export function signOut() {
  closeDialogs();
  $("#lock")?.close();
  document.body.classList.add("signed-out");
  clear($("main"));
  for (const id of ["#email-drafts", "#pal-list", "#more-list", "#who"]) {
    const n = $(id);
    if (n) clear(n);
  }
  for (const f of $$("form")) f.reset();
  state.me = null;
  state.lastCheck = null;
  state.activeLead = null;
  $("#signing-out").hidden = false;
  window.location.assign(LOGOUT_PATH);
}

let lockFn = () => {};
export function onLockRequest(fn) {
  lockFn = fn;
}

/* Name, avatar and sign-in details in the header and the account sheet (again after a profile save). */
export function renderAccount() {
  const { user, session } = state.me;
  for (const id of ["#top-avatar", "#acct-avatar", "#lock-avatar"]) setAvatar($(id), user.initials);
  $("#account-btn-label").textContent = `Your account: ${user.name}`;
  $("#acct-h").textContent = user.name;
  $("#acct-email").textContent = user.email;
  $("#acct-session").textContent = `Signed in: ${fmtWhen(session.signin_at)}. Previous sign-in: ${session.prev_signin_at ? fmtWhen(session.prev_signin_at) : "none recorded"}.`;
  const who = clear($("#who"));
  who.append(el("span", { class: "who-name", text: user.name }), user.role === "admin" ? el("span", { class: "role", text: " · Admin" }) : "",
    el("span", { class: "who-email", text: user.email }));
}

export function initShell() {
  const { user } = state.me;
  renderAccount();

  // "More" lists the screens that don't fit the phone's bottom bar.
  const more = clear($("#more-list"));
  for (const d of DESTINATIONS) {
    if (["today", "call", "followups", "log"].includes(d.view) || (d.admin && user.role !== "admin")) continue;
    more.append(el("li", {}, el("a", { href: `./#${d.view}`, "data-close": true }, el("span", { text: d.label }), el("span", { class: "muted small", text: d.hint }))));
  }

  const open = (id) => () => {
    closeDialogs();
    $(id).showModal();
  };
  $("#more-btn").addEventListener("click", open("#more-sheet"));
  $("#account-btn").addEventListener("click", open("#account-sheet"));

  document.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const action = t.closest("[data-action]")?.dataset.action;
    if (action === "signout") signOut();
    else if (action === "lock") {
      closeDialogs();
      lockFn();
    }
    if (t.closest("[data-close]")) t.closest("dialog")?.close();
  });
  // Tapping the dim backdrop closes a sheet (never the lock screen).
  for (const d of $$("dialog.sheet")) {
    d.addEventListener("click", (e) => {
      if (e.target === d) d.close();
    });
  }
}
