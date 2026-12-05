/* Practice mode: role-play a call with a simulated business owner, then get scored.
   The conversation lives only in this page's memory and travels back to the server with
   each turn, sealed so it can't be tampered with. The server keeps only the five scores
   and a short summary. Spending caps are enforced on the server before every model call. */
import { api, ApiError } from "./api.js";
import { $, clear, el, fmtTime, setStatus, showFieldErrors, svg } from "./dom.js";
import { RING, sweepRing } from "./ring.js";
import { markStale } from "./state.js";

const AREAS = [
  ["opening", "Opening"],
  ["permission", "Permission"],
  ["honesty", "Honesty"],
  ["objections", "Objection handling"],
  ["next_step", "Next step"],
];
const STAGE_LABEL = { opening: "Opening", permission: "Asking permission", objection: "Handling the objection", next_step: "Next step" };

const call = { scenario: null, history: [], seal: null, busy: false };
let info = null;

function renderLog() {
  const ol = clear($("#pr-log"));
  if (!call.history.length) {
    ol.append(el("li", { class: "convo-hint muted small", text: "The owner has just picked up. Say your opening line." }));
  }
  for (const h of call.history) {
    ol.append(el("li", { class: `bubble ${h.role}` },
      el("span", { class: "sr-only", text: h.role === "caller" ? "You: " : "Owner: " }),
      el("span", { text: h.text })));
  }
  $("#pr-score").disabled = call.busy || call.history.length < 4;
  $("#pr-send").disabled = call.busy || !info?.enabled || call.history.length / 2 >= info.maxTurns;
}

function usageText(u) {
  if (!u) return "";
  return `${u.remainingToday} of ${u.dailyCap} practice turns left today. Each line you send and each score uses one.`;
}

function reset() {
  call.history = [];
  call.seal = null;
  $("#pr-msg").value = "";
  setStatus($("#pr-status"), "");
  showFieldErrors($("#pr-form"), "pr", {});
  renderLog();
}

function busy(on, message = "") {
  call.busy = on;
  $("#pr-card").setAttribute("aria-busy", String(on));
  setStatus($("#pr-status"), message);
  renderLog();
}

function bumpUsage() {
  if (!info?.usage) return;
  info.usage.remainingToday = Math.max(0, info.usage.remainingToday - 1);
  $("#pr-usage").textContent = usageText(info.usage);
}

function failed(err) {
  if (err instanceof ApiError && err.status === 403) reset();
  setStatus($("#pr-status"), err.message, "err");
}

async function send(e) {
  e.preventDefault();
  const msg = $("#pr-msg").value.trim();
  if (!msg) {
    showFieldErrors($("#pr-form"), "pr", { message: "Type what you'd say." });
    return;
  }
  if (!call.scenario) {
    setStatus($("#pr-status"), "Pick who you're calling first.", "err");
    return;
  }
  showFieldErrors($("#pr-form"), "pr", {});
  busy(true, "The owner is thinking…");
  try {
    const r = await api.post("practice/turn", { scenario: call.scenario, history: call.history, seal: call.seal, message: msg });
    call.history = r.history;
    call.seal = r.seal;
    $("#pr-msg").value = "";
    bumpUsage();
    busy(false, r.turnsLeft > 0 ? "" : "That's the end of the call. Get your score.");
    $("#pr-msg").focus();
  } catch (err) {
    busy(false);
    failed(err);
  }
}

function scoreRing(overall) {
  const fill = svg("circle", { class: "ring-fill", cx: 60, cy: 60, r: 52, stroke: "url(#g-gold)", "stroke-dasharray": RING.toFixed(1), "stroke-dashoffset": RING.toFixed(1) });
  const box = el("div", { class: "ring-wrap ring-sm" },
    svg("svg", { class: "ring", viewBox: "0 0 120 120", "aria-hidden": "true", focusable: "false" },
      svg("circle", { class: "ring-track", cx: 60, cy: 60, r: 52 }), fill),
    el("div", { class: "ring-label" }, el("span", { class: "ring-num", text: String(overall) }), el("span", { class: "ring-of", text: "of 100" })));
  sweepRing(fill, overall / 100);
  return box;
}

function showResult(card) {
  const art = clear($("#pr-result"));
  const bars = el("ul", { class: "score-bars" }, ...AREAS.map(([k, label]) => {
    const fill = el("span", { class: "sb-fill" });
    fill.style.width = `${card.scores[k] * 10}%`;
    return el("li", {},
      el("span", { class: "sb-label", text: label }),
      el("span", { class: "sb-track", "aria-hidden": "true" }, fill),
      el("span", { class: "sb-num", text: `${card.scores[k]}/10` }));
  }));
  art.append(
    el("h3", { id: "pr-result-h", text: "Your score" }),
    el("div", { class: "pr-score-head" }, scoreRing(card.overall), el("p", { class: "pr-summary", text: card.summary || "Scored." })),
    card.fix ? el("div", { class: "fix-line" }, el("h4", { text: "What to fix" }), el("p", { text: card.fix })) : "",
    bars,
    card.tips.length ? el("div", {}, el("h4", { text: "Try this next time" }), el("ul", { class: "tips" }, ...card.tips.map((t) => el("li", { text: t })))) : "",
    card.strong.length
      ? el("div", { class: "strong-version" }, el("h4", { text: "What a strong version sounds like" }),
        el("ol", {}, ...card.strong.map((s) => el("li", {}, el("span", { class: "eyebrow", text: STAGE_LABEL[s.stage] || s.stage }), el("p", { class: "say", text: s.line })))))
      : "",
    el("p", { class: "muted small", text: "Saved: these five scores, the summary and what to fix. The conversation itself has been discarded." }),
  );
  art.hidden = false;
  art.focus();
}

async function score() {
  busy(true, "Scoring your call…");
  try {
    const r = await api.post("practice/score", { scenario: call.scenario, history: call.history, seal: call.seal });
    bumpUsage();
    reset();
    busy(false, "Scored.");
    showResult(r.card);
    markStale("stats");
    loadRecent();
  } catch (err) {
    busy(false);
    failed(err);
  }
}

function recentList(rows) {
  const ul = clear($("#pr-recent"));
  if (!rows.length) {
    ul.append(el("li", { class: "empty", text: "No practice calls yet." }));
    return;
  }
  for (const r of rows) {
    ul.append(el("li", {},
      el("strong", { text: `${r.overall}/100` }), ` · ${r.scenario} · honesty ${r.honesty}/10 · ${fmtTime(r.created_at)}`,
      r.summary ? el("p", { class: "muted small", text: r.summary }) : null,
      r.fix ? el("p", { class: "small", text: `Fix next: ${r.fix}` }) : null));
  }
}

async function loadRecent() {
  try {
    const r = await api.get("practice");
    info = r;
    recentList(r.recent);
    $("#pr-usage").textContent = usageText(r.usage);
  } catch {
    /* the list is a nicety */
  }
}

export async function loadPractice() {
  try {
    info = await api.get("practice");
  } catch (err) {
    $("#pr-off").textContent = err.message;
    $("#pr-off").hidden = false;
    return;
  }
  const off = $("#pr-off");
  off.hidden = info.enabled;
  off.textContent = info.enabled ? "" : info.reason;
  $("#pr-card").classList.toggle("is-off", !info.enabled);
  for (const n of [$("#pr-msg"), $("#pr-new")]) n.disabled = !info.enabled;
  const fs = $("#pr-scenarios");
  if (!fs.querySelector("input")) {
    info.scenarios.forEach((s, i) => {
      const id = `pr-sc-${s.id}`;
      const input = el("input", { type: "radio", name: "scenario", value: s.id, id, checked: i === 0 && !call.scenario });
      fs.append(el("label", { class: "chip", for: id }, input, el("span", { text: s.label })));
    });
    call.scenario ||= info.scenarios[0]?.id || null;
  }
  blurbs = new Map(info.scenarios.map((s) => [s.id, s.blurb || ""]));
  showBlurb();
  for (const i of fs.querySelectorAll("input")) i.disabled = !info.enabled;
  $("#pr-usage").textContent = usageText(info.usage);
  recentList(info.recent);
  renderLog();
}

let blurbs = new Map();
function showBlurb() {
  $("#pr-blurb").textContent = blurbs.get(call.scenario) || "";
}

export function initPractice() {
  $("#pr-scenarios").addEventListener("change", () => setTimeout(showBlurb));
  $("#pr-form").addEventListener("submit", send);
  $("#pr-score").addEventListener("click", score);
  $("#pr-new").addEventListener("click", () => {
    reset();
    $("#pr-result").hidden = true;
    $("#pr-msg").focus();
  });
  $("#pr-scenarios").addEventListener("change", (e) => {
    const next = e.target.value;
    if (call.history.length && !confirm("Switch owner? This practice call will end without a score.")) {
      const back = $(`#pr-sc-${CSS.escape(call.scenario)}`);
      if (back) back.checked = true;
      return;
    }
    call.scenario = next;
    reset();
  });
  $("#pr-msg").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $("#pr-form").requestSubmit();
    }
  });
}
