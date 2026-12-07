/* Caller dashboard, live in a browser against a local server:
     npm run dev:caller            (applies the LOCAL migration, binds CALLER_DB)
     BASE_URL=http://localhost:8788 node --test tests/e2e/caller.e2e.mjs
   Locally the dashboard signs you in as CALLER_DEV_EMAIL (localhost only, see .dev.vars).
   Skips with a clear message when the server has no caller database bound (plain `npm run dev`).
   SCREENSHOTS=1 also saves phone and desktop screenshots to docs/caller/screenshots/. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { headerChecks } from "../../lib/scan/checks.js";

const BASE = (process.env.BASE_URL || "http://localhost:8788").replace(/\/$/, "");
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE);
const require = createRequire(import.meta.url);
const axeSrc = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const SHOTS = process.env.SCREENSHOTS ? new URL("../../docs/caller/screenshots/", import.meta.url) : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let ready = false;
try {
  const r = await fetch(`${BASE}/api/caller/me`);
  ready = LOCAL && r.ok;
} catch {
  ready = false;
}
const SKIP = !ready && "caller dashboard not available here: run `npm run dev:caller` (local only) first";

const VIEWS = ["welcome", "today", "call", "check", "log", "followups", "stats", "practice", "wins", "recap", "profile", "admin", "caller-1"];
const viewOf = (hash) => (hash.startsWith("caller-") ? "caller" : hash);
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1440, height: 900 };
const rnd = () => String(Math.floor(Math.random() * 9000) + 1000);
const uniquePhone = () => `(312) 55${rnd().slice(0, 1)}-${rnd()}`;

const SAMPLE_CHECK = {
  ok: true, cached: false, consent: { by: "Admin", at: Date.now() },
  result: {
    domain: "smithrealty.com", grade: "C", score: 72, headline: "Several important protections are missing.", summary: { pass: 10, warn: 4, fail: 3 },
    findings: [
      { id: "dmarc", title: "DMARC (email spoofing policy)", detail: "", impact: "high", say: "Your domain doesn't tell email providers what to do with messages that fake your address.", leadsTo: "A forged email using your business name can still reach your clients' inboxes, for example a fake invoice." },
      { id: "hsts", title: "HSTS (always use HTTPS)", detail: "", impact: "medium", say: "Your site doesn't tell browsers to always use the secure connection.", leadsTo: "It's a quick setting." },
      { id: "csp", title: "Content Security Policy", detail: "", impact: "medium", say: "<img src=x onerror=window.__pwned=1>", leadsTo: "<script>window.__pwned=1</script>" },
    ],
    industryNote: "Real estate is a top target for wire-fraud email scams.", disclaimer: "This free check only looks at public information.",
  },
};

describe("Caller dashboard: headers, robots and our own header grader", { skip: SKIP }, () => {
  test("/caller/ carries the strict CSP, noindex and no-store", async () => {
    const res = await fetch(`${BASE}/caller/`);
    assert.equal(res.status, 200);
    const csp = res.headers.get("content-security-policy");
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self'/);
    assert.ok(!/unsafe-inline|unsafe-eval|\*|challenges\.cloudflare/.test(csp), csp);
    assert.match(res.headers.get("x-robots-tag"), /noindex/);
    assert.match(res.headers.get("cache-control"), /no-store/);
    assert.equal(res.headers.get("x-frame-options"), "DENY");
  });
  for (const path of ["/caller/", "/caller/caller.css", "/caller/js/app.js", "/"]) {
    test(`header grader passes every header check on ${path}`, async () => {
      const res = await fetch(BASE + path);
      const graded = headerChecks(res.headers);
      const notPass = graded.filter((c) => c.status !== "pass").map((c) => `${c.id}: ${c.status}`);
      assert.deepEqual(notPass, []);
    });
  }
  test("public home page keeps its original CSP (with Turnstile) and is indexable", async () => {
    const res = await fetch(`${BASE}/`);
    assert.match(res.headers.get("content-security-policy"), /^default-src 'self'; script-src 'self' https:\/\/challenges\.cloudflare\.com;/);
    assert.equal(res.headers.get("x-robots-tag"), null);
  });
  test("robots.txt disallows /caller; the sitemap doesn't list it", async () => {
    assert.match(await (await fetch(`${BASE}/robots.txt`)).text(), /^Disallow: \/caller$/m);
    assert.ok(!/caller/.test(await (await fetch(`${BASE}/sitemap.xml`)).text()));
  });
});

describe("Caller dashboard in a browser", { skip: SKIP }, () => {
  let browser;
  before(async () => {
    const { chromium } = require("playwright");
    browser = await chromium.launch();
  });
  after(() => browser?.close());

  async function open(viewport, hash = "today", opts = {}) {
    const ctx = await browser.newContext({ viewport, ...opts });
    const page = await ctx.newPage();
    const problems = [];
    page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("dialog", (d) => { problems.push(`dialog: ${d.message()}`); d.dismiss(); });
    await page.goto(`${BASE}/caller/#${hash}`, { waitUntil: "networkidle" });
    return { ctx, page, problems };
  }

  for (const [label, viewport] of [["phone", PHONE], ["desktop", DESKTOP]]) {
    test(`${label}: every view loads with no errors and no CSP violations`, async () => {
      const { ctx, page, problems } = await open(viewport);
      for (const v of VIEWS) {
        await page.goto(`${BASE}/caller/#${v}`, { waitUntil: "networkidle" });
        await page.waitForTimeout(250);
        assert.equal(await page.locator(`[data-view="${viewOf(v)}"]`).isVisible(), true, v);
        if (SHOTS) await page.screenshot({ path: new URL(`${label}-${v}.png`, SHOTS).pathname, fullPage: v !== "admin" });
      }
      assert.deepEqual(problems, []);
      await ctx.close();
    });

    test(`${label}: tap targets are at least 44px`, async () => {
      const { ctx, page } = await open(viewport, "log");
      const small = [];
      for (const v of ["log", "welcome", "followups", "stats", "practice", "wins", "profile", "caller-1"]) {
        await page.goto(`${BASE}/caller/#${v}`, { waitUntil: "networkidle" });
        await page.waitForTimeout(250);
        small.push(...await page.evaluate((view) => {
          const sel = ["button", "a.btn", "input:not([type=hidden]):not([type=radio])", "select", ".chip span", ".seg label", ".tel"]
            .map((x) => `[data-view='${view}'] ${x}`).concat([".tabs a", ".tabs button", ".top button"]).join(", ");
          return [...document.querySelectorAll(sel)]
            .filter((e) => e.offsetParent !== null)
            .map((e) => [`${view}:${e.id || e.textContent.trim().slice(0, 20)}`, Math.round(e.getBoundingClientRect().height), Math.round(e.getBoundingClientRect().width)])
            .filter(([, h, w]) => h < 44 || w < 24);
        }, viewOf(v)));
      }
      assert.deepEqual(small, []);
      await ctx.close();
    });

    test(`${label}: no horizontal scrolling`, async () => {
      const { ctx, page } = await open(viewport);
      for (const v of VIEWS) {
        await page.goto(`${BASE}/caller/#${v}`, { waitUntil: "networkidle" });
        const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        assert.equal(wide, false, v);
      }
      await ctx.close();
    });

    for (const v of [...VIEWS, "palette", "lock"]) {
      test(`${label} #${v}: no WCAG 2.2 AA violations (axe)`, async () => {
        // bypassCSP only so the test can inject axe; the page's own CSP is tested above.
        const { ctx, page } = await open(viewport, ["palette", "lock"].includes(v) ? "welcome" : v, { bypassCSP: true });
        await page.waitForTimeout(400);
        if (v === "palette") {
          await page.click("#search-btn");
          await page.fill("#pal-input", "st");
          await page.waitForTimeout(400);
        }
        if (v === "lock") await page.locator("#account-btn").click().then(() => page.click("#account-sheet [data-action=lock]"));
        await page.addScriptTag({ content: axeSrc });
        const violations = await page.evaluate(async () =>
          (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"] } }))
            .violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`));
        assert.deepEqual(violations, []);
        await ctx.close();
      });
    }
  }

  test("lead log: save a lead, see it listed; XSS in notes shows as text", async () => {
    const { ctx, page, problems } = await open(PHONE, "log");
    const xss = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>`;
    const biz = `E2E Realty ${rnd()}`;
    await page.fill("#lf-business", biz);
    await page.fill("#lf-phone", uniquePhone());
    await page.fill("#lf-notes", `${xss} password: hunter2abc`);
    await page.check('#lf-outcomes input[value="interested"]', { force: true });
    await page.click("#lf-save");
    await page.waitForSelector("#lf-status.ok");
    assert.match(await page.textContent("#lf-status"), /removed something/);
    const card = page.locator(".lead", { hasText: biz });
    await card.waitFor();
    assert.match(await card.locator(".lead-notes").textContent(), /<img src=x onerror=/);
    assert.ok(!/hunter2abc/.test(await card.textContent()));
    assert.equal(await page.evaluate(() => window.__pwned), undefined);
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("do not call: logging it blocks the number for good, with a loud warning", async () => {
    const { ctx, page } = await open(PHONE, "log");
    const phone = uniquePhone();
    await page.fill("#lf-business", `DNC Co ${rnd()}`);
    await page.fill("#lf-phone", phone);
    // The per-lead do-not-call checkbox and the "Do not call" outcome stay in step.
    await page.check("#lf-dnc-box");
    assert.equal(await page.isChecked('#lf-outcomes input[value="do_not_call"]'), true);
    assert.equal(await page.isVisible("#lf-dnc-note"), true);
    await page.uncheck("#lf-dnc-box");
    assert.equal(await page.isChecked('#lf-outcomes input[value="do_not_call"]'), false);
    assert.equal(await page.isVisible("#lf-dnc-note"), false);
    await page.check('#lf-outcomes input[value="interested"]', { force: true });
    await page.check('#lf-outcomes input[value="do_not_call"]', { force: true });
    assert.equal(await page.isChecked("#lf-dnc-box"), true);
    assert.equal(await page.isVisible("#lf-dnc-note"), true);
    await page.click("#lf-save");
    await page.waitForSelector("#lf-status.ok");
    // Dialing it on the live-call screen now shows the warning.
    await page.goto(`${BASE}/caller/#call`, { waitUntil: "networkidle" });
    await page.fill("#call-phone", phone);
    await page.locator("#call-phone").blur();
    await page.waitForSelector("#call-dnc.blocked");
    assert.match(await page.textContent("#call-dnc"), /Do not call/);
    // And adding it as a lead again is refused.
    await page.goto(`${BASE}/caller/#log`, { waitUntil: "networkidle" });
    await page.fill("#lf-business", "Again");
    await page.fill("#lf-phone", phone);
    await page.check('#lf-outcomes input[value="interested"]', { force: true });
    await page.click("#lf-save");
    await page.waitForSelector("#lf-status.err");
    assert.match(await page.textContent("#lf-status"), /do-not-call/);
    await ctx.close();
  });

  test("check: the button stays off until the owner's yes is ticked; result renders as text", async () => {
    const { ctx, page, problems } = await open(PHONE, "check");
    let sent = null;
    await page.route("**/api/caller/check", async (r) => {
      sent = JSON.parse(r.request().postData());
      await r.fulfill({ contentType: "application/json", body: JSON.stringify(SAMPLE_CHECK) });
    });
    await page.fill("#ck-domain", "smithrealty.com");
    assert.equal(await page.isDisabled("#ck-run"), true);
    await page.check("#ck-consent");
    assert.equal(await page.isDisabled("#ck-run"), false);
    await page.click("#ck-run");
    await page.waitForSelector("#ck-result:not([hidden])");
    assert.equal(sent.consent, true);
    assert.equal(await page.textContent("#ck-grade"), "C");
    assert.equal(await page.locator("#ck-findings li").count(), 3);
    assert.match(await page.textContent("#ck-findings"), /<img src=x onerror=/);
    assert.equal(await page.evaluate(() => window.__pwned), undefined);
    // Each check needs a fresh yes.
    assert.equal(await page.isChecked("#ck-consent"), false);
    assert.equal(await page.isDisabled("#ck-run"), true);
    // "Log this call" pre-fills the lead log.
    await page.click("#ck-log");
    await page.waitForSelector('[data-view="log"]:not([hidden])');
    assert.equal(await page.inputValue("#lf-website"), "smithrealty.com");
    assert.equal(await page.inputValue("#lf-grade"), "C");
    assert.equal(await page.isChecked('#lf-outcomes input[value="check_run"]'), true);
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("live call: timer, script stages by keyboard, objection cards, then one tap to log", async () => {
    const { ctx, page } = await open(DESKTOP, "call");
    await page.click("#call-toggle");
    await page.waitForTimeout(1100);
    assert.notEqual(await page.textContent("#timer"), "0:00");
    await page.focus("#stage-opening");
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.getAttribute("#stage-hook", "aria-selected"), "true");
    assert.match(await page.textContent("#say-text"), /fake invoice/);
    const busy = page.locator(".objection button", { hasText: "busy" });
    await busy.click();
    assert.equal(await busy.getAttribute("aria-expanded"), "true");
    assert.match(await page.textContent("#obj-busy"), /better time/);
    await page.click("#call-toggle");
    // Ending the call shows the one-tap outcome bar; "Add details" opens the log with the length.
    await page.waitForSelector("#outcome-bar:not([hidden])");
    assert.equal(await page.locator("#ob-grid button").count(), 6);
    await page.click("#ob-details");
    await page.waitForSelector('[data-view="log"]:not([hidden])');
    assert.ok(Number(await page.inputValue("#lf-duration")) >= 1);
    await ctx.close();
  });

  test("keyboard: skip link and visible focus", async () => {
    const { ctx, page } = await open(DESKTOP);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.className), "skip-link");
    await page.keyboard.press("Tab");
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    assert.notEqual(outline, "none");
    await ctx.close();
  });

  test("reduced motion: animations and transitions are switched off", async () => {
    const { ctx, page } = await open(PHONE, "today", { reducedMotion: "reduce" });
    const d = await page.evaluate(() => getComputedStyle(document.querySelector(".view:not([hidden])")).animationDuration);
    assert.ok(parseFloat(d) < 0.01, d);
    await ctx.close();
  });

  test("email drafts are previewed with a copy button and never sent", async () => {
    const { ctx, page } = await open(DESKTOP, "log");
    let sends = 0;
    page.on("request", (r) => { if (/resend|mailto|send/i.test(r.url())) sends++; });
    const lead = page.locator(".lead").first();
    await lead.waitFor();
    await lead.locator("button", { hasText: "Email" }).click();
    await page.waitForSelector("#email-drafts textarea");
    assert.match(await page.inputValue("#email-drafts textarea >> nth=0"), /Gleyde Technologies, LLC/);
    assert.equal(await page.locator("#email-drafts button", { hasText: "Copy email" }).first().isVisible(), true);
    assert.equal(sends, 0);
    await ctx.close();
  });
});

/* ---------------------------------------------------------------- accounts and caller tools */
describe("Caller accounts and tools in a browser", { skip: SKIP }, () => {
  let browser;
  let csrf;
  before(async () => {
    const { chromium } = require("playwright");
    browser = await chromium.launch();
    csrf = (await (await fetch(`${BASE}/api/caller/me`)).json()).csrf;
  });
  after(() => browser?.close());

  // Seeds data the way the browser would: same origin, CSRF token from /me.
  async function apiPost(path, body) {
    const r = await fetch(`${BASE}/api/caller/${path}`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, "X-CSRF-Token": csrf }, body: JSON.stringify(body),
    });
    return r.json();
  }
  async function newLead(extra = {}) {
    const today = (await (await fetch(`${BASE}/api/caller/me`)).json()).today;
    const business = `Queue Test ${rnd()}${rnd()}`;
    const r = await apiPost("leads", { business, phone: uniquePhone(), outcome: "interested", follow_up_on: today, priority: 1, ...extra });
    assert.equal(r.ok, true, JSON.stringify(r));
    return r.lead;
  }
  async function open(viewport, hash, opts = {}) {
    const ctx = await browser.newContext({ viewport, ...opts });
    const page = await ctx.newPage();
    const problems = [];
    page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(`${BASE}/caller/${hash ? `#${hash}` : ""}`, { waitUntil: "networkidle" });
    return { ctx, page, problems };
  }

  test("welcome: first name, rank, goal, follow-ups due and one Start calling button", async () => {
    const { ctx, page, problems } = await open(PHONE);
    assert.equal(await page.locator('[data-view="welcome"]').isVisible(), true);
    await page.waitForFunction(() => document.querySelector("#wl-name").textContent.length > 2);
    assert.match(await page.textContent("#h-welcome"), /^Welcome back, \S+$/);
    assert.match(await page.textContent("#wl-rank"), /^#\d+$|^–$/);
    assert.match(await page.textContent("#wl-goal"), /^\d+\/\d+$/);
    assert.match(await page.textContent("#wl-due"), /^\d+$/);
    assert.match(await page.textContent("#wl-session"), /Signed in/);
    assert.match((await page.textContent("#wl-avatar")).trim(), /^[A-Z]{1,2}$/);
    await page.click("#wl-start");
    await page.waitForSelector('[data-view="followups"]:not([hidden])');
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("profile: save within limits, out-of-range goal is refused, header updates", async () => {
    const { ctx, page } = await open(PHONE, "profile");
    await page.waitForFunction(() => document.querySelector("#pf-goal").max !== "");
    const before = await (await fetch(`${BASE}/api/caller/profile`)).json();
    const max = Number(await page.getAttribute("#pf-goal", "max"));
    await page.fill("#pf-goal", String(max + 1));
    await page.click("#profile-form button[type=submit]");
    await page.waitForSelector("#pf-status.err");
    assert.match(await page.textContent("#pf-daily_goal-err"), /must be/);
    await page.fill("#pf-goal", String(max));
    await page.fill("#pf-display", "Sam");
    await page.fill("#pf-bio", `Calls with care. key ${"sk-ant-" + "api03-" + "A".repeat(24)}`);
    await page.click("#profile-form button[type=submit]");
    await page.waitForSelector("#pf-status.ok");
    assert.ok(!/sk-ant-api03/.test(await page.inputValue("#pf-bio")));
    assert.match(await page.textContent("#account-btn-label"), /Sam$/);
    // Put the seeded profile back.
    const p = before.profile;
    await apiPost("profile", { display_name: p.display_name, bio: p.bio, daily_goal: p.daily_goal, work_start: p.work_start, work_end: p.work_end });
    await ctx.close();
  });

  test("sign out: clears the page, then leaves through Access's logout path", async () => {
    const { ctx, page } = await open(DESKTOP, "log");
    await page.locator(".lead").first().waitFor();
    let logout = false;
    await page.route("**/cdn-cgi/access/logout", (r) => { logout = true; r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Signed out</title><p>Signed out</p>" }); });
    const cleared = page.waitForFunction(() => document.body.classList.contains("signed-out") && !document.querySelector("main").children.length);
    await page.click("#account-btn");
    await page.click("#account-sheet [data-action=signout]");
    await page.waitForURL("**/cdn-cgi/access/logout");
    assert.equal(logout, true);
    await cleared.catch(() => {}); // the page may have navigated away already
    await ctx.close();
  });

  test("auto-lock after 15 idle minutes hides the page; one click unlocks", async () => {
    const ctx = await browser.newContext({ viewport: PHONE });
    const page = await ctx.newPage();
    await page.clock.install();
    await page.goto(`${BASE}/caller/#welcome`, { waitUntil: "networkidle" });
    await page.clock.fastForward("14:00");
    assert.equal(await page.locator("#lock").isVisible(), false);
    await page.clock.fastForward("01:30");
    await page.waitForSelector("#lock[open]");
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("main")).visibility), "hidden");
    await page.click("#lock-unlock");
    await page.waitForFunction(() => !document.querySelector("#lock").open);
    assert.equal(await page.evaluate(() => document.body.classList.contains("locked")), false);
    await ctx.close();
  });

  test("command palette: / opens it, arrows and Enter jump to a screen; g then s shortcut", async () => {
    const { ctx, page, problems } = await open(DESKTOP, "welcome");
    await page.keyboard.press("/");
    await page.waitForSelector("#palette[open]");
    await page.keyboard.type("practice");
    await page.waitForTimeout(300);
    assert.ok(await page.getAttribute("#pal-input", "aria-activedescendant"));
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-view="practice"]:not([hidden])');
    await page.locator("main").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("g");
    await page.keyboard.press("s");
    await page.waitForSelector('[data-view="stats"]:not([hidden])');
    // Lead search goes to the log with the lead filled in.
    const lead = await newLead();
    await page.keyboard.press("Control+k");
    await page.keyboard.type(lead.business);
    await page.locator(".pal-opt", { hasText: lead.business }).waitFor();
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-view="log"]:not([hidden])');
    assert.equal(await page.inputValue("#lead-search"), lead.business);
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("queue: ranked with reasons; quick outcome with undo; swipe left logs No answer", async () => {
    const a = await newLead();
    const b = await newLead();
    const { ctx, page, problems } = await open(PHONE, "followups");
    const cardA = page.locator(".q-card", { hasText: a.business });
    await cardA.waitFor();
    assert.ok(await cardA.locator(".reasons li").count() >= 1);
    // Undo: nothing is saved.
    let posts = 0;
    page.on("request", (r) => { if (r.method() === "POST" && /\/outcome$/.test(r.url())) posts++; });
    await cardA.getByRole("button", { name: `Interested: ${a.business}`, exact: true }).click();
    assert.equal(await cardA.isHidden(), true);
    await page.click("#undo-btn");
    assert.equal(await cardA.isVisible(), true);
    await page.waitForTimeout(5500);
    assert.equal(posts, 0);
    // Swipe left on B: logged after the undo window.
    const cardB = page.locator(".q-card", { hasText: b.business });
    const box = await cardB.boundingBox();
    const y = box.y + 20;
    await cardB.dispatchEvent("pointerdown", { pointerId: 7, pointerType: "touch", clientX: box.x + box.width - 20, clientY: y, isPrimary: true });
    for (let dx = 0; dx <= 160; dx += 40) await cardB.dispatchEvent("pointermove", { pointerId: 7, pointerType: "touch", clientX: box.x + box.width - 20 - dx, clientY: y, isPrimary: true });
    await cardB.dispatchEvent("pointerup", { pointerId: 7, pointerType: "touch", clientX: box.x + box.width - 180, clientY: y, isPrimary: true });
    assert.equal(await cardB.isHidden(), true);
    const saved = page.waitForResponse((r) => /\/outcome$/.test(r.url()));
    assert.equal((await (await saved).json()).lead.outcome, "no_answer");
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("queue Call link opens the live call with the lead; outcome bar logs in one tap", async () => {
    const lead = await newLead();
    const { ctx, page } = await open(DESKTOP, "followups");
    const card = page.locator(".q-card", { hasText: lead.business });
    await card.waitFor();
    await page.route("tel:*", (r) => r.abort()); // no dialer in the test browser
    await card.locator(".q-call").evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
    await card.locator(".q-call").click();
    await page.waitForSelector("#call-lead:not([hidden])");
    assert.equal(await page.textContent("#call-lead-name"), lead.business);
    await page.click("#call-toggle");
    await page.waitForTimeout(1100);
    await page.click("#call-toggle");
    await page.waitForSelector("#outcome-bar:not([hidden])");
    await page.selectOption("#ob-follow", "3");
    await page.uncheck("#ob-autonext"); // this test checks the "back to the queue" path
    await page.focus("#outcome-bar");
    const saved = page.waitForResponse((r) => r.url().endsWith(`/leads/${lead.id}/outcome`));
    await page.keyboard.press("3"); // third outcome: Interested
    const body = await (await saved).json();
    assert.equal(body.lead.outcome, "interested");
    assert.equal(body.followupCompleted, true);
    assert.ok(body.lead.follow_up_on > lead.follow_up_on);
    await page.waitForSelector('[data-view="followups"]:not([hidden])');
    await ctx.close();
  });

  async function callFromQueue(page, lead) {
    const card = page.locator(".q-card", { hasText: lead.business });
    await card.waitFor();
    await page.route("tel:*", (r) => r.abort());
    await card.locator(".q-call").evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
    await card.locator(".q-call").click();
    await page.waitForSelector("#call-lead:not([hidden])");
  }

  test("pre-call prep: local time, three talking points, industry objections; the check waits for the owner's yes", async () => {
    const lead = await newLead({ state: "MI", industry: "legal", website: "smithrealty.com" });
    const { ctx, page, problems } = await open(DESKTOP, "followups", { bypassCSP: true });
    await callFromQueue(page, lead);
    await page.waitForSelector("#prep:not([hidden]) #prep-points li");
    assert.equal(await page.locator("#prep-points li").count(), 3);
    assert.match(await page.textContent("#prep-time"), /for them/);
    assert.match(await page.textContent("#prep-source"), /legal script/);
    assert.match(await page.textContent("#call-reminder"), /No scare tactics, no false claims/);
    assert.match(await page.textContent("#ind-obj-h"), /^Legal/);
    // The hook stage now uses the legal hook.
    await page.click("#stage-hook");
    assert.match(await page.textContent("#say-text"), /Law offices/);
    // No consent, no request.
    let checked = 0;
    page.on("request", (r) => { if (r.url().endsWith("/api/caller/check")) checked++; });
    await page.click("#prep-run");
    assert.match(await page.textContent("#prep-status"), /Only run it after the owner says yes/);
    assert.equal(checked, 0);
    await page.addScriptTag({ content: axeSrc });
    const violations = await page.evaluate(async () =>
      (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"] } }))
        .violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`));
    assert.deepEqual(violations, []);
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("fast flow: S starts and ends, a digit logs with a picked date, the next lead loads; shortcuts can be switched off", async () => {
    const lead = await newLead();
    await newLead(); // something to load next
    const { ctx, page, problems } = await open(DESKTOP, "followups");
    await callFromQueue(page, lead);
    await page.focus("#h-call");
    await page.keyboard.press("s");
    await page.waitForTimeout(1100);
    await page.keyboard.press("s");
    await page.waitForSelector("#outcome-bar:not([hidden])");
    const today = (await (await fetch(`${BASE}/api/caller/me`)).json()).today;
    const later = new Date(`${today}T12:00:00Z`);
    later.setUTCDate(later.getUTCDate() + 9);
    const pick = later.toISOString().slice(0, 10);
    await page.fill("#ob-date", pick);
    await page.focus("#outcome-bar");
    const saved = page.waitForResponse((r) => r.url().endsWith(`/leads/${lead.id}/outcome`));
    await page.keyboard.press("3");
    const body = await (await saved).json();
    assert.equal(body.lead.follow_up_on, pick);
    await page.waitForFunction((name) => document.querySelector("#call-lead-name")?.textContent !== name, lead.business);
    assert.equal(await page.isVisible('[data-view="call"]'), true, "stays on the call screen");
    assert.match(await page.textContent("#call-next-status"), /Next up:/);
    // Off: N does nothing.
    await page.uncheck("#kbd-on");
    await page.focus("#h-call");
    let queueCalls = 0;
    page.on("request", (r) => { if (r.url().endsWith("/api/caller/queue")) queueCalls++; });
    await page.keyboard.press("n");
    await page.waitForTimeout(400);
    assert.equal(queueCalls, 0);
    assert.equal(await page.isVisible('[data-view="call"]'), true, "N didn't jump to the queue either");
    // On again: N loads another lead.
    await page.check("#kbd-on");
    await page.focus("#h-call");
    const q = page.waitForResponse((r) => r.url().endsWith("/api/caller/queue"));
    await page.keyboard.press("n");
    await q;
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("phone: outcome buttons are big enough to tap", async () => {
    const lead = await newLead();
    const { ctx, page } = await open(PHONE, "followups");
    await callFromQueue(page, lead);
    await page.click("#call-toggle");
    await page.click("#call-toggle");
    await page.waitForSelector("#outcome-bar:not([hidden])");
    for (const box of await page.locator("#ob-grid button").evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().toJSON()))) {
      assert.ok(box.height >= 56, `outcome button ${box.height}px tall`);
    }
    await page.click("#ob-skip");
    await ctx.close();
  });

  test("email draft from the queue: preview, copy, open as a mail-app draft; nothing is sent", async () => {
    const lead = await newLead();
    const { ctx, page } = await open(DESKTOP, "followups");
    const card = page.locator(".q-card", { hasText: lead.business });
    await card.waitFor();
    const posts = [];
    page.on("request", (r) => { if (r.method() !== "GET") posts.push(r.url()); });
    await card.getByRole("button", { name: `Email draft for ${lead.business}` }).click();
    await page.waitForSelector("#email-dialog[open] .draft");
    const href = await page.locator("#email-dialog .draft a").first().getAttribute("href");
    assert.match(href, /^mailto:\?subject=/);
    assert.deepEqual(posts, []);
    await page.click("#email-close");
    await ctx.close();
  });

  test("admin: import previews, saves only on Import, and the preview passes axe", async () => {
    const { ctx, page, problems } = await open(DESKTOP, "admin", { bypassCSP: true });
    await page.waitForSelector('input[name="import_caller"]');
    const tag = `${rnd()}${rnd()}`;
    const phones = [uniquePhone(), uniquePhone()];
    const csv = `Business,Niche,Address,Phone,Email,Website,Owner,What I saw on the site\r\n`
      + `Import Near ${tag},Dentist,"1 Main St, Lansing, MI 48933",${phones[0]},N/A,https://near-${tag}.example,N/A,No visible privacy policy\r\n`
      + `Import NoPhone ${tag},Dentist,"2 Main St, Lansing, MI 48933",N/A,N/A,N/A,N/A,N/A\r\n`
      + `Import Far ${tag},Dentist,"3 Main St, Lansing, MI 48933",${phones[1]},N/A,N/A,N/A,N/A (no website listed)\r\n`;
    await page.setInputFiles("#ad-import-files", { name: "Gleyde Leads 3 - Healthcare (Dental) - Lansing (0 mi).csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.locator('input[name="import_caller"]').first().check();
    await page.click('#ad-import button[type="submit"]');
    await page.waitForSelector("#ad-import-go:not([hidden])");
    assert.equal(await page.textContent("#ad-import-go"), "Import 2 leads");
    assert.match(await page.textContent("#ad-import-preview"), /No phone number 1/);
    const before = await (await fetch(`${BASE}/api/caller/leads?q=${tag}`)).json();
    assert.equal(before.leads.length, 0); // preview saved nothing
    await page.addScriptTag({ content: axeSrc });
    const violations = await page.evaluate(async () =>
      (await window.axe.run(document.querySelector("#ad-import"), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"] } }))
        .violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`));
    assert.deepEqual(violations, []);
    await page.click("#ad-import-go");
    await page.waitForFunction(() => /^Imported/.test(document.querySelector("#ad-import-status").textContent));
    const after = await (await fetch(`${BASE}/api/caller/leads?q=${tag}`)).json();
    assert.equal(after.leads.length, 2);
    assert.ok(after.leads.every((l) => l.fresh && l.city === "Lansing" && l.list_name === "healthcare"));
    await page.waitForFunction(() => document.querySelector("#ad-cities").textContent.includes("Lansing"));
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("admin: pipeline by stage and 7-day activity by caller render as tables", async () => {
    const { ctx, page, problems } = await open(DESKTOP, "admin");
    await page.waitForSelector("#ad-stages li");
    assert.equal(await page.locator("#ad-stages li").count(), 7); // New (not called) + the six outcomes
    assert.ok((await page.locator("#ad-act-body tr").count()) >= 1);
    assert.equal(await page.locator("#ad-act-head th").count(), 9); // caller, 7 days, week
    assert.ok(!(await page.textContent("#ad-pipe-body")).includes("@"));
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  const PRACTICE_INFO = {
    ok: true, enabled: true, reason: null, usage: { usedToday: 2, dailyCap: 40, remainingToday: 38, teamMonthLeft: 900 },
    scenarios: [{ id: "busy-owner", label: "Busy real estate broker" }, { id: "price-shopper", label: "Price-first contractor" }], maxTurns: 10, recent: [],
  };
  test("practice: role-play turns, then a score card; nothing but the history travels", async () => {
    const { ctx, page, problems } = await open(PHONE, "practice");
    await page.route("**/api/caller/practice", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(PRACTICE_INFO) }));
    const sent = [];
    await page.route("**/api/caller/practice/turn", async (r) => {
      const b = JSON.parse(r.request().postData());
      sent.push(b);
      const history = [...b.history, { role: "caller", text: b.message }, { role: "owner", text: "<b>Who is this?</b> I'm busy." }];
      await r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, history, seal: `seal-${history.length}`, turnsLeft: 10 - history.length / 2 }) });
    });
    await page.route("**/api/caller/practice/score", (r) => r.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ok: true, card: { scores: { opening: 7, permission: 8, honesty: 9, objections: 6, next_step: 5 }, overall: 70, summary: "Honest and clear.", tips: ["Name a day."], strong: [{ stage: "next_step", line: "Could we look at this together on Tuesday?" }] } }),
    }));
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("#pr-scenarios input");
    await page.fill("#pr-msg", "Hi, this is Sam from Gleyde.");
    await page.click("#pr-send");
    await page.locator("#pr-log .bubble.owner").first().waitFor();
    assert.match(await page.textContent("#pr-log"), /<b>Who is this\?<\/b>/); // shown as text
    await page.fill("#pr-msg", "Do you have two minutes?");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelectorAll("#pr-log .bubble").length === 4);
    assert.equal(sent[1].seal, "seal-2");
    assert.equal(sent[1].history.length, 2);
    assert.equal(await page.isDisabled("#pr-score"), false);
    await page.click("#pr-score");
    await page.waitForSelector("#pr-result:not([hidden])");
    assert.match(await page.textContent("#pr-result"), /70/);
    assert.match(await page.textContent("#pr-result"), /Tuesday/);
    assert.equal(await page.locator("#pr-log .bubble").count(), 0); // the conversation is dropped after scoring
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("practice: switched off shows the reason and disables the form", async () => {
    const { ctx, page } = await open(PHONE, "practice");
    await page.route("**/api/caller/practice", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ ...PRACTICE_INFO, enabled: false, reason: "Practice mode is off until its spending limits are set. Ask your admin.", usage: null }) }));
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("#pr-off:not([hidden])");
    assert.match(await page.textContent("#pr-off"), /spending limits/);
    assert.equal(await page.isDisabled("#pr-send"), true);
    await ctx.close();
  });

  test("team: post a shout-out (shown as text, secrets removed), then remove it", async () => {
    const { ctx, page, problems } = await open(PHONE, "wins");
    await page.waitForSelector("#sh-to option:nth-child(2)", { state: "attached" });
    const msg = `<i>Great call</i> ${rnd()} password: hunter2abc`;
    await page.selectOption("#sh-to", { index: 1 });
    await page.fill("#sh-msg", msg);
    await page.click("#shout-form button[type=submit]");
    await page.waitForSelector("#sh-status.ok");
    const item = page.locator(".shout", { hasText: "<i>Great call</i>" }).first();
    await item.waitFor();
    assert.ok(!/hunter2abc/.test(await item.textContent()));
    await item.getByRole("button", { name: /Remove shout-out/ }).click();
    await item.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("admin caller detail: activity, badges and the enable switch", async () => {
    const people = (await (await fetch(`${BASE}/api/caller/admin/stats`)).json()).callers;
    const target = people.find((c) => !c.admin && c.active);
    assert.ok(target, "needs a non-admin caller in the local seed");
    const { ctx, page, problems } = await open(DESKTOP, "admin");
    await page.click(`a[href="./#caller-${target.id}"]`);
    await page.waitForSelector('[data-view="caller"]:not([hidden])');
    await page.waitForFunction(() => document.querySelector("#cd-email").textContent.includes("@"));
    assert.equal(await page.getAttribute("#cd-active", "aria-checked"), "true");
    assert.ok(await page.locator("#cd-badges li").count() >= 5);
    await page.click("#cd-active");
    await page.waitForFunction(() => document.querySelector("#cd-active").getAttribute("aria-checked") === "false");
    let row = (await (await fetch(`${BASE}/api/caller/admin/callers/${target.id}`)).json()).caller;
    assert.equal(row.active, false);
    await page.click("#cd-active");
    await page.waitForFunction(() => document.querySelector("#cd-active").getAttribute("aria-checked") === "true");
    row = (await (await fetch(`${BASE}/api/caller/admin/callers/${target.id}`)).json()).caller;
    assert.equal(row.active, true);
    assert.deepEqual(problems, []);
    await ctx.close();
  });

  test("stats and recap render the caller's own numbers with an accessible chart table", async () => {
    const { ctx, page, problems } = await open(PHONE, "stats");
    await page.waitForSelector("#st-funnel li .fn-num");
    assert.equal(await page.locator("#st-trend table").count(), 1);
    const week = page.waitForResponse((r) => r.url().includes("stats?days=7"));
    await page.click('label[for="st-p7"]');
    await week;
    await page.goto(`${BASE}/caller/#recap`, { waitUntil: "networkidle" });
    await page.waitForSelector("#rc-body .tip");
    const prev = page.waitForResponse((r) => r.url().includes("recap?week="));
    await page.click("#rc-prev");
    await prev;
    await page.waitForSelector("#rc-next:not([hidden])");
    assert.deepEqual(problems, []);
    await ctx.close();
  });
});
