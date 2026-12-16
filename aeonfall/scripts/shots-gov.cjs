// Government screenshots into docs/screenshots/. Usage: node scripts/shots-gov.cjs [baseUrl] [seed]
const { chromium } = require("playwright");
const path = require("node:path");
const base = process.argv[2] || "http://localhost:5173/";
const seed = process.argv[3] || "amber-isle-101";
const out = (n) => path.join(__dirname, "..", "docs", "screenshots", n);

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  await page.goto(`${base}?seed=${seed}&size=256&nowelcome=1`);
  await page.waitForFunction(() => window.aeon?.game?.civ?.cities?.length > 0, null, { timeout: 60000 });
  await page.evaluate(() => window.aeon.game.send({ c: "setSpeed", speed: 25 }));
  // Run until the Republic of the Dunes has held a couple of general elections.
  await page.waitForFunction(() => {
    const g = window.aeon.game;
    const fed = g.civ?.polities?.find((p) => p.type === "constitutional");
    return g.state.stats.tick > 30000 && (!fed || g.state.stats.tick > 30000);
  }, null, { timeout: 600000, polling: 1000 });
  await page.evaluate(() => window.aeon.game.send({ c: "setPaused", paused: true }));
  await page.waitForTimeout(800);
  const pols = await page.evaluate(() => window.aeon.game.civ.polities.map((p) => ({ id: p.id, type: p.type, name: p.name, capital: p.capital, cities: p.cities.length, backsliding: p.backsliding })));
  console.log(JSON.stringify(pols));
  const fed = pols.find((p) => p.type === "constitutional") ?? pols.find((p) => p.cities > 1) ?? pols[0];
  const cap = await page.evaluate((id) => window.aeon.game.civ.cities.find((c) => c.id === id), fed.capital);
  // Politics overlay over the whole map.
  await page.evaluate((c) => { const g = window.aeon.game; g.setRenderOption("politics", true); g.cam.x = c.x * 4; g.cam.y = c.y * 4; g.cam.zoom = 0.9; }, cap);
  await page.waitForTimeout(900);
  await page.screenshot({ path: out("20-politics-overlay.png") });
  await page.evaluate(() => { window.aeon.game.cam.zoom = 2; });
  await page.waitForTimeout(700);
  await page.screenshot({ path: out("20b-politics-overlay-near.png") });
  await page.evaluate(() => window.aeon.game.setRenderOption("politics", false));
  // City panel with the government section.
  await page.click('[aria-label="Inspect"]');
  await page.evaluate((c) => { const g = window.aeon.game; g.cam.x = c.x * 4; g.cam.y = c.y * 4; g.cam.zoom = 2.5; window.aeon.inspect.show(c.x, c.y); }, cap);
  await page.waitForTimeout(1800);
  await page.evaluate(() => { const el = [...document.querySelectorAll(".inspect h4")].find((x) => x.textContent === "Government"); el?.scrollIntoView({ block: "start" }); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: out("21-government-section.png") });
  // Full government modal.
  await page.click("text=Government…");
  await page.waitForTimeout(600);
  await page.screenshot({ path: out("22-government-panel.png") });
  await page.evaluate(() => { const m = document.querySelector(".modal.gov"); if (m) m.scrollTop = 900; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: out("22b-government-panel-republic.png") });
  await page.evaluate(() => { const m = document.querySelector(".modal.gov"); if (m) m.scrollTop = 2200; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: out("22c-government-factions.png") });
  // Election night.
  const en = await page.$("text=Election night…");
  if (en) {
    await en.click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: out("23-election-night.png") });
  } else console.log("no election results to show");
  console.log(errors.length ? errors.join("\n") : "no console errors");
  await browser.close();
})();
