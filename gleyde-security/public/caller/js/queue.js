/* Smart queue ("Next best calls") and the one-tap outcome logging it shares with the live
   call screen. The ordering comes from the server (follow-up time, past interest, and the
   hours this caller usually reaches people). Nothing is ever dialled or sent automatically:
   "Call" is a normal tel: link the caller taps. */
import { api, ApiError } from "./api.js";
import { $, clear, el, fmtDay, toast } from "./dom.js";
import { openEmailDrafts, renderList, sourceLines } from "./leads-ui.js";
import { leadToForm, prefillLog } from "./log.js";
import { addDays, go, markStale, setActiveLead, state } from "./state.js";

const UNDO_MS = 5000;
const SWIPE_PX = 90;

/* ------------------------------------------------------------------ outcome logging */
export async function logOutcome(lead, outcome, { duration, followDays, followOn, bookedFor } = {}) {
  if (outcome === "do_not_call" && !confirm(`Add ${lead.business} to the do-not-call list? No one on the team will be able to log calls to this number.`)) return null;
  const body = { outcome };
  if (Number.isInteger(duration)) body.duration_sec = duration;
  if (followOn) body.follow_up_on = followOn;
  else if (followDays) body.follow_up_on = addDays(state.me.today, Number(followDays));
  if (outcome === "audit_booked" && bookedFor) body.booked_for = bookedFor;
  try {
    const r = await api.post(`leads/${lead.id}/outcome`, body);
    markStale("today", "welcome", "followups", "stats", "log", "wins", "admin");
    const label = state.me.outcomes[outcome] || outcome;
    toast(outcome === "audit_booked" ? "Audit booked. Brilliant work." : `${label} logged for ${lead.business}.${r.followupCompleted ? " Follow-up done." : ""}`);
    return r;
  } catch (err) {
    toast(err instanceof ApiError && err.body.code === "dnc" ? err.message : `Couldn't save: ${err.message}`);
    return null;
  }
}

/* Shows "Logged … Undo" for a few seconds; `commit` runs only if nobody pressed Undo. */
let pending = null;
function undoable(message, commit, revert) {
  flushUndo();
  const bar = $("#undo");
  $("#undo-msg").textContent = message;
  bar.hidden = false;
  const p = { commit, revert, timer: setTimeout(() => flushUndo(), UNDO_MS) };
  pending = p;
}
export function flushUndo() {
  const p = pending;
  if (!p) return;
  pending = null;
  clearTimeout(p.timer);
  $("#undo").hidden = true;
  p.commit();
}
function cancelUndo() {
  const p = pending;
  if (!p) return;
  pending = null;
  clearTimeout(p.timer);
  $("#undo").hidden = true;
  p.revert();
  toast("Undone. Nothing was logged.");
}

/* ------------------------------------------------------------------ cards */
const QUICK = [
  { outcome: "no_answer", label: "No answer" },
  { outcome: "interested", label: "Interested" },
  { outcome: "not_interested", label: "Not interested" },
];

function startCall(lead) {
  setActiveLead(lead);
  go("call");
}

function swipeable(li, onSwipe) {
  let x0 = null;
  let dx = 0;
  let id = null;
  li.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || e.target.closest("a, button")) return;
    x0 = e.clientX;
    dx = 0;
    id = e.pointerId;
  });
  li.addEventListener("pointermove", (e) => {
    if (x0 === null || e.pointerId !== id) return;
    dx = Math.min(0, e.clientX - x0);
    if (dx < -8) {
      li.classList.add("swiping");
      li.style.transform = `translateX(${dx}px)`;
      li.classList.toggle("swipe-armed", dx < -SWIPE_PX);
    }
  });
  const end = () => {
    if (x0 === null) return;
    x0 = null;
    li.classList.remove("swiping", "swipe-armed");
    li.style.transform = "";
    if (dx < -SWIPE_PX) onSwipe();
    dx = 0;
  };
  li.addEventListener("pointerup", end);
  li.addEventListener("pointercancel", end);
}

function queueCard(lead) {
  const tags = [
    lead.overdue ? el("span", { class: "badge badge-red", text: "Overdue" }) : lead.due ? el("span", { class: "badge badge-gold", text: "Due today" }) : null,
    lead.priority === 1 ? el("span", { class: "badge badge-gold", text: "High" }) : null,
    el("span", { class: "badge", text: lead.fresh ? "New" : state.me.outcomes[lead.outcome] || lead.outcome }),
  ].filter(Boolean);
  const meta = [lead.contact_name, state.me.industries[lead.industry], lead.follow_up_on ? `Follow up ${fmtDay(lead.follow_up_on)}${lead.follow_up_at ? ` ${lead.follow_up_at}` : ""}` : null].filter(Boolean).join(" · ");
  const li = el("li", { class: "lead q-card" });
  const hideFor = (outcome) => {
    li.hidden = true;
    undoable(`${state.me.outcomes[outcome]} · ${lead.business}`, () => logOutcome(lead, outcome).then((r) => {
      if (!r) li.hidden = false;
    }), () => {
      li.hidden = false;
    });
  };
  li.append(...[
    el("div", { class: "lead-top" }, el("span", { class: "lead-name", text: lead.business }), el("span", {}, ...tags.flatMap((t) => [t, " "]))),
    meta ? el("p", { class: "lead-meta", text: meta }) : null,
    ...sourceLines(lead),
    lead.reasons?.length ? el("ul", { class: "reasons", "aria-label": "Why this lead now" }, ...lead.reasons.map((r) => el("li", { text: r }))) : null,
    lead.next_step ? el("p", { class: "lead-meta", text: `Next: ${lead.next_step}` }) : null,
    lead.callTime?.level === "warn" ? el("p", { class: "lead-meta call-time-warn", text: lead.callTime.message }) : null,
    el("div", { class: "q-actions" },
      el("a", {
        class: "btn btn-gold q-call", href: `tel:${lead.phone}`, "aria-label": `Call ${lead.business}, ${lead.phone_display}`,
        on: { click: () => startCall(lead) },
      }, el("span", { "aria-hidden": "true", class: "q-call-ico" }), `Call ${lead.phone_display}`),
      el("div", { class: "q-quick", role: "group", "aria-label": `Log an outcome for ${lead.business}` },
        ...QUICK.map((q) => el("button", { type: "button", class: "btn btn-sm btn-ghost", text: q.label, "aria-label": `${q.label}: ${lead.business}`, on: { click: () => hideFor(q.outcome) } })),
        el("button", { type: "button", class: "btn btn-sm btn-ghost", text: "More details", "aria-label": `Log details: ${lead.business}`, on: { click: () => prefillLog(leadToForm(lead, state.me.today)) } }),
        el("button", { type: "button", class: "btn btn-sm btn-ghost", text: "Email draft", "aria-label": `Email draft for ${lead.business}`, on: { click: () => openEmailDrafts(lead.id) } }))),
  ].filter(Boolean));
  swipeable(li, () => hideFor("no_answer"));
  return li;
}

export async function loadQueue() {
  const ul = $("#fu-list");
  try {
    const r = await api.get("queue");
    const due = r.queue.filter((q) => q.due).length;
    $("#fu-count").textContent = due ? String(due) : "";
    $("#fu-summary").textContent = r.queue.length
      ? `${r.queue.length} lead${r.queue.length === 1 ? "" : "s"} ranked for right now${due ? `, ${due} follow-up${due === 1 ? "" : "s"} due` : ""}.${r.upcoming ? ` ${r.upcoming} more follow-up${r.upcoming === 1 ? "" : "s"} in the next 7 days.` : ""}`
      : `Nothing to call right now.${r.upcoming ? ` ${r.upcoming} follow-up${r.upcoming === 1 ? "" : "s"} coming up in the next 7 days.` : " Log new leads and they'll appear here."}`;
    const w = $("#fu-windows");
    if (r.bestWindows.length) {
      clear(w).append("You reach people most often ", el("strong", { text: r.bestWindows.map((b) => b.label).join(", ") }), ".");
      w.hidden = false;
    } else w.hidden = true;
    renderList(ul, r.queue.map(queueCard), "You're all caught up.");
  } catch (err) {
    renderList(ul, [el("li", { class: "banner banner-err", text: err.message })], "");
  }
}

/* The best lead to call next, skipping `skipId` and any lead outside its calling hours. */
export async function nextLead(skipId = null) {
  const r = await api.get("queue");
  const usable = r.queue.filter((q) => q.id !== skipId);
  return usable.find((q) => q.callTime?.ok !== false) || null;
}

export function initQueue() {
  $("#undo-btn").addEventListener("click", cancelUndo);
  window.addEventListener("pagehide", flushUndo);
}
