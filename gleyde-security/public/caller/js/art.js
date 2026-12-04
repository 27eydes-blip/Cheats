/* Gold artwork drawn in SVG and CSS: initials avatars, badge medallions, level emblems and
   the weekly trend chart. Everything is built with createElementNS, never from markup. */
import { clear, el, svg } from "./dom.js";

export function setAvatar(node, initials) {
  if (!node) return;
  node.textContent = initials || "";
}

/* One small glyph per badge, drawn on a 48x48 grid inside the medallion. */
const GLYPHS = {
  "first-audit": ["M17 25l5 5 10-11"],
  "on-time": ["M24 14v10l6 4", "M24 34a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z"],
  reliable: ["M15 25l5 5 13-13", "M15 33h18"],
  "clean-record": ["M24 13l9 4v6c0 6-4 10-9 12-5-2-9-6-9-12v-6l9-4Z"],
  "honest-closer": ["M16 30l8-14 8 14", "M19 25h10"],
  consistent: ["M14 32h4v-6h4v-6h4v-6h4v18"],
  practiced: ["M15 15h18v12H21l-6 5V15Z"],
};

export function badgeArt(b) {
  const earned = b.earned;
  const hex = "M24 3 42 13.5v21L24 45 6 34.5v-21Z";
  const glyph = (GLYPHS[b.id] || ["M24 16v16M16 24h16"]).map((d) => svg("path", { d, class: "badge-glyph" }));
  return svg("svg", { viewBox: "0 0 48 48", class: `badge-art${earned ? " on" : ""}`, "aria-hidden": "true", focusable: "false" },
    svg("path", { d: hex, fill: earned ? "url(#g-gold)" : "url(#g-locked)" }),
    svg("path", { d: "M24 7.5 38.5 16v16L24 40.5 9.5 32V16Z", fill: earned ? "url(#g-gold-soft)" : "#1a1917", class: "badge-inner" }),
    ...glyph);
}

export function badgeList(ul, badges) {
  clear(ul);
  for (const b of badges) {
    ul.append(el("li", { class: `badge-item${b.earned ? " earned" : ""}` },
      badgeArt(b),
      el("div", {},
        el("p", { class: "badge-name", text: b.name }),
        el("p", { class: "muted small", text: b.about }),
        b.earned
          ? el("p", { class: "badge-state", text: "Earned" })
          : el("p", { class: "badge-state muted", text: `${b.have} of ${b.need}` }))));
  }
}

/* Level emblem: a shield with one chevron per level. */
export function levelEmblem(level) {
  const chevrons = [];
  for (let i = 0; i < level.rank; i++) {
    const y = 31 - i * 5;
    chevrons.push(svg("path", { d: `M15 ${y}l9-5 9 5`, class: "lvl-chev" }));
  }
  return svg("svg", { viewBox: "0 0 48 48", class: "lvl-art", "aria-hidden": "true", focusable: "false" },
    svg("path", { d: "M24 3l18 7v12c0 11-8 19-18 23C14 41 6 33 6 22V10l18-7Z", fill: "url(#g-gold)" }),
    svg("path", { d: "M24 7.5l14 5.5v9c0 9-6 15.5-14 19-8-3.5-14-10-14-19v-9l14-5.5Z", fill: "url(#g-gold-soft)" }),
    ...chevrons);
}

/* "Closer · 60% of the way to Pro" with the emblem and a progress bar. */
export function levelLine(node, level, { bar = false } = {}) {
  if (!node || !level) return;
  clear(node);
  const text = level.next
    ? `${level.name} · ${Math.round(level.progress * 100)}% of the way to ${level.next.name}`
    : `${level.name} · top level`;
  node.append(levelEmblem(level), el("span", { text }));
  if (bar) {
    const fill = el("span", { class: "lvl-fill" });
    fill.style.width = `${Math.round(level.progress * 100)}%`;
    node.append(el("span", { class: "lvl-bar", "aria-hidden": "true" }, fill));
  }
}

/* Weekly trend: two lines (conversations, audits booked) over the last weeks, with a
   screen-reader table holding the same numbers. */
export function trendChart(box, weeks) {
  clear(box);
  const W = 320;
  const H = 140;
  const pad = { l: 26, r: 10, t: 12, b: 24 };
  const max = Math.max(4, ...weeks.map((w) => w.conversations));
  const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, weeks.length - 1);
  const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const grid = [0, 0.5, 1].map((f) => {
    const v = Math.round(max * f);
    return [svg("line", { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: "ch-grid" }), svg("text", { x: pad.l - 6, y: y(v) + 4, class: "ch-axis", "text-anchor": "end" }, document.createTextNode(String(v)))];
  }).flat();
  const line = (key, cls) => {
    const pts = weeks.map((w, i) => `${x(i).toFixed(1)},${y(w[key]).toFixed(1)}`).join(" ");
    return [
      svg("polyline", { points: pts, class: `ch-line ${cls}` }),
      ...weeks.map((w, i) => svg("circle", { cx: x(i).toFixed(1), cy: y(w[key]).toFixed(1), r: i === weeks.length - 1 ? 3.6 : 2.4, class: `ch-dot ${cls}` })),
    ];
  };
  const area = svg("polygon", {
    class: "ch-area",
    points: `${x(0)},${y(0)} ${weeks.map((w, i) => `${x(i).toFixed(1)},${y(w.conversations).toFixed(1)}`).join(" ")} ${x(weeks.length - 1)},${y(0)}`,
  });
  const labels = weeks.map((w, i) => ((weeks.length - 1 - i) % 2 === 0
    ? svg("text", { x: x(i), y: H - 6, class: "ch-axis", "text-anchor": i === weeks.length - 1 ? "end" : "middle" }, document.createTextNode(i === weeks.length - 1 ? "This wk" : w.week.slice(5).replace("-", "/")))
    : null));
  box.append(
    svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", "aria-hidden": "true", focusable: "false" }, ...grid, area, ...line("conversations", "conv"), ...line("audits", "aud"), ...labels),
    el("p", { class: "legend small" }, el("span", { class: "key conv" }), "Conversations ", el("span", { class: "key aud" }), "Audits booked"),
    el("div", { class: "sr-only" }, el("table", {},
      el("caption", { text: "Conversations and audits booked per week" }),
      el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Week starting" }), el("th", { scope: "col", text: "Conversations" }), el("th", { scope: "col", text: "Audits booked" }))),
      el("tbody", {}, ...weeks.map((w) => el("tr", {}, el("th", { scope: "row", text: w.week }), el("td", { text: w.conversations }), el("td", { text: w.audits })))))),
  );
}
