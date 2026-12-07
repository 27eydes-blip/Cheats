// Gleyde glass: small motion helpers for the private dashboards (goes with /assets/css/glass.css).
// No dependencies, no network, no storage, no innerHTML. Only transform/opacity and CSS variables
// change, so nothing here causes layout jank. With prefers-reduced-motion, values appear at once.

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;
const fmt = new Intl.NumberFormat("en-US");

// Numbers count up from 0. Screen readers get the final value once, from a hidden copy inside
// the element, instead of hearing every step. Both live inside el, so lists stay valid.
export function countUp(el, to = Number(el.dataset.gCount), ms = 900) {
  if (!Number.isFinite(to)) return;
  const suffix = el.dataset.gSuffix || "";
  const final = fmt.format(to) + suffix;
  const shown = document.createElement("span");
  shown.setAttribute("aria-hidden", "true");
  const twin = document.createElement("span");
  twin.className = "g-sr";
  twin.textContent = final;
  el.replaceChildren(shown, twin);
  const show = (n) => { shown.textContent = fmt.format(n) + suffix; };
  if (reduced() || to === 0) return show(to);
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms);
    show(Math.round(to * (1 - Math.pow(1 - t, 3))));
    if (t < 1) requestAnimationFrame(step);
  };
  show(0);
  requestAnimationFrame(step);
}

// Children of .g-rise slide in one after another.
export function stagger(list) {
  [...list.children].forEach((child, i) => child.style.setProperty("--g-i", String(i)));
}

// Re-run an entrance animation (page and tab changes).
export function enter(el, cls = "g-enter") {
  el.classList.remove(cls);
  void el.offsetWidth; // restart the animation (one read, on a view change only)
  el.classList.add(cls);
}

// Progress ring: <svg class="g-ring" data-g-progress="64">.
export function ring(svg, pct = Number(svg.dataset.gProgress)) {
  const p = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  if (reduced()) return svg.style.setProperty("--g-p", String(p));
  requestAnimationFrame(() => requestAnimationFrame(() => svg.style.setProperty("--g-p", String(p))));
}

// Sparkline: <svg class="g-spark" viewBox="0 0 100 30" data-g-spark="3,5,4,8">.
const SVG = "http://www.w3.org/2000/svg";
export function sparkline(svg, values = String(svg.dataset.gSpark || "").split(",").map(Number)) {
  const v = values.filter(Number.isFinite);
  while (svg.firstChild) svg.firstChild.remove();
  if (v.length < 2) return;
  const [w, h, pad] = [100, 30, 2];
  const lo = Math.min(...v);
  const span = Math.max(...v) - lo || 1;
  const pts = v.map((n, i) => [(i / (v.length - 1)) * w, h - pad - ((n - lo) / span) * (h - pad * 2)]);
  const line = pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const fill = document.createElementNS(SVG, "polygon");
  fill.setAttribute("class", "g-spark-fill");
  fill.setAttribute("points", `0,${h} ${line} ${w},${h}`);
  const path = document.createElementNS(SVG, "polyline");
  path.setAttribute("class", "g-spark-line");
  path.setAttribute("points", line);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.append(fill, path);
}

// Hero parallax: the glow drifts a few pixels with the pointer. Mouse/trackpad only.
export function parallax(hero, range = 14) {
  if (reduced() || !finePointer()) return;
  let frame = 0;
  hero.addEventListener("pointermove", (e) => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const r = hero.getBoundingClientRect();
      hero.style.setProperty("--g-px", `${(((e.clientX - r.left) / r.width) - 0.5) * range}px`);
      hero.style.setProperty("--g-py", `${(((e.clientY - r.top) / r.height) - 0.5) * range}px`);
    });
  });
  hero.addEventListener("pointerleave", () => {
    hero.style.setProperty("--g-px", "0px");
    hero.style.setProperty("--g-py", "0px");
  });
}

// Tabs: slide the pill under the selected tab. The tabs keep their own ARIA and keyboard logic.
export function tabPill(tablist) {
  let pill = tablist.querySelector(".g-tab-pill");
  if (!pill) {
    pill = document.createElement("span");
    pill.className = "g-tab-pill";
    pill.setAttribute("aria-hidden", "true");
    tablist.prepend(pill);
  }
  const place = () => {
    const sel = tablist.querySelector('[aria-selected="true"]');
    if (!sel) return;
    tablist.style.setProperty("--g-tab-x", `${sel.offsetLeft}px`);
    tablist.style.setProperty("--g-tab-w", `${sel.offsetWidth}px`);
  };
  place();
  return place;
}

// Wire everything inside root that asks for it.
export function glassInit(root = document) {
  root.querySelectorAll(".g-rise").forEach(stagger);
  root.querySelectorAll("[data-g-count]").forEach((el) => countUp(el));
  root.querySelectorAll("[data-g-progress]").forEach((el) => ring(el));
  root.querySelectorAll("[data-g-spark]").forEach((el) => sparkline(el));
  root.querySelectorAll("[data-g-parallax]").forEach((el) => parallax(el));
  root.querySelectorAll(".g-tabs").forEach((el) => tabPill(el));
}
