// Caller dashboard colour theme (public/caller/caller.css): cold palette, WCAG 2.2 AA contrast
// in light and dark, and glass only on the overview screens.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(SITE, "public/caller/caller.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const glassCss = readFileSync(path.join(SITE, "public/assets/css/glass.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const html = readFileSync(path.join(SITE, "public/caller/index.html"), "utf8");

const tokens = (src, selector, prefix = "") => {
  const start = src.indexOf(`${selector} {`);
  assert.ok(start >= 0, selector);
  const body = src.slice(start, src.indexOf("\n}", start));
  return Object.fromEntries([...body.matchAll(new RegExp(`--${prefix}([a-z0-9-]+):\\s*([^;]+);`, "g"))].map((m) => [m[1], m[2].trim()]));
};
const light = tokens(css, ":root");
const dark = { ...light, ...tokens(css.slice(css.indexOf("@media (prefers-color-scheme: dark)")), ":root") };
const gLight = tokens(glassCss, ":root", "g-");
const gDark = { ...gLight, ...tokens(glassCss, ':root[data-theme="dark"]', "g-") };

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
const val = (t, k) => {
  assert.match(t[k] || "", /^#[0-9a-f]{6}$/i, `--${k} must be a hex colour`);
  return t[k];
};

describe("caller theme: contrast (WCAG 2.2 AA)", () => {
  for (const [name, t, g, pick] of [
    ["light", light, gLight, (a, b) => (lum(a) < lum(b) ? a : b)],
    ["dark", dark, gDark, (a, b) => (lum(a) > lum(b) ? a : b)],
  ]) {
    const worstBackdrop = ["bg-1", "bg-2", "bg-3", "blob-1", "blob-2"].map((k) => val(g, k)).reduce(pick);
    const surfaces = {
      bg: val(t, "bg"), s1: val(t, "s1"), s2: val(t, "s2"), s3: val(t, "s3"),
      glass: over(val(g, "glass-rgb"), Number(g["glass-alpha"]), worstBackdrop),
    };
    test(`${name}: text, links and status colours reach 4.5:1 on every surface, glass included`, () => {
      for (const fg of ["text", "text-hi", "text-muted", "text-dim", "gold", "gold-bright", "danger", "copper", "warn", "ok"]) {
        for (const [bn, bg] of Object.entries(surfaces)) {
          const r = ratio(val(t, fg), bg);
          assert.ok(r >= 4.5, `${name} --${fg} on ${bn} ${bg}: ${r.toFixed(2)}:1`);
        }
      }
    });
    test(`${name}: primary button text reaches 4.5:1 across its whole gradient; badges on the accent too`, () => {
      const stops = t["btn-fill"].match(/#[0-9a-f]{6}/gi);
      assert.ok(stops && stops.length >= 2);
      for (const s of stops) assert.ok(ratio(val(t, "on-acc"), s) >= 4.5, `${name} button text on ${s}`);
      assert.ok(ratio(val(t, "on-acc"), val(t, "gold")) >= 4.5, `${name} count badge`);
      assert.ok(ratio(val(t, "on-danger"), val(t, "danger")) >= 4.5, `${name} do-not-call chip`);
    });
  }
});

describe("caller theme: cold palette and glass placement", () => {
  test("in dark mode the shared glass tokens switch with the page (same values as glass.css dark)", () => {
    const callerDark = tokens(css.slice(css.indexOf("@media (prefers-color-scheme: dark)")), ":root", "g-");
    assert.ok(Object.keys(callerDark).length > 10);
    for (const [k, v] of Object.entries(callerDark)) assert.equal(v, gDark[k], `--g-${k}`);
  });
  test("no gold or warm brand colours left in the stylesheet or the page", () => {
    const warm = /#(?:d4af6a|e9cf96|a8823f|9c7136|f1dcaa|f6e4b4|15120c|8f6630)\b|rgba\(212,\s*175,\s*106/gi;
    assert.equal(css.match(warm), null);
    assert.equal(html.match(warm), null);
  });
  test("the page loads the shared glass stylesheet before its own", () => {
    assert.ok(html.indexOf("/assets/css/glass.css") > 0 && html.indexOf("/assets/css/glass.css") < html.indexOf("/caller/caller.css"));
    assert.match(html, /<body class="g-page">/);
  });
  test("blur is only on overview screens; working screens explicitly have none", () => {
    const glassRules = [...css.matchAll(/([^{}]+)\{[^}]*backdrop-filter:\s*blur/g)].map((m) => m[1]);
    assert.ok(glassRules.length > 0);
    for (const sel of glassRules) {
      for (const working of ["call", "followups", "log", "check", "admin", "practice"]) {
        assert.ok(!sel.includes(`[data-view="${working}"]`), `blur on ${working}: ${sel.trim()}`);
      }
    }
    assert.match(css, /\[data-view="call"\], \[data-view="followups"\][^{]*\{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;/);
  });
});
