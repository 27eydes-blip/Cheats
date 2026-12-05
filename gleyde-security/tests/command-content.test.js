/* Offline checks of the Command Center's static content and pages: every system and
   runbook carries a real "Last verified" date, no person's email or secret-looking value
   is written into the content, and the pages keep to the strict CSP (no inline scripts
   or styles). */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { SYSTEMS } from "../public/command/js/content/systems.js";
import { RUNBOOKS, STALE_DAYS, ageDays, isStale } from "../public/command/js/content/runbooks.js";
import { CHECKLIST } from "../public/command/js/content/checklist.js";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CMD = path.join(SITE, "public", "command");
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = path.join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(CMD).filter((f) => /\.(html|css|js)$/.test(f));
const read = (p) => readFileSync(p, "utf8");
const rel = (p) => path.relative(SITE, p);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

describe("Command Center content", () => {
  test("every system and runbook has a valid Last verified date that is not in the future", () => {
    for (const item of [...SYSTEMS, ...RUNBOOKS]) {
      assert.match(item.lastVerified || "", DATE, `${item.id} lastVerified`);
      assert.ok(!Number.isNaN(Date.parse(item.lastVerified)), item.id);
      assert.ok(Date.parse(item.lastVerified) <= Date.now() + 86_400_000, `${item.id} is dated in the future`);
    }
  });

  test("ids are unique and every runbook link resolves", () => {
    const sys = SYSTEMS.map((s) => s.id);
    const books = RUNBOOKS.map((r) => r.id);
    assert.equal(new Set(sys).size, sys.length);
    assert.equal(new Set(books).size, books.length);
    for (const s of SYSTEMS) for (const r of s.runbooks) assert.ok(books.includes(r), `${s.id} -> ${r}`);
    for (const r of RUNBOOKS) assert.ok(!r.system || sys.includes(r.system), `${r.id} -> ${r.system}`);
    const items = CHECKLIST.map((c) => c.id);
    assert.equal(new Set(items).size, items.length);
  });

  test("the staleness warning trips after the threshold", () => {
    const now = Date.parse("2026-12-05");
    assert.equal(ageDays("2026-12-05", now), 0);
    assert.equal(isStale("2026-11-05", now), false);
    assert.equal(isStale("2026-11-01", now), true);
    assert.equal(STALE_DAYS, 30);
  });

  test("no personal email addresses: only the company's own role addresses", () => {
    const ALLOWED = new Set(["hello@gleyde.com", "chat@gleyde.com"]);
    for (const f of files) {
      for (const m of read(f).matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[a-z]{2,}/g)) {
        assert.ok(ALLOWED.has(m[0].toLowerCase()), `${rel(f)} contains ${m[0]}`);
      }
    }
  });

  test("no secret-looking values (keys, tokens, long hex or base64 blobs)", () => {
    const BAD = [
      /\bsk-ant-[A-Za-z0-9_-]{10,}/, /\bre_[A-Za-z0-9]{16,}/, /\b0x4AAAAAA[A-Za-z0-9_-]{10,}/,
      /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_[A-Za-z0-9_]{20,}/, /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\b[A-Za-z0-9+/]{40,}={0,2}(?![A-Za-z0-9+/])/,
      /\b[0-9a-f]{32,}\b/i,
    ];
    for (const f of files.filter((x) => !x.includes(`${path.sep}fonts${path.sep}`))) {
      const text = read(f);
      for (const re of BAD) assert.ok(!re.test(text), `${rel(f)} matches ${re}`);
    }
  });

  test("pages keep to the strict CSP: no inline scripts, inline styles or inline handlers", () => {
    for (const f of files.filter((x) => x.endsWith(".html"))) {
      const text = read(f);
      for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        assert.match(m[1], /\bsrc=/, `${rel(f)} has an inline script`);
        assert.equal(m[2].trim(), "", `${rel(f)} has script body`);
      }
      assert.ok(!/<style\b/i.test(text), `${rel(f)} has a <style> block`);
      assert.ok(!/\sstyle\s*=/i.test(text), `${rel(f)} has a style attribute`);
      assert.ok(!/\son[a-z]+\s*=/i.test(text), `${rel(f)} has an inline event handler`);
      assert.ok(!/javascript:/i.test(text), `${rel(f)} has a javascript: URL`);
    }
  });

  test("scripts never inject HTML strings", () => {
    for (const f of files.filter((x) => x.endsWith(".js"))) {
      const text = read(f);
      assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write/.test(text), `${rel(f)} writes HTML`);
      assert.ok(!/\beval\(|new Function\(/.test(text), `${rel(f)} evaluates code`);
    }
  });
});

/* Colour contrast of the design tokens, read from the stylesheet itself (WCAG 2.2 AA).
   axe can't always judge text on frosted glass, so the token pairs are checked here directly. */
describe("Command Center colour tokens", () => {
  const css = read(path.join(CMD, "cc.css"));
  const block = (selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, selector);
    const body = css.slice(start, css.indexOf("\n}", start));
    return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  };
  const light = block(":root");
  const dark = { ...light, ...block(':root[data-theme="dark"]') };
  const resolve = (t, v) => {
    let x = t[v];
    for (let i = 0; i < 5 && /^var\(--/.test(x || ""); i++) x = t[x.slice(6, -1)];
    assert.match(x || "", /^#[0-9a-f]{6}$/i, `--${v} must resolve to a hex colour`);
    return x;
  };
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const BGS = ["bg", "bg-2", "surface", "surface-2", "surface-3", "input"];

  for (const [name, t] of [["light", light], ["dark", dark]]) {
    test(`${name}: every text token reaches 4.5:1 on every background`, () => {
      for (const fg of ["strong", "text", "muted", "dim", "link"]) {
        for (const bg of BGS) {
          const r = ratio(resolve(t, fg), resolve(t, bg));
          assert.ok(r >= 4.5, `${name} --${fg} on --${bg}: ${r.toFixed(2)}:1`);
        }
      }
    });
    test(`${name}: focus ring reaches 3:1, and the primary button's text 4.5:1`, () => {
      for (const bg of BGS) assert.ok(ratio(resolve(t, "ring"), resolve(t, bg)) >= 3, `${name} --ring on --${bg}`);
      for (const fill of ["accent", "accent-hover"]) assert.ok(ratio(resolve(t, "accent-ink"), resolve(t, fill)) >= 4.5, `${name} button on --${fill}`);
    });
  }

  test("the navy sidebar's text reaches 4.5:1, even on the active row", () => {
    for (const fg of ["side-text", "side-muted", "side-dim"]) {
      for (const bg of ["#0f1f3a", "#13264a", "#1d365c"]) assert.ok(ratio(resolve(light, fg), bg) >= 4.5, `--${fg} on ${bg}`);
    }
  });

  test("ice blue and grayish blue are never used as text colours", () => {
    for (const m of css.matchAll(/(?:^|[\s;{])color:\s*([^;]+);/g)) {
      assert.ok(!/--(accent|accent-hover|ice|ice-hover|gray-blue)\)/.test(m[1]), `text colour ${m[1]}`);
    }
  });

  test("no gold or warm colours outside the status dots", () => {
    const warm = css.replace(/--(warn|bad|ok):[^;]+;/g, "").match(/#(?:e3a93b|e0626b|f2b33d|d4af37|c9a227|ffd700|b8860b)\b/gi);
    assert.equal(warm, null);
  });
});
