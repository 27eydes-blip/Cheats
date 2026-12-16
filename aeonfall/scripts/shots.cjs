// Playwright smoke test + screenshots. Usage: node scripts/shots.cjs [baseUrl]
// Starts nothing itself: run `npm run dev` (or `npm run preview`) first.
const { chromium, devices } = require("playwright");
const path = require("node:path");

const base = process.argv[2] || "http://localhost:5173/";
const out = (n) => path.join(__dirname, "..", "shots", n);

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page) => {
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  };

  // Desktop
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  watch(page);
  await page.goto(`${base}?seed=amber-isle-101`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: out("01-loading.png") });
  await page.waitForSelector(".modal", { timeout: 20000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: out("02-welcome.png") });
  await page.click("[data-close]");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out("03-world.png") });

  // Paint with a few powers.
  const box = { x: 640, y: 400 };
  await page.click('[data-power="raise"]');
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  for (let i = 0; i < 20; i++) await page.mouse.move(box.x + i * 6, box.y + Math.sin(i / 3) * 20);
  await page.mouse.up();
  await page.click('[data-power="lava"]');
  await page.mouse.move(520, 300);
  await page.mouse.down();
  await page.mouse.move(560, 330, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const undoDepth = await page.evaluate(() => window.aeon.game.state.stats.undoDepth);
  // Zoom in on the center to show sprites.
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -300);
  await page.waitForTimeout(800);
  await page.screenshot({ path: out("04-zoomed.png") });
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);
  const undoAfter = await page.evaluate(() => window.aeon.game.state.stats.undoDepth);
  const stats = await page.evaluate(() => window.aeon.game.state);
  console.log("desktop:", JSON.stringify({ undoDepth, undoAfter, fps: stats.fps, ents: stats.stats.entities, tick: stats.stats.tick }));

  // Creatures tab with silhouettes
  await page.click('[data-tab="creatures"]');
  await page.waitForTimeout(200);
  await page.screenshot({ path: out("05-creatures-tab.png") });

  // Milestone 2 scenes: close-up water, night, winter, saves.
  await page.keyboard.press("Escape");
  await page.evaluate(() => { const g = window.aeon.game; g.cam.fit(); g.cam.zoomAt(3.2, g.cam.viewW / 2, g.cam.viewH / 2); });
  await page.waitForTimeout(600);
  await page.screenshot({ path: out("08-rivers-close.png") });
  await page.evaluate(() => { window.aeon.game.debugTimeOffset = 300; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: out("09-night.png") });
  await page.evaluate(() => { const g = window.aeon.game; g.debugTimeOffset = 0; g.cam.fit(); g.send({ c: "setSpeed", speed: 25 }); });
  await page.waitForFunction(() => window.aeon.game.state.stats.tick > 1000, null, { timeout: 30000 });
  await page.evaluate(() => { const g = window.aeon.game; g.send({ c: "setPaused", paused: true }); });
  await page.waitForTimeout(1500);
  const season = await page.evaluate(() => window.aeon.game.state.stats.tick);
  await page.screenshot({ path: out("10-winter.png") });
  console.log("winter tick", season);
  await page.evaluate(() => window.aeon.autosave());
  await page.click('.hud-right .px-btn[title="Menu"]');
  await page.click("text=Saves / load / import");
  await page.waitForSelector(".save-row", { timeout: 10000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: out("11-saves.png") });
  await page.keyboard.press("Escape");

  // Persistence: reload the page and continue the autosaved world from IndexedDB.
  const savedTick = await page.evaluate(() => window.aeon.game.state.stats.tick);
  await page.goto(`${base}?seed=some-other-seed`);
  await page.waitForSelector('[data-action="continue"]', { timeout: 20000 });
  await page.click('[data-action="continue"]');
  await page.waitForFunction((t) => window.aeon?.game?.state.seed === "amber-isle-101" && window.aeon.game.state.stats.tick >= t, savedTick, { timeout: 20000 });
  const restored = await page.evaluate(() => ({ seed: window.aeon.game.state.seed, tick: window.aeon.game.state.stats.tick }));
  console.log("restored", JSON.stringify(restored), "saved tick", savedTick);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: out("12-continued.png") });

  // Mobile (touch)
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const m = await ctx.newPage();
  watch(m);
  await m.goto(`${base}?seed=amber-isle-101`);
  await m.waitForSelector(".modal", { timeout: 20000 });
  await m.waitForTimeout(300);
  await m.screenshot({ path: out("06-mobile-welcome.png") });
  await m.tap("[data-close]");
  await m.waitForTimeout(800);
  await m.screenshot({ path: out("07-mobile-world.png") });

  await browser.close();
  if (errors.length) {
    console.error("ERRORS:\n" + errors.join("\n"));
    process.exit(1);
  }
  console.log("ok");
})();
