/* Live call: pre-call prep, a timer, the do-not-call check, the script by stage (with the
   industry's hook) and objection cards, one-tap outcomes and auto-loading the next lead.
   Keyboard shortcuts can be switched off (WCAG 2.1.4) and never fire while typing. */
import { $, clear, el, setStatus } from "./dom.js";
import { watchDnc } from "./leads-ui.js";
import { leadToForm, prefillLog } from "./log.js";
import { chordPending } from "./palette.js";
import { industryScript, initPrep, loadPrep, prepFor } from "./prep.js";
import { logOutcome, nextLead } from "./queue.js";
import { OBJECTIONS, STAGES } from "./script-data.js";
import { addDays, go, setActiveLead, state } from "./state.js";

let stage = 0;
let startedAt = 0;
let tick = null;
let lastDuration = null; // seconds of the call that just ended, for the outcome bar
let dncRun = null;

export const isLive = () => tick !== null;
const typing = (e) => e.target instanceof Element && Boolean(e.target.closest("input, textarea, select, [contenteditable]"));

/* ------------------------------------------------------------------ the lead being called */
function showActiveLead() {
  const lead = state.activeLead;
  const box = $("#call-lead");
  if (!lead) {
    box.hidden = true;
    return;
  }
  $("#call-lead-name").textContent = lead.business;
  $("#call-lead-meta").textContent = [lead.contact_name, lead.phone_display, lead.next_step ? `Next: ${lead.next_step}` : null].filter(Boolean).join(" · ");
  const tel = $("#call-lead-tel");
  tel.href = `tel:${lead.phone}`;
  tel.setAttribute("aria-label", `Dial ${lead.business}, ${lead.phone_display}`);
  box.hidden = false;
  const phone = $("#call-phone");
  if (phone.value.replace(/\D/g, "") !== String(lead.phone).replace(/\D/g, "")) {
    phone.value = lead.phone_display;
    dncRun?.();
  }
}

/* ------------------------------------------------------------------ one-tap outcome bar */
function outcomeBar(show) {
  const bar = $("#outcome-bar");
  bar.hidden = !show;
  if (!show) return;
  const lead = state.activeLead;
  const len = lastDuration === null ? "" : ` · ${fmt(lastDuration)}`;
  $("#ob-for").textContent = lead ? `${lead.business}${len}. One tap saves it.` : `No lead picked${len}. Choose an outcome and finish the details in the log.`;
  setStatus($("#ob-status"), "");
  bar.focus();
}

async function chooseOutcome(outcome) {
  const lead = state.activeLead;
  const followDays = $("#ob-follow").value;
  if (!lead) {
    outcomeBar(false);
    prefillLog({
      outcome, duration_sec: lastDuration ?? undefined, phone: $("#call-phone").value.trim() || undefined,
      follow_up_on: followDays ? addDays(state.me.today, Number(followDays)) : undefined,
    });
    return;
  }
  setStatus($("#ob-status"), "Saving…");
  for (const b of $("#ob-grid").children) b.disabled = true;
  const r = await logOutcome(lead, outcome, {
    duration: lastDuration ?? undefined, followDays, followOn: $("#ob-date").value || undefined, bookedFor: $("#ob-booked").value || undefined,
  });
  for (const b of $("#ob-grid").children) b.disabled = false;
  if (!r) {
    setStatus($("#ob-status"), "Not saved. Try again, or add details instead.", "err");
    return;
  }
  outcomeBar(false);
  lastDuration = null;
  $("#ob-follow").value = "";
  $("#ob-date").value = "";
  $("#ob-booked").value = "";
  $("#call-phone").value = "";
  if ($("#ob-autonext").checked) {
    await loadNext(lead.id);
    return;
  }
  setActiveLead(null);
  go("followups");
}

/* Loads the best next lead from the queue onto this screen. Never dials: the caller taps Dial. */
async function loadNext(skipId = state.activeLead?.id ?? null) {
  const status = $("#call-next-status");
  if (isLive()) {
    setStatus(status, "End the current call first.", "err");
    return;
  }
  setStatus(status, "Finding your next lead…");
  try {
    const next = await nextLead(skipId);
    if (!next) {
      setActiveLead(null);
      setStatus(status, "No more leads ready to call right now. Check Queue for follow-ups later today.");
      return;
    }
    setActiveLead(next);
    setStatus(status, `Next up: ${next.business}. Check the prep below, then tap Dial.`, "ok");
  } catch (err) {
    setStatus(status, `Couldn't load the next lead: ${err.message}`, "err");
  }
}

/* Industry objections for the active lead, under the general ones. */
function showIndustryObjections() {
  const script = industryScript();
  const h = $("#ind-obj-h");
  const box = clear($("#ind-objections"));
  const items = state.activeLead ? script.objections : [];
  h.hidden = box.hidden = !items.length;
  if (!items.length) return;
  h.textContent = `${script.label}: they may also say…`;
  for (const o of items) box.append(objectionCard(o, "ind-obj"));
}

function objectionCard(o, prefix = "obj") {
  const id = `${prefix}-${o.id}`;
  const reply = el("div", { class: "reply", id, hidden: true },
    el("p", { class: "say", text: fill(o.say) }),
    el("p", { class: "then", text: o.then }));
  const btn = el("button", { type: "button", "aria-expanded": "false", "aria-controls": id, text: o.label });
  btn.addEventListener("click", () => {
    const open = btn.getAttribute("aria-expanded") !== "true";
    btn.setAttribute("aria-expanded", String(open));
    reply.hidden = !open;
    if (open) reply.querySelector(".say").textContent = fill(o.say);
  });
  return el("div", { class: "objection" }, btn, reply);
}

function setKbd(on) {
  state.shortcuts = on; // kept in memory only: the dashboard stores nothing in the browser
  $("#kbd-on").checked = on;
  $("#ob-keys").hidden = !on;
  [...$("#ob-grid").children].forEach((b, i) => {
    b.querySelector("kbd")?.toggleAttribute("hidden", !on);
    if (on) b.setAttribute("aria-keyshortcuts", String(i + 1));
    else b.removeAttribute("aria-keyshortcuts");
  });
  for (const [id, k] of [["#call-next", "n"], ["#call-toggle", "s"]]) {
    if (on) $(id).setAttribute("aria-keyshortcuts", k);
    else $(id).removeAttribute("aria-keyshortcuts");
  }
}

/* Fills [name] and, once a check has run this session, [grade] / [first finding]. */
function fill(text) {
  const c = state.lastCheck;
  const f = c?.findings?.[0];
  return text
    .replaceAll("[name]", state.me?.user?.first_name || "[your name]")
    .replaceAll("[grade]", c ? c.grade : "[grade]")
    .replaceAll("[first finding]", f ? f.title.toLowerCase() : "[first finding]")
    .replaceAll("[what it can lead to]", f ? f.leadsTo.charAt(0).toLowerCase() + f.leadsTo.slice(1).replace(/\.$/, "") : "[what it can lead to]");
}

function showStage(i, focus = false) {
  stage = Math.max(0, Math.min(STAGES.length - 1, i));
  const s = STAGES[stage];
  for (const [j, b] of [...$("#stages").children].entries()) {
    b.setAttribute("aria-selected", String(j === stage));
    b.classList.toggle("done", j < stage);
    b.tabIndex = j === stage ? 0 : -1;
    if (j === stage && focus) b.focus();
  }
  $("#say-panel").setAttribute("aria-labelledby", `stage-${s.id}`);
  $("#say-stage").textContent = ` · ${stage + 1} of ${STAGES.length} · ${s.label}`;
  $("#say-text").textContent = fill(s.id === "hook" && state.activeLead ? industryScript().hook : s.say);
  $("#say-then").textContent = s.then;
  $("#stage-prev").disabled = stage === 0;
  $("#stage-next").disabled = stage === STAGES.length - 1;
}

const fmt = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

export function initCall() {
  const tabs = $("#stages");
  STAGES.forEach((s, i) => {
    tabs.append(el("button", {
      type: "button", class: "stage", role: "tab", id: `stage-${s.id}`, "aria-controls": "say-panel",
      on: { click: () => showStage(i) },
    }, el("span", { class: "stage-dot", "aria-hidden": "true", text: String(i + 1) }), el("span", { class: "stage-label", text: s.label })));
  });
  tabs.addEventListener("keydown", (e) => {
    const k = { ArrowRight: 1, ArrowLeft: -1, Home: -99, End: 99 }[e.key];
    if (k === undefined) return;
    e.preventDefault();
    showStage(Math.abs(k) === 99 ? (k < 0 ? 0 : STAGES.length - 1) : stage + k, true);
  });
  $("#stage-prev").addEventListener("click", () => showStage(stage - 1));
  $("#stage-next").addEventListener("click", () => showStage(stage + 1));

  const box = $("#objections");
  for (const o of OBJECTIONS) box.append(objectionCard(o));

  dncRun = watchDnc($("#call-phone"), $("#call-dnc"));

  const grid = $("#ob-grid");
  Object.entries(state.me.outcomes).forEach(([v, label], i) => {
    grid.append(el("button", {
      type: "button", class: `btn ob-btn ob-${v}`, "data-outcome": v, "aria-keyshortcuts": String(i + 1),
      on: { click: () => chooseOutcome(v) },
    }, el("kbd", { class: "kbd-only", "aria-hidden": "true", text: String(i + 1) }), el("span", { text: label })));
  });
  $("#ob-details").addEventListener("click", () => {
    const lead = state.activeLead;
    outcomeBar(false);
    prefillLog({
      ...(lead ? leadToForm(lead) : {}), duration_sec: lastDuration ?? undefined,
      phone: lead ? lead.phone_display : $("#call-phone").value.trim() || undefined,
    });
  });
  $("#ob-skip").addEventListener("click", () => outcomeBar(false));
  // Capture phase, so on this screen N and S mean "next lead" and "start/end call" rather than
  // the palette's global jumps; a "g then s" jump that's already started is left to the palette.
  document.addEventListener("keydown", (e) => {
    if (!state.shortcuts || $("[data-view=call]").hidden || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (document.querySelector("dialog[open]") || chordPending()) return;
    const key = e.key.toLowerCase();
    if (!$("#outcome-bar").hidden) {
      const n = Number(e.key);
      const btn = Number.isInteger(n) && n >= 1 ? grid.children[n - 1] : null;
      if (!btn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      btn.click();
      return;
    }
    if (key === "s") {
      e.preventDefault();
      e.stopImmediatePropagation();
      $("#call-toggle").click();
    } else if (key === "n") {
      e.preventDefault();
      e.stopImmediatePropagation();
      loadNext();
    }
  }, true);
  setKbd(true);
  $("#kbd-on").addEventListener("change", (e) => setKbd(e.target.checked));
  $("#call-next").addEventListener("click", () => loadNext());
  initPrep();
  window.addEventListener("prepchange", () => {
    showIndustryObjections();
    showStage(stage);
  });

  $("#call-lead-clear").addEventListener("click", () => {
    setActiveLead(null);
    $("#call-phone").value = "";
    dncRun?.();
  });
  window.addEventListener("activelead", showActiveLead);

  const toggle = $("#call-toggle");
  toggle.addEventListener("click", () => {
    if (!tick) {
      startedAt = Date.now();
      $("#timer").textContent = "0:00";
      tick = setInterval(() => {
        $("#timer").textContent = fmt(Math.floor((Date.now() - startedAt) / 1000));
      }, 1000);
      toggle.textContent = "End call and log it";
      toggle.classList.add("live");
      $("#call-bar").classList.add("is-live");
      $("#call-hint").textContent = "Call in progress. Follow the script at your own pace.";
      outcomeBar(false);
      showStage(0);
      return;
    }
    clearInterval(tick);
    tick = null;
    const secs = Math.floor((Date.now() - startedAt) / 1000);
    toggle.textContent = "Start call";
    toggle.classList.remove("live");
    $("#call-bar").classList.remove("is-live");
    $("#call-hint").textContent = "The timer starts when they pick up. End the call to log it in one tap.";
    lastDuration = secs;
    outcomeBar(true);
  });
}

/* Re-render the current stage (a check may have filled in [grade] since last time). */
export function showCall() {
  showStage(stage);
  showActiveLead();
  if (state.activeLead && prepFor()?.lead?.id !== state.activeLead.id) loadPrep();
}
