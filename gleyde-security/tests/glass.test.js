// Shared glass design system (public/assets/css/glass.css + public/assets/js/glass.js):
// self-contained, cold palette, AA contrast on glass, and motion that can be switched off.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(SITE, "public/assets/css/glass.css"), "utf8");
const js = readFileSync(path.join(SITE, "public/assets/js/glass.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
const code = css.replace(/\/\*[\s\S]*?\*\//g, "");

const block = (selector) => {
  const start = code.indexOf(`${selector} {`);
  assert.ok(start >= 0, selector);
  const body = code.slice(start, code.indexOf("\n}", start));
  return Object.fromEntries([...body.matchAll(/--g-([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const light = block(":root");
const dark = { ...light, ...block(':root[data-theme="dark"]') };

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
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
const val = (t, k) => {
  assert.match(t[k] || "", /^#[0-9a-f]{6}$/i, `--${k} must be a hex colour`);
  return t[k];
};

describe("glass.css is self-contained", () => {
  test("no @import, no external URLs, no url() at all", () => {
    assert.doesNotMatch(code, /@import/);
    assert.doesNotMatch(code, /url\(/);
    assert.doesNotMatch(code, /https?:\/\//);
  });
  test("no gold or warm colours outside the status dots", () => {
    const rest = code.replace(/--g-(ok|warn|bad):[^;]+;/g, "");
    assert.equal(rest.match(/#(?:d4af6a|e3a93b|f2b33d|d4af37|c9a227|ffd700|b8860b|c98a1b)\b/gi), null);
  });
  test("ice blue and grayish blue are never text colours", () => {
    for (const m of code.matchAll(/(?:^|[\s;{])color:\s*([^;]+);/g)) {
      assert.ok(!/--g-(ice|ice-2|gray-blue|accent)\)/.test(m[1]), `text colour ${m[1]}`);
    }
  });
});

describe("glass.css contrast (WCAG 2.2 AA)", () => {
  for (const [name, t, worst] of [
    ["light", light, (cs) => cs.reduce((a, b) => (lum(a) < lum(b) ? a : b))],
    ["dark", dark, (cs) => cs.reduce((a, b) => (lum(a) > lum(b) ? a : b))],
  ]) {
    const backdrops = ["bg-1", "bg-2", "bg-3", "blob-1", "blob-2"].map((k) => val(t, k));
    const glass = over(val(t, "glass-rgb"), Number(t["glass-alpha"]), worst(backdrops));
    const surfaces = { glass, solid: val(t, "solid"), "solid-2": val(t, "solid-2"), ...Object.fromEntries(backdrops.map((b, i) => [`backdrop${i}`, b])) };

    test(`${name}: glass alpha token matches the glass colour`, () => {
      assert.match(t.glass, new RegExp(`${t["glass-alpha"]}\\)$`));
    });
    test(`${name}: every text token reaches 4.5:1 on glass over the worst backdrop, and on solids`, () => {
      for (const fg of ["strong", "text", "muted", "dim", "link"]) {
        for (const [bn, bg] of Object.entries(surfaces)) {
          const r = ratio(val(t, fg), bg);
          assert.ok(r >= 4.5, `${name} --g-${fg} on ${bn} ${bg}: ${r.toFixed(2)}:1`);
        }
      }
    });
    test(`${name}: focus ring and chart lines reach 3:1; primary button text 4.5:1`, () => {
      for (const [bn, bg] of Object.entries(surfaces)) {
        assert.ok(ratio(val(t, "ring"), bg) >= 3, `${name} ring on ${bn}`);
        assert.ok(ratio(val(t, "chart"), bg) >= 3, `${name} chart on ${bn}`);
      }
      for (const fill of ["primary", "primary-hover"]) assert.ok(ratio(val(t, "primary-ink"), val(t, fill)) >= 4.5, `${name} button on ${fill}`);
    });
  }
  test("the system-following dark block matches the explicit dark block", () => {
    const auto = block(':root[data-g-auto]:not([data-theme="light"])');
    for (const [k, v] of Object.entries(auto)) assert.equal(v, dark[k], `--${k}`);
  });
});

describe("glass motion and speed", () => {
  const reducedBlock = code.slice(code.indexOf("@media (prefers-reduced-motion: reduce)"));
  test("every animated class is switched off under prefers-reduced-motion", () => {
    assert.ok(reducedBlock.length > 0);
    for (const sel of [".g-page::before", ".g-rise > *", ".g-enter", ".g-fade", ".g-skel::after", ".g-spark"]) {
      assert.ok(reducedBlock.includes(sel), sel);
    }
    for (const sel of [".g-card.g-lift", ".g-hero::before", ".g-ring-bar", ".g-tab-pill", ".g-btn"]) assert.ok(reducedBlock.includes(sel), sel);
  });
  test("keyframes only move transform and opacity (plus the sparkline reveal clip)", () => {
    for (const m of code.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?\})\s*\}/g)) {
      for (const p of m[1].matchAll(/([a-z-]+)\s*:/g)) assert.ok(["transform", "opacity", "clip-path"].includes(p[1]), p[1]);
    }
  });
  test("no transition on box-shadow, filter or layout properties", () => {
    for (const m of code.matchAll(/transition:\s*([^;]+);/g)) {
      assert.doesNotMatch(m[1], /box-shadow|filter|top|left|height|margin|padding|all\b/, m[1]);
    }
  });
  test("solid surfaces drop the blur; reduced transparency and no-blur browsers get solid cards", () => {
    assert.match(code, /\.g-solid,\s*\.g-card\.g-solid\s*\{[^}]*backdrop-filter:\s*none/);
    assert.match(code, /@media \(prefers-reduced-transparency: reduce\)/);
    assert.match(code, /@supports not/);
  });
});

describe("glass.js is safe for the strict CSP", () => {
  test("no innerHTML, eval, storage, network or timers that poll", () => {
    for (const bad of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\(/, /new Function/, /localStorage/, /sessionStorage/, /\bfetch\(/, /XMLHttpRequest/, /setInterval/, /document\.cookie/]) {
      assert.doesNotMatch(js, bad);
    }
  });
  test("motion is skipped for reduced-motion users", () => {
    assert.match(js, /prefers-reduced-motion: reduce/);
  });
});
