// Wildlife screenshots into docs/screenshots/. Usage: node scripts/shots-animals.cjs [baseUrl] [seed]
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
  await page.waitForFunction(() => window.aeon?.game?.renderer?.ents?.length > 0, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  // Find the densest 16×16-tile patch of land animals and look at it.
  const spot = await page.evaluate(() => {
    const e = window.aeon.game.renderer.ents;
    const grid = new Map();
    for (let o = 0; o < e.length; o += 6) {
      if (e[o + 4] < 11 || e[o + 4] === 22 || e[o + 4] === 23 || e[o + 4] === 24) continue;
      const k = `${Math.floor(e[o] / 16)},${Math.floor(e[o + 1] / 16)}`;
      grid.set(k, (grid.get(k) ?? 0) + 1);
    }
    let best = null, n = 0;
    for (const [k, v] of grid) if (v > n) { n = v; best = k; }
    const [gx, gy] = best.split(",").map(Number);
    return { x: gx * 16 + 8, y: gy * 16 + 8, n };
  });
  console.log("spot", spot);
  const look = async (zoom) => {
    await page.evaluate(({ s, zoom }) => { const g = window.aeon.game; g.cam.x = s.x * 4; g.cam.y = s.y * 4; g.cam.zoom = zoom; }, { s: spot, zoom });
    await page.waitForTimeout(1200);
  };
  await look(4);
  await page.screenshot({ path: out("24-wildlife.png") });
  // Divine Eye on the nearest animal.
  await page.click('[aria-label="Inspect"]');
  const ent = await page.evaluate((s) => window.aeon.game.nearestEntity(s.x, s.y, 12), spot);
  await page.evaluate((e) => window.aeon.inspect.show(e.x, e.y), ent);
  await page.waitForTimeout(900);
  await page.screenshot({ path: out("25-animal-inspect.png") });
  // Codex: creatures tab.
  await page.evaluate(() => window.aeon.game.discovered.forEach(() => 0));
  await page.evaluate(() => window.aeon.codex("creatures"));
  await page.waitForTimeout(600);
  await page.screenshot({ path: out("26-codex-creatures.png") });
  console.log(errors.length ? errors.join("\n") : "no errors");
  await browser.close();
})();
