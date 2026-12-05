/* Caller dashboard: offline checks of the page, its scripts, the call script wording,
   and that the public site's headers, robots.txt and sitemap behave as before. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { TALKING_POINTS } from "../lib/caller/talking-points.js";
import { afterCheckEmail, bookingEmail, followUpEmail, noAnswerEmail } from "../lib/caller/templates.js";
import { COMPLIANCE_REMINDER, INDUSTRY_SCRIPTS, OBJECTIONS, STAGES } from "../public/caller/js/script-data.js";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUB = path.join(SITE, "public");
const CALLER = path.join(PUB, "caller");
const read = (p) => readFileSync(p, "utf8");
const page = read(path.join(CALLER, "index.html"));
const jsFiles = readdirSync(path.join(CALLER, "js")).map((f) => path.join(CALLER, "js", f));

describe("Dashboard page follows the site's CSP rules", () => {
  test("no inline scripts, inline styles or inline event handlers", () => {
    for (const [, attrs, body] of page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      assert.match(attrs, /\bsrc="\/caller\/js\/[a-z-]+\.js"/);
      assert.equal(body.trim(), "");
    }
    assert.ok(!/\sstyle\s*=/i.test(page), "no style= attributes");
    assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(page), "no on*= handlers");
  });
  test("nothing is loaded from outside the site", () => {
    for (const [, u] of page.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(!/^(https?:)?\/\//i.test(u), u);
    const css = read(path.join(CALLER, "caller.css"));
    assert.ok(!/@import/i.test(css));
    for (const [, u] of css.matchAll(/url\(\s*['"]?([^'")]+)/g)) assert.ok(u.startsWith("/assets/fonts/"), u);
    for (const f of jsFiles) {
      const src = read(f);
      // The SVG namespace is an identifier, never fetched; anything else that looks like a URL fails.
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replaceAll('"http://www.w3.org/2000/svg"', "");
      assert.ok(!/https?:\/\//.test(code), `${path.basename(f)} references an outside URL`);
    }
  });
  test("every referenced file exists", () => {
    for (const [, u] of page.matchAll(/(?:src|href)="(\/[^"#]+)"/g)) readFileSync(path.join(PUB, u)); // throws if missing
    for (const f of jsFiles) for (const [, imp] of read(f).matchAll(/from "(\.\/[^"]+)"/g)) readFileSync(path.join(CALLER, "js", imp));
  });
  test("scripts never build HTML from strings (everything is textContent)", () => {
    for (const f of jsFiles) {
      const src = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      for (const bad of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function", "setAttribute(\"on", "localStorage", "sessionStorage"]) {
        assert.ok(!src.includes(bad), `${path.basename(f)} uses ${bad}`);
      }
    }
  });
  test("noindex, one h1, language and viewport", () => {
    assert.match(page, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(page, /<html lang="en">/);
    assert.match(page, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
    assert.equal((page.match(/<h1\b/g) || []).length, 1);
    assert.ok(!/rel="canonical"/.test(page));
  });
  test("every form field has a label", () => {
    for (const m of page.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
      const attrs = m[2];
      if (/type="hidden"/.test(attrs)) continue;
      const id = (/\bid="([^"]+)"/.exec(attrs) || [])[1];
      assert.ok(id && new RegExp(`<label[^>]+for="${id}"`).test(page), `no <label for> for ${m[0]}`);
    }
  });
  test("the compliance reminders are on the live-call screen", () => {
    const call = page.slice(page.indexOf('data-view="call"'), page.indexOf('data-view="check"'));
    for (const phrase of ["be truthful", "No scare tactics", "clear yes before any check", "Stop if they ask", "Never exaggerate", "do-not-call", "autodialer", "cell phones"]) {
      assert.ok(call.includes(phrase), phrase);
    }
  });
  test("the check button needs the owner's-permission tickbox", () => {
    assert.match(page, /<input id="ck-consent" name="consent" type="checkbox"/);
    assert.match(page, /<label for="ck-consent">The owner said yes to this check<\/label>/);
    assert.match(page, /id="ck-run" disabled>/);
  });
});

describe("Honest wording: script, talking points and emails", () => {
  const BANNED = [
    /\bhacked\b/i, /\bbreach(ed)?\b/i, /\bcompromised\b/i, /\burgent\b/i, /\bact now\b/i, /\blimited time\b/i, /\bguarantee/i,
    /\bunder attack\b/i, /\bcriminals?\b/i, /\bdisaster\b/i, /\bterrible\b/i, /\bwill be hacked\b/i, /\d+\s?%/, /\bpercent\b/i,
    /\bmost (small )?businesses\b/i, /\bstud(y|ies) show/i, /\bstatistic/i, /\bevery \d+ seconds\b/i, /\bmillions?\b/i, /\bbillions?\b/i,
  ];
  const texts = [
    ...STAGES.flatMap((s) => [s.say, s.then]),
    ...OBJECTIONS.flatMap((o) => [o.say, o.then]),
    ...Object.values(INDUSTRY_SCRIPTS).flatMap((s) => [s.hook, ...s.points, ...s.objections.flatMap((o) => [o.say, o.then])]),
    COMPLIANCE_REMINDER,
    ...Object.values(TALKING_POINTS).flatMap((t) => [t.say, t.leadsTo]),
    afterCheckEmail({ contactName: "A", business: "B", domain: "c.com", grade: "F", findings: [], callerName: "D" }).body,
    noAnswerEmail({ contactName: "A", business: "B", callerName: "D" }).body,
    bookingEmail({ contactName: "A", business: "B", callerName: "D", bookingUrl: "x", bookedFor: null }).body,
    bookingEmail({ contactName: "A", business: "B", callerName: "D", bookingUrl: "x", bookedFor: "2026-12-09" }).body,
    followUpEmail({ contactName: "A", business: "B", callerName: "D" }).body,
  ];
  test("no scare words, pressure or invented statistics", () => {
    for (const t of texts) for (const re of BANNED) assert.ok(!re.test(t), `"${t}" matches ${re}`);
  });
  test("the script covers every stage and objection asked for", () => {
    assert.deepEqual(STAGES.map((s) => s.id).slice(0, 5), ["opening", "hook", "permission", "results", "ask"]);
    assert.deepEqual(OBJECTIONS.map((o) => o.id), ["busy", "have-it", "not-interested", "how-much", "who", "email"]);
  });
  test("the permission stage asks before checking, and accepts no", () => {
    const p = STAGES.find((s) => s.id === "permission");
    assert.match(p.say, /Would it be okay/);
    assert.match(p.then, /Only a clear yes counts/);
  });
  test("every passive scanner check has its own talking point", () => {
    const src = read(path.join(SITE, "lib/scan/checks.js")) + read(path.join(SITE, "lib/scanner.js"));
    const ids = new Set([...src.matchAll(/check\("([a-z]+)"/g)].map((m) => m[1]));
    assert.ok(ids.size >= 20);
    for (const id of ids) assert.ok(Object.hasOwn(TALKING_POINTS, id), `no talking point for "${id}"`);
  });
  test("talking points about possible harm say what it can lead to, not that it happened", () => {
    for (const [id, t] of Object.entries(TALKING_POINTS)) {
      assert.ok(!/\b(has been|have been|was|were) (hacked|stolen|accessed|leaked)/i.test(t.say + t.leadsTo), id);
    }
  });
});

describe("Public site unchanged; dashboard kept out of search", () => {
  const headers = read(path.join(PUB, "_headers"));
  test("the public site's header rules are byte-for-byte what they were", () => {
    const ORIGINAL = { bytes: 1432, sha256: "3f50ada77e77a3cb7bb497da14fa4cd6803d90c0979efd48ab78c21989c0e1dd" };
    const head = Buffer.from(headers).subarray(0, ORIGINAL.bytes);
    assert.equal(createHash("sha256").update(head).digest("hex"), ORIGINAL.sha256, "the original _headers content changed");
    const added = headers.slice(head.toString().length);
    assert.ok(!/^\/\*$/m.test(added), "no new rules for every page");
    assert.ok(!/^\s+!/m.test(added), "no headers detached");
  });
  test("/caller is noindex and not cached", () => {
    for (const route of ["/caller", "/caller/*"]) {
      const block = headers.split(new RegExp(`^${route.replace(/[*/]/g, "\\$&")}$`, "m"))[1].split(/^\S/m)[0];
      assert.match(block, /X-Robots-Tag: noindex, nofollow/);
      assert.match(block, /Cache-Control: private, no-store/);
    }
  });
  test("robots.txt disallows the dashboard and its API, and still allows the site", () => {
    const robots = read(path.join(PUB, "robots.txt"));
    assert.match(robots, /^Allow: \/$/m);
    assert.match(robots, /^Disallow: \/caller$/m);
    assert.match(robots, /^Disallow: \/api\/caller$/m);
    assert.match(robots, /^Sitemap: https:\/\/gleyde\.com\/sitemap\.xml$/m);
  });
  test("the sitemap lists only public pages and doesn't mention the dashboard", () => {
    const sitemap = read(path.join(PUB, "sitemap.xml"));
    assert.ok(!/caller/i.test(sitemap));
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    assert.ok(locs.length > 0);
    for (const loc of locs) {
      assert.match(loc, /^https:\/\/gleyde\.com\//);
      const page = new URL(loc).pathname.replace(/^\/$/, "/index").replace(/^\//, "");
      assert.ok(readdirSync(PUB).includes(`${page}.html`), `sitemap page exists: ${loc}`);
    }
  });
  test("no public page links to the dashboard", () => {
    for (const f of readdirSync(PUB).filter((x) => x.endsWith(".html"))) assert.ok(!/\/caller/.test(read(path.join(PUB, f))), f);
  });
  test("wrangler.toml stays deployable: the caller database is not bound with a placeholder id", () => {
    const toml = read(path.join(SITE, "wrangler.toml"));
    assert.ok(!/^\s*database_id\s*=\s*"caller-local"/m.test(toml));
  });
});

describe("Practice Mode never calls anyone", () => {
  test("no tel: links, dialing or phone numbers in the practice code or screen", () => {
    const client = read(path.join(PUB, "caller", "js", "practice.js"));
    const server = read(path.join(SITE, "lib", "caller", "practice.js"));
    const html = read(path.join(PUB, "caller", "index.html"));
    const view = html.slice(html.indexOf('data-view="practice"'), html.indexOf("</section>", html.indexOf('data-view="practice"')));
    assert.ok(view.length > 200, "found the practice screen");
    for (const [name, src] of [["client", client], ["server", server], ["screen", view]]) {
      assert.ok(!/tel:|sms:|callto:/i.test(src), `${name}: no tel:/sms: links`);
      assert.ok(!/\b(twilio|autodial|dialer)\b/i.test(src), `${name}: no dialing service`);
    }
    assert.ok(!/\(\d{3}\) \d{3}-\d{4}|\b\d{3}-\d{3}-\d{4}\b/.test(server), "the simulated prospect has no real-looking phone number");
  });
});
