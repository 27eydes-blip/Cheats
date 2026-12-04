/* Weekly recap: last week's numbers against the week before, highlights and one tip. */
import { api } from "./api.js";
import { $, clear, el, fmtDay } from "./dom.js";
import { addDays } from "./state.js";

let week = null; // Monday being shown; null = last week (server default)
let latest = null; // the newest week the server will show

function delta(now, before) {
  const d = now - before;
  if (!d) return el("span", { class: "delta same", text: "same as the week before" });
  return el("span", { class: `delta ${d > 0 ? "up" : "down"}`, text: `${d > 0 ? "+" : "−"}${Math.abs(d)} on the week before` });
}

export async function loadRecap() {
  const body = $("#rc-body");
  try {
    const r = await api.get(`recap${week ? `?week=${encodeURIComponent(week)}` : ""}`);
    week = r.week;
    latest ||= r.week;
    $("#rc-week").textContent = `${r.current ? "This week so far" : "Weekly recap"} · ${fmtDay(r.week)} to ${fmtDay(r.end)}`;
    const n = r.numbers;
    const p = r.previous;
    const rows = [
      ["Audits booked", n.audits, p.audits, true],
      ["Conversations", n.conversations, p.conversations],
      ["Free checks", n.checks, p.checks],
      ["Calls", n.calls, p.calls],
    ];
    clear(body).append(
      el("ul", { class: "rc-nums" }, ...rows.map(([label, a, b, gold]) => el("li", { class: gold ? "gold" : "" },
        el("span", { class: "rc-num", text: String(a) }), el("span", { class: "rc-label", text: label }), delta(a, b)))),
      el("h3", { text: "Highlights" }),
      r.highlights.length
        ? el("ul", { class: "rc-highlights" }, ...r.highlights.map((h) => el("li", { text: h })))
        : el("p", { class: "muted", text: "A quiet week. That's fine. Every week is a fresh start." }),
      el("div", { class: "tip" }, el("p", { class: "eyebrow", text: "One thing to try" }), el("p", { text: r.tip })),
      r.practiceAverage !== null ? el("p", { class: "muted small", text: `Average practice score: ${r.practiceAverage} out of 100.` }) : "",
    );
    $("#rc-next").hidden = r.week >= latest;
  } catch (err) {
    clear(body).append(el("p", { class: "banner banner-err", text: err.message }));
  }
}

export function initRecap() {
  $("#rc-prev").addEventListener("click", () => {
    if (!week) return;
    week = addDays(week, -7);
    loadRecap();
  });
  $("#rc-next").addEventListener("click", () => {
    if (!week) return;
    week = addDays(week, 7);
    loadRecap();
  });
}
