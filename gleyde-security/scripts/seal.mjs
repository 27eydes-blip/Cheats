/* The Gleyde Seal: one source of truth for the logo's geometry.
   A diamond frame with a woven rope border, guilloche engraving and a cut-gem centre.
   Every function returns SVG markup for viewBox="0 0 120 120". No inline styles (the CSP forbids them). */

const f2 = (n) => n.toFixed(2);
export const D = (r) => `M60 ${60 - r} ${60 + r} 60 60 ${60 + r} ${60 - r} 60Z`;

/* A diamond of L1 radius r whose edge ripples with m waves (plus a faint 4-fold harmonic). */
export const wave = (r, a, m, ph, n = 240) => {
  let d = "";
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    const k = (r + a * Math.sin(m * t + ph) + a * 0.18 * Math.sin(4 * t - ph)) / (Math.abs(c) + Math.abs(s));
    d += (i ? "L" : "M") + f2(60 + k * c) + " " + f2(60 + k * s);
  }
  return d + "Z";
};

const GEM = ["#FFF1CF", "#E2C27F", "#9C7838", "#C9A25A"];
export const gem = (r, colour = true) => {
  const T = [60, 60 - r], R = [60 + r, 60], B = [60, 60 + r], L = [60 - r, 60], C = [60, 60];
  return [[T, L, C], [T, R, C], [R, B, C], [B, L, C]]
    .map((p, i) => `<polygon points="${p.map((q) => q.join(" ")).join(" ")}" fill="${colour ? GEM[i] : "currentColor"}"/>`)
    .join("");
};

export const goldGradient = (id) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="20" y1="6" x2="100" y2="114"><stop offset="0" stop-color="#F8E9C3"/><stop offset=".3" stop-color="#E9CF96"/><stop offset=".55" stop-color="#D4AF6A"/><stop offset=".8" stop-color="#A8823F"/><stop offset="1" stop-color="#6E5326"/></linearGradient>`;

/* Small mark (header, favicon, anything under ~48px): heavy frame, two waves, gem. */
export const sealSmall = ({ ink = "currentColor", gemColour = true, anim = false } = {}) => {
  const a = (cls) => (anim ? ` class="${cls}" pathLength="1"` : "");
  return `<path${a("seal-fr")} d="${D(46)}" fill="none" stroke="${ink}" stroke-width="7"/>` +
    [wave(33, 2.6, 8, 0, 96), wave(24, 2.6, 8, Math.PI, 96)].map((d) => `<path${a("seal-wv")} d="${d}" fill="none" stroke="${ink}" stroke-width="3.2"/>`).join("") +
    `<g${anim ? ' class="seal-gem"' : ""}>${gem(11, gemColour)}</g>`;
};

/* Full engraving (footer, social images, print): frame, rope, inner frame, 26 hairlines, ring, gem. */
export const sealFull = ({ ink = "currentColor", line = 0.5, anim = false, gemColour = true } = {}) => {
  const a = (cls) => (anim ? ` class="${cls}" pathLength="1"` : "");
  const lines = [];
  for (let i = 0; i < 13; i++) {
    const r = 17 + i * 1.95;
    lines.push(wave(r, 2.1, 12, i * 0.24), wave(r, 2.1, 12, Math.PI - i * 0.24));
  }
  return `<g${anim ? ' class="seal-all"' : ""}>` +
    `<path${a("seal-fr")} d="${D(50)}" fill="none" stroke="${ink}" stroke-width="2.4"/>` +
    [0, Math.PI].map((p) => `<path${a("seal-rope")} d="${wave(47.6, 1.15, 44, p, 480)}" fill="none" stroke="${ink}" stroke-width="${f2(line * 0.9)}"/>`).join("") +
    `<path${a("seal-fr2")} d="${D(45)}" fill="none" stroke="${ink}" stroke-width="1"/>` +
    `<g class="seal-lines">${lines.map((d) => `<path${a("seal-ln")} d="${d}" fill="none" stroke="${ink}" stroke-width="${line}"/>`).join("")}</g>` +
    `<path${a("seal-ring")} d="${D(12.6)}" fill="none" stroke="${ink}" stroke-width=".8"/>` +
    `<g${anim ? ' class="seal-gem"' : ""}>${gem(9.6, gemColour)}</g></g>`;
};

/* Favicon / app icon: the small mark in gold on a near-black rounded tile. */
export const iconSvg = ({ rounded = true } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs>${goldGradient("g")}</defs>` +
  `<rect width="120" height="120"${rounded ? ' rx="26"' : ""} fill="#0a0a0b"/>` +
  `<g transform="translate(60 60) scale(.8) translate(-60 -60)">${sealSmall({ ink: "url(#g)" })}</g></svg>`;
