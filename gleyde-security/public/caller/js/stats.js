/* Personal stats: dials, connects and bookings, funnel, weekly trend, best hours, personal
   bests, level and badges, and (when the admin has set a commission) estimated earnings.
   Callers only ever get their own numbers; the server refuses anyone else's. Admins can
   pick a caller to see theirs. */
import { api } from "./api.js";
import { state } from "./state.js";
import { badgeList, levelEmblem, trendChart } from "./art.js";
import { $, clear, el, fmtDay, money } from "./dom.js";

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "–");

function funnel(ol, f) {
  const steps = [
    { label: "Dials", n: f.calls },
    { label: "Connects", n: f.conversations, rate: pct(f.conversations, f.calls), of: "dials" },
    { label: "Free checks", n: f.checks, rate: pct(f.checks, f.conversations), of: "connects" },
    { label: "Bookings", n: f.audits, rate: pct(f.audits, f.conversations), of: "connects", gold: true },
  ];
  const max = Math.max(1, f.calls);
  clear(ol);
  for (const s of steps) {
    const bar = el("span", { class: "fn-bar", "aria-hidden": "true" });
    bar.style.width = `${Math.max(4, Math.round((s.n / max) * 100))}%`;
    ol.append(el("li", { class: s.gold ? "gold" : "" },
      el("span", { class: "fn-label", text: s.label }),
      el("span", { class: "fn-track", "aria-hidden": "true" }, bar),
      el("span", { class: "fn-num", text: String(s.n) }),
      el("span", { class: "fn-rate muted small", text: s.rate ? `${s.rate} of ${s.of}` : "" })));
  }
}

function hours(box, rows, best) {
  clear(box);
  const max = Math.max(1, ...rows.map((r) => r.calls));
  const top = new Set(best.map((b) => b.start));
  const list = el("ul", { class: "hours-list", "aria-label": "Calls and conversations by time of day" });
  for (const r of rows) {
    const calls = el("span", { class: "h-calls" });
    calls.style.height = `${Math.round((r.calls / max) * 100)}%`;
    const conv = el("span", { class: "h-conv" });
    conv.style.height = `${Math.round((r.conversations / max) * 100)}%`;
    list.append(el("li", { class: top.has(r.start) ? "best" : "" },
      el("span", { class: "h-col", "aria-hidden": "true" }, calls, conv),
      el("span", { class: "h-lab", "aria-hidden": "true", text: r.label.split("–")[0] }),
      el("span", { class: "sr-only", text: `${r.label}: ${r.calls} calls, ${r.conversations} conversations${top.has(r.start) ? ", one of your best windows" : ""}` })));
  }
  box.append(list);
}

function bests(ul, b, streak) {
  const items = [
    ["Most conversations in a day", b.conversationsInADay ? `${b.conversationsInADay.count}` : "–", b.conversationsInADay ? fmtDay(b.conversationsInADay.day) : "Not yet"],
    ["Most audits in a week", b.auditsInAWeek ? `${b.auditsInAWeek.count}` : "–", b.auditsInAWeek ? `Week of ${fmtDay(b.auditsInAWeek.week)}` : "Not yet"],
    ["Longest streak", `${streak.longest}`, `Current: ${streak.current} working day${streak.current === 1 ? "" : "s"}`],
    ["Best practice score", b.practiceScore === null ? "–" : `${b.practiceScore}`, b.practiceScore === null ? "Try practice mode" : "out of 100"],
  ];
  clear(ul).append(...items.map(([label, num, sub]) => el("li", {},
    el("span", { class: "best-num", text: num }), el("span", { class: "best-label", text: label }), el("span", { class: "muted small", text: sub }))));
}

function levelCard(box, level, totals, followups) {
  const fill = el("span", { class: "lvl-fill" });
  fill.style.width = `${Math.round(level.progress * 100)}%`;
  const next = level.next
    ? `Next: ${level.next.name} at ${level.next.audits} audits and ${level.next.conversations} conversations. You have ${totals.audits} and ${totals.conversations}.`
    : "You've reached the top level. Keep the standard high.";
  clear(box).append(
    el("div", { class: "lvl-head" }, levelEmblem(level),
      el("div", {}, el("p", { class: "eyebrow", text: `Level ${level.rank} of ${level.of}` }), el("p", { class: "lvl-name", text: level.name }))),
    el("div", {
      class: "lvl-bar lvl-bar-lg", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100",
      "aria-valuenow": String(Math.round(level.progress * 100)), "aria-label": level.next ? `Progress to ${level.next.name}` : "Top level",
    }, fill),
    el("p", { class: "muted small", text: next }),
    el("p", { class: "muted small", text: `Levels count audits booked and real conversations, never dial volume. Follow-ups on time: ${followups.onTime} of ${followups.done}.` }));
}

function earnings(box, e) {
  if (!e) {
    box.hidden = true;
    return;
  }
  clear(box).append(
    el("h3", { text: "Estimated earnings" }),
    el("ul", { class: "earn" },
      el("li", {}, el("span", { class: "earn-num", text: money(e.weekCents) }), el("span", { class: "muted small", text: `This week · ${e.weekAudits} audit${e.weekAudits === 1 ? "" : "s"}` })),
      el("li", {}, el("span", { class: "earn-num", text: money(e.monthCents) }), el("span", { class: "muted small", text: `This month · ${e.monthAudits} audit${e.monthAudits === 1 ? "" : "s"}` })),
      el("li", {}, el("span", { class: "earn-num", text: money(e.allCents) }), el("span", { class: "muted small", text: "All time" }))),
    el("p", { class: "muted small", text: `Estimate only, at ${money(e.perBookingCents)} per audit booked. Your actual pay is set by your agreement with Gleyde.` }));
  box.hidden = false;
}

function calling(ul, c, period) {
  const rate = (n) => (n === null ? "–" : `${n}%`);
  clear(ul).append(...[
    ["Dials", c.dials, `last ${period} days`],
    ["Connects", c.connects, `${rate(c.connectRate)} of dials`],
    ["Bookings", c.bookings, `${rate(c.bookingRate)} of connects`],
  ].map(([label, n, sub]) => el("li", { class: "tile" },
    el("span", { class: "tile-num", text: String(n) }), el("span", { class: "tile-label", text: label }), el("span", { class: "muted small", text: sub }))));
}

let pickerReady = false;
async function setupPicker() {
  if (pickerReady || state.me?.user?.role !== "admin") return;
  pickerReady = true;
  try {
    const r = await api.get("team");
    const sel = $("#st-caller");
    for (const p of r.people) if (p.id !== state.me.user.id) sel.append(el("option", { value: String(p.id), text: p.name }));
    $("#st-who").hidden = false;
  } catch {
    pickerReady = false;
  }
}

export async function loadStats() {
  const days = $("#st-period").querySelector("input:checked")?.value || "30";
  await setupPicker();
  const who = $("#st-caller").value;
  try {
    const r = await api.get(`stats?days=${encodeURIComponent(days)}${who ? `&caller=${encodeURIComponent(who)}` : ""}`);
    $("#h-stats").textContent = r.viewing ? `${r.viewing.name}'s stats` : "Your stats";
    $("#st-lede").textContent = r.viewing
      ? `You're viewing ${r.viewing.name}'s numbers as an admin.`
      : "Only your own numbers. Nobody else sees this page except an admin.";
    calling($("#st-calling"), r.calling, r.period);
    levelCard($("#st-level"), r.level, r.totals, r.followups);
    funnel($("#st-funnel"), r.funnel);
    earnings($("#st-earn"), r.earnings);
    trendChart($("#st-trend"), r.trend);
    $("#st-best").textContent = r.bestWindows.length
      ? `Your best time: ${r.bestWindows.map((b) => b.label).join(", ")} (last 90 days).`
      : "Log a few more calls and we'll show your best time of day.";
    hours($("#st-hours"), r.hours, r.bestWindows);
    bests($("#st-bests"), r.bests, r.streak);
    badgeList($("#st-badges"), r.badges);
  } catch (err) {
    clear($("#st-level")).append(el("p", { class: "banner banner-err", text: err.message }));
  }
}

export function initStats() {
  $("#st-period").addEventListener("change", loadStats);
  $("#st-caller").addEventListener("change", loadStats);
}
