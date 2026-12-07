// Command Center on the shared glass layer: its text tokens stay WCAG 2.2 AA on the new moving
// backdrop (which can show through anywhere) and on glass over it, in light and dark.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const cc = strip(readFileSync(path.join(SITE, "public/command/cc.css"), "utf8"));
const glass = strip(readFileSync(path.join(SITE, "public/assets/css/glass.css"), "utf8"));
const html = readFileSync(path.join(SITE, "public/command/index.html"), "utf8");

const blocks = (src, selector) => {
  const out = {};
  let at = 0;
  for (;;) {
    const start = src.indexOf(`${selector} {`, at);
    if (start < 0) return out;
    const body = src.slice(start, src.indexOf("\n}", start));
    for (const m of body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
    at = start + 1;
  }
};
// Every top-level ":root {" in cc.css (the palette, then the glass-layer overrides), in order.
const ccLight = blocks(cc, "\n:root");
const ccDark = { ...ccLight, ...blocks(cc, ':root[data-theme="dark"]') };
const gLight = { ...blocks(glass, "\n:root"), ...Object.fromEntries(Object.entries(ccLight).filter(([k]) => k.startsWith("g-"))) };
const gDark = { ...gLight, ...blocks(glass, ':root[data-theme="dark"]') };

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const lum = (h) => {
  const c = rgb(h).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const over = (top, alpha, under) => hex(rgb(top).map((v, i) => v * alpha + rgb(under)[i] * (1 - alpha)));
const resolve = (t, k) => {
  let x = t[k];
  for (let i = 0; i < 5 && /^var\(--/.test(x || ""); i++) x = t[x.slice(6, -1)];
  assert.match(x || "", /^#[0-9a-f]{6}$/i, `--${k} must resolve to a hex colour`);
  return x;
};

describe("Command Center glass layer", () => {
  test("the page loads the shared glass stylesheet first and uses its backdrop", () => {
    const g = html.indexOf("/assets/css/glass.css");
    assert.ok(g > 0 && g < html.indexOf("/command/cc.css"));
    assert.match(html, /<body class="g-page">/);
  });
  for (const [name, t, g, pick] of [
    ["light", ccLight, gLight, (a, b) => (lum(a) < lum(b) ? a : b)],
    ["dark", ccDark, gDark, (a, b) => (lum(a) > lum(b) ? a : b)],
  ]) {
    test(`${name}: every text token reaches 4.5:1 on the backdrop and on glass over its worst spot`, () => {
      const backdrop = ["g-bg-1", "g-bg-2", "g-bg-3", "g-blob-1", "g-blob-2"].map((k) => resolve(g, k));
      const surfaces = [...backdrop, over(resolve(g, "g-glass-rgb"), Number(g["g-glass-alpha"]), backdrop.reduce(pick))];
      for (const fg of ["strong", "text", "muted", "dim", "link"]) {
        for (const bg of surfaces) {
          const r = ratio(resolve(t, fg), bg);
          assert.ok(r >= 4.5, `${name} --${fg} on ${bg}: ${r.toFixed(2)}:1`);
        }
      }
    });
  }
});
