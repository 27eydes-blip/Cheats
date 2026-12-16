// Peoples & Cities screenshots into docs/screenshots/. Usage: node scripts/shots-civ.cjs [baseUrl]
const { chromium } = require("playwright");
const path = require("node:path");
const base = process.argv[2] || "http://localhost:5173/";
const out = (n) => path.join(__dirname, "..", "docs", "screenshots", n);

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  await page.goto(`${base}?seed=amber-isle-101&size=256&nowelcome=1`);
  await page.waitForFunction(() => window.aeon?.game?.civ?.cities?.length > 0, null, { timeout: 60000 });
  await page.evaluate(() => window.aeon.game.send({ c: "setSpeed", speed: 25 }));
  await page.waitForFunction(() => window.aeon.game.state.stats.tick > 18000, null, { timeout: 300000, polling: 500 });
  await page.evaluate(() => { const g = window.aeon.game; g.send({ c: "setPaused", paused: true }); g.debugTimeOffset = 0; });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out("12-cities-far.png") });
  await page.evaluate(() => window.aeon.game.setRenderOption("relations", true));
  await page.waitForTimeout(500);
  await page.screenshot({ path: out("13-relations.png") });
  await page.evaluate(() => window.aeon.game.setRenderOption("relations", false));
  const cities = await page.evaluate(() => window.aeon.game.civ.cities.map((c) => ({ id: c.id, people: c.people, x: c.x, y: c.y, pop: c.pop, tier: c.tier })));
  // A close-up of the biggest city of each of two different peoples.
  const byPop = cities.slice().sort((a, b) => b.pop - a.pop);
  const picks = [byPop[0]];
  const second = byPop.find((c) => c.people !== byPop[0].people);
  if (second) picks.push(second);
  for (const [k, c] of picks.entries()) {
    await page.evaluate((c) => { const g = window.aeon.game; g.cam.x = c.x * 4; g.cam.y = c.y * 4; g.cam.zoom = 3; }, c);
    await page.waitForTimeout(800);
    await page.screenshot({ path: out(`14-city-close-${k + 1}.png`) });
  }
  // City inspect panel with a relation expanded.
  await page.click('[aria-label="Inspect"]');
  await page.evaluate((c) => window.aeon.inspect.show(c.x, c.y), byPop[0]);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: out("15-city-panel.png") });
  const row = await page.$(".rel-head");
  if (row) {
    await row.click({ timeout: 5000 });
    await page.waitForTimeout(400);
    await page.evaluate(() => document.querySelector(".rel.open")?.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: out("15b-relation-why.png") });
  }
  await page.keyboard.press("Escape");
  await page.click('[data-side="codex"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: out("16-codex.png") });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  await page.click('[data-side="chronicle"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: out("17-chronicle.png") });
  const summary = await page.evaluate(() => ({ stats: window.aeon.game.state.stats, chronicle: window.aeon.game.chronicle.length }));
  console.log(JSON.stringify({ cities: cities.length, tick: summary.stats.tick, folk: summary.stats.folk, chronicle: summary.chronicle }));
  console.log(errors.length ? errors.join("\n") : "no console errors");
  await browser.close();
})();
