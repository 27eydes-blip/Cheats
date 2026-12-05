/* Command Center in a real browser, against local servers (LOCAL database only).
   Easiest: `npm run test:command-e2e` (starts the three servers below, runs this, stops them).
   Or by hand:
     BASE_URL    admin view   (COMMAND_DEV_EMAIL = an admin in CALLER_ADMIN_EMAILS)
     TEAM_URL    team view    (COMMAND_DEV_EMAIL = a non-admin)
     LOCKED_URL  no dev email and no Access settings: must refuse everyone
   Checks: headers and CSP, every floor at desktop and phone with no console/CSP errors,
   axe (WCAG 2.2 AA) on every floor, 44px tap targets and no sideways scroll on phones,
   the command palette, the authorization gate, and that team members and strangers are refused. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { headerChecks } from "../../lib/scan/checks.js";

const require = createRequire(import.meta.url);
const strip = (u) => (u || "").replace(/\/$/, "");
const BASE = strip(process.env.BASE_URL || "http://localhost:8788");
const TEAM = strip(process.env.TEAM_URL);
const LOCKED = strip(process.env.LOCKED_URL);
const axeSrc = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

async function reachable(url) {
  try {
    const r = await fetch(`${url}/api/command/me`);
    return /^http:\/\/(localhost|127\.0\.0\.1)/.test(url) && r.ok && (await r.json()).db === true;
  } catch {
    return false;
  }
}
const SKIP = !(await reachable(BASE)) && "Command Center (with its LOCAL database) not running here: run `npm run test:command-e2e`";

let chromium;
let browser;
before(async () => {
  if (SKIP) return;
  ({ chromium } = require("playwright"));
  browser = await chromium.launch();
});
after(async () => browser?.close());

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const ROUTES = ["lobby", "ops", "ops/contact", "ops/sentinel", "runbook/turnstile", "signals", "deploy", "sales", "lab", "vault", "library", "tasks", "checklist", "risks", "people", "admin/preflight", "admin/secrets", "admin/settings", "admin/log", "admin/leads"];

async function open(base, viewport, route = "lobby", opts = {}) {
  const ctx = await browser.newContext({ viewport, ...opts });
  const page = await ctx.newPage();
  const problems = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(String(e)));
  await page.goto(`${base}/command/#/${route}`, { waitUntil: "networkidle" });
  await page.waitForSelector("main h1");
  return { ctx, page, problems };
}

async function axe(page) {
  await page.addScriptTag({ content: axeSrc });
  return page.evaluate(async () =>
    (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] } }))
      .violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`));
}

describe("Command Center: headers and robots", { skip: SKIP }, () => {
  for (const path of ["/command/", "/command/cc.css", "/command/js/app.js", "/command/break-glass.html", "/command/fonts/geist-var.woff2"]) {
    test(`${path}: strict CSP, noindex, no-store, and every header check passes`, async () => {
      const res = await fetch(BASE + path);
      assert.equal(res.status, 200);
      const csp = res.headers.get("content-security-policy");
      assert.match(csp, /default-src 'none'/);
      assert.ok(!/unsafe-inline|unsafe-eval|\*|https:\/\//.test(csp), csp);
      assert.match(res.headers.get("x-robots-tag"), /noindex/);
      assert.match(res.headers.get("cache-control"), /no-store/);
      assert.deepEqual(headerChecks(res.headers).filter((c) => c.status !== "pass").map((c) => `${c.id}: ${c.status}`), []);
    });
  }
  test("robots.txt disallows /command and /api/command; the sitemap doesn't list them", async () => {
    const robots = await (await fetch(`${BASE}/robots.txt`)).text();
    assert.match(robots, /^Disallow: \/command$/m);
    assert.match(robots, /^Disallow: \/api\/command$/m);
    assert.ok(!/command/.test(await (await fetch(`${BASE}/sitemap.xml`)).text()));
  });
  test("the public home page keeps its own CSP", async () => {
    const res = await fetch(`${BASE}/`);
    assert.match(res.headers.get("content-security-policy"), /^default-src 'self'; script-src 'self' https:\/\/challenges\.cloudflare\.com;/);
  });
});

for (const [label, viewport] of [["desktop", DESKTOP], ["phone", PHONE]]) {
  describe(`Command Center (admin, ${label})`, { skip: SKIP }, () => {
    test("every floor loads with a heading, no console errors and no CSP violations", async () => {
      const { ctx, page, problems } = await open(BASE, viewport);
      for (const r of ROUTES) {
        await page.goto(`${BASE}/command/#/${r}`, { waitUntil: "networkidle" });
        await page.waitForSelector("main h1");
        assert.ok((await page.textContent("main h1")).trim().length > 0, r);
        assert.ok(!/No such room|didn't load/.test(await page.textContent("main h1")), `${r}: ${await page.textContent("main h1")}`);
      }
      assert.deepEqual(problems, []);
      await ctx.close();
    });

    for (const r of ROUTES) {
      test(`#/${r}: no WCAG 2.2 AA violations (axe)`, async () => {
        // bypassCSP only so the test can inject axe; the real CSP is tested above.
        const { ctx, page } = await open(BASE, viewport, r, { bypassCSP: true });
        await page.waitForTimeout(300);
        assert.deepEqual(await axe(page), []);
        await ctx.close();
      });
    }

    if (label === "desktop") {
      for (const r of ROUTES) {
        test(`#/${r}: no WCAG 2.2 AA violations in dark mode (axe)`, async () => {
          const { ctx, page } = await open(BASE, viewport, r, { bypassCSP: true, colorScheme: "dark" });
          await page.waitForTimeout(300);
          assert.deepEqual(await axe(page), []);
          await ctx.close();
        });
      }

      test("the theme switch flips light and dark, and remembers the choice", async () => {
        const { ctx, page, problems } = await open(BASE, viewport, "lobby", { colorScheme: "light" });
        const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
        const light = await bg();
        await page.click(".theme-btn");
        assert.equal(await page.getAttribute("html", "data-theme"), "dark");
        assert.notEqual(await bg(), light);
        assert.equal(await page.getAttribute(".theme-btn", "aria-label"), "Switch to light mode");
        await page.reload({ waitUntil: "networkidle" });
        await page.waitForSelector("main h1");
        assert.equal(await page.getAttribute("html", "data-theme"), "dark");
        await page.click(".theme-btn");
        assert.equal(await page.getAttribute("html", "data-theme"), "light");
        assert.equal(await bg(), light);
        assert.deepEqual(problems, []);
        await ctx.close();
      });
    }

    test("command palette: no WCAG violations while open", async () => {
      const { ctx, page } = await open(BASE, viewport, "lobby", { bypassCSP: true });
      await page.click(".search-btn");
      await page.fill("#palette-input", "resend");
      await page.waitForTimeout(400);
      assert.deepEqual(await axe(page), []);
      await ctx.close();
    });

    if (label === "phone") {
      test("tap targets are at least 44px tall and nothing scrolls sideways", async () => {
        const { ctx, page } = await open(BASE, viewport);
        const small = [];
        for (const r of ROUTES) {
          await page.goto(`${BASE}/command/#/${r}`, { waitUntil: "networkidle" });
          await page.waitForSelector("main h1");
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, `${r} scrolls sideways`);
          small.push(...await page.evaluate((route) => [...document.querySelectorAll("main button, main a.btn, main select, main input:not([type=checkbox]), .top button")]
            .filter((e) => e.offsetParent !== null)
            .map((e) => [`${route}:${e.getAttribute("aria-label") || e.name || e.textContent.trim().slice(0, 20)}`, Math.round(e.getBoundingClientRect().height)])
            .filter(([, hgt]) => hgt < 44), r));
        }
        assert.deepEqual(small, []);
        await ctx.close();
      });
      test("the menu button opens the floors and Escape closes them", async () => {
        const { ctx, page } = await open(BASE, viewport);
        assert.equal(await page.isVisible(".side .brand"), false);
        await page.click(".menu-btn");
        await page.waitForTimeout(300);
        assert.equal(await page.getAttribute(".menu-btn", "aria-expanded"), "true");
        await page.keyboard.press("Escape");
        assert.equal(await page.getAttribute(".menu-btn", "aria-expanded"), "false");
        await ctx.close();
      });
    }
  });
}

describe("Command Center: power features", { skip: SKIP }, () => {
  test("Ctrl+K opens the palette; search finds a runbook; Enter opens it", async () => {
    const { ctx, page, problems } = await open(BASE, DESKTOP);
    await page.keyboard.press("Control+k");
    await page.waitForSelector("dialog.palette[open]");
    await page.fill("#palette-input", "turnstile");
    await page.waitForTimeout(300);
    assert.match(await page.textContent(".palette-list"), /Turnstile failures/);
    await page.keyboard.press("Enter");
    await page.waitForSelector("main h1");
    assert.match(page.url(), /#\/(runbook\/turnstile|ops\/security-check)/);
    assert.deepEqual(problems, []);
    await ctx.close();
  });
  test("search finds a setting name across the systems pages", async () => {
    const { ctx, page } = await open(BASE, DESKTOP);
    await page.click(".search-btn");
    await page.fill("#palette-input", "RESEND_API_KEY");
    await page.waitForTimeout(300);
    assert.match(await page.textContent(".palette-list"), /Contact form/);
    await ctx.close();
  });
  test("? opens the shortcuts panel; g then w goes to the Setup wizard; the tour can be replayed", async () => {
    const { ctx, page, problems } = await open(BASE, DESKTOP, "lobby", { bypassCSP: true });
    await page.keyboard.press("Shift+Slash");
    await page.waitForSelector("dialog.help[open]");
    assert.match(await page.textContent("dialog.help"), /Keyboard shortcuts/);
    await page.waitForTimeout(300); // let the opening animation finish before measuring contrast
    assert.deepEqual(await axe(page), []);
    await page.click("#replay-tour");
    await page.waitForSelector("dialog.tour[open]");
    assert.match(await page.textContent("dialog.tour"), /Step 1 of 4/);
    await page.click("dialog.tour >> text=Skip tour");
    assert.equal(await page.isVisible("dialog.tour"), false);
    await page.keyboard.press("g");
    await page.keyboard.press("w");
    await page.waitForFunction(() => location.hash === "#/checklist" && /Setup wizard/.test(document.querySelector("main h1")?.textContent || ""));
    assert.match(await page.textContent(".crumb"), /HQ.*Setup wizard/);
    assert.deepEqual(problems, []);
    await ctx.close();
  });
  test("Setup wizard: every step has a verify test, and an admin's tick saves with a toast", async () => {
    const { ctx, page } = await open(BASE, DESKTOP, "checklist");
    const steps = await page.locator(".wizard > li").count();
    assert.ok(steps >= 20, `steps: ${steps}`);
    assert.equal(await page.locator(".wizard > li", { hasText: "How to verify" }).count(), steps);
    const box = page.locator("#chk-todo-edit");
    const before = await box.isChecked();
    await box.click();
    await page.waitForSelector(".toast");
    assert.equal(await box.isChecked(), !before);
    await box.click(); // put it back
    await page.waitForTimeout(300);
    await ctx.close();
  });
  test("Preflight lists settings and migrations as yes or no, and what is still missing", async () => {
    const { ctx, page } = await open(BASE, DESKTOP, "admin/preflight");
    const text = await page.textContent("main");
    assert.match(text, /COMMAND_DB/);
    assert.match(text, /0001_command\.sql/);
    assert.match(text, /Still missing|Preflight passes/);
    assert.ok(!/change-me|BEGIN [A-Z ]*KEY/.test(text));
    await ctx.close();
  });
  test("the Lobby shows the five live tiles, each with a state rather than an error", async () => {
    const { ctx, page } = await open(BASE, DESKTOP, "lobby");
    const labels = await page.locator(".live-tiles .card-label").allTextContents();
    assert.deepEqual(labels.map((l) => l.trim()), ["gleyde.com", "Live branch", "Last deploy", "CI · Gleyde Security", "Oldest setup step"]);
    assert.ok(!/undefined|NaN|\[object/.test(await page.textContent(".live-tiles")));
    await ctx.close();
  });
  test("runbooks show their last-verified date", async () => {
    const { ctx, page } = await open(BASE, DESKTOP, "runbook/contact-could-not-send");
    assert.match(await page.textContent("main"), /Last verified 20\d\d-\d\d-\d\d/);
    await ctx.close();
  });
  test("Break glass works without JavaScript and prints", async () => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: PHONE });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/command/break-glass.html`);
    assert.match(await page.textContent("h1"), /Do these first/);
    assert.equal(await page.isVisible(".bg-print"), false, "no Print button without JavaScript");
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.isVisible(".bg-back"), false);
    await ctx.close();
  });
  test("Break glass: no WCAG 2.2 AA violations", async () => {
    const ctx = await browser.newContext({ viewport: DESKTOP, bypassCSP: true });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/command/break-glass.html`);
    assert.deepEqual(await axe(page), []);
    await ctx.close();
  });
  test("XSS in a task title shows as text", async () => {
    const { ctx, page } = await open(BASE, DESKTOP, "tasks");
    const xss = `<img src=x onerror="window.__pwned=1"> E2E ${Date.now().toString(36)}`;
    await page.fill("input[name=title]", xss);
    await page.selectOption("select[name=owner]", "mateo");
    await page.click("form button[type=submit]");
    await page.waitForSelector(`text=${xss.slice(-16)}`);
    assert.equal(await page.evaluate(() => window.__pwned), undefined);
    await ctx.close();
  });
});

describe("Sales floor: Active testing is blocked without a signed authorization", { skip: SKIP }, () => {
  test("the stage menu disables locked stages, and the server refuses them anyway", async () => {
    const { ctx, page } = await open(BASE, DESKTOP, "sales");
    const name = `E2E Gate ${Date.now().toString(36)}`; // not a long digit run: the server redacts those as possible phone numbers or keys
    await page.fill("input[name=business]", name);
    await page.click("form.card button[type=submit]");
    const item = page.locator(".item", { hasText: name });
    await item.waitFor();
    assert.equal(await item.locator('select option[value="testing"]').isDisabled(), true);
    const id = (await item.getAttribute("id")).replace("client-", "");
    const res = await page.evaluate(async (cid) => {
      const me = await (await fetch("/api/command/me")).json();
      const r = await fetch(`/api/command/clients/${cid}`, { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": me.csrf }, body: JSON.stringify({ stage: "testing" }) });
      return { status: r.status, body: await r.json() };
    }, id);
    assert.equal(res.status, 409);
    assert.match(res.body.error, /Active testing is blocked/);
    await ctx.close();
  });
});

describe("Team member view", { skip: SKIP || (!TEAM && "set TEAM_URL to a server whose COMMAND_DEV_EMAIL is not an admin") }, () => {
  test("no Admin floor in the sidebar; admin pages say Admins only; the API refuses with 403", async () => {
    const { ctx, page, problems } = await open(TEAM, DESKTOP);
    assert.equal(await page.locator(".side", { hasText: "Secrets status" }).count(), 0);
    for (const r of ["admin/preflight", "admin/secrets", "admin/log", "admin/leads", "admin/settings"]) {
      await page.goto(`${TEAM}/command/#/${r}`, { waitUntil: "networkidle" });
      await page.waitForSelector("main h1");
      assert.match(await page.textContent("main h1"), /Admins only/, r);
    }
    assert.deepEqual(problems, [], "the admin pages render without calling the admin API");
    const statuses = await page.evaluate(async () => Promise.all(["admin/preflight", "admin/secrets", "admin/log", "admin/leads"].map(async (p) => (await fetch(`/api/command/${p}`)).status)));
    assert.deepEqual(statuses, [403, 403, 403, 403]);
    await ctx.close();
  });
  test("checklist is read-only for team members", async () => {
    const { ctx, page } = await open(TEAM, DESKTOP, "checklist");
    assert.equal(await page.locator("main input[type=checkbox]:not([disabled])").count(), 0);
    await ctx.close();
  });
});

describe("Not signed in: refused, fail closed", { skip: SKIP || (!LOCKED && "set LOCKED_URL to a server with no dev email and no Access settings") }, () => {
  for (const path of ["/command/", "/command/js/app.js", "/command/break-glass.html", "/api/command/me", "/api/command/tasks"]) {
    test(`${path} -> 503 and no content`, async () => {
      const res = await fetch(LOCKED + path);
      assert.equal(res.status, 503);
      const body = await res.text();
      assert.ok(!/<html|import |"user"/.test(body), body.slice(0, 80));
    });
  }
});
