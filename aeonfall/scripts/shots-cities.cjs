// In-world city screenshots into docs/screenshots/cities/. Usage: node scripts/shots-cities.cjs [baseUrl] [seed]
const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");
const base = process.argv[2] || "http://localhost:5173/";
const seed = process.argv[3] || "amber-isle-101";
const dir = path.join(__dirname, "..", "docs", "screenshots", "cities");
fs.mkdirSync(dir, { recursive: true });
const out = (n) => path.join(dir, n);

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  await page.goto(`${base}?seed=${seed}&size=256&nowelcome=1`);
  await page.waitForFunction(() => window.aeon?.game?.civ?.cities?.length > 0, null, { timeout: 60000 });
  await page.evaluate(() => window.aeon.game.send({ c: "setSpeed", speed: 25 }));
  await page.waitForFunction(() => window.aeon.game.state.stats.tick > 36000, null, { timeout: 600000, polling: 1000 });
  await page.evaluate(() => { const g = window.aeon.game; g.send({ c: "setPaused", paused: true }); g.state.paused = true; g.send({ c: "setSpeed", speed: 1 }); g.state.speed = 1; });
  await page.waitForTimeout(800);
  const cities = await page.evaluate(() => window.aeon.game.civ.cities.map((c) => ({ id: c.id, name: c.name, people: c.people, x: c.x, y: c.y, tier: c.tier })));
  console.log(cities.map((c) => `${c.name}:${c.people}:t${c.tier}`).join(" "));
  const tick = await page.evaluate(() => window.aeon.game.state.stats.tick);
  // Time of day: noon is tick ≡ 144 (mod 720), deep night ≡ 500.
  const at = async (target) => page.evaluate(({ tick, target }) => { const g = window.aeon.game; const m = ((tick % 720) + 720) % 720; g.debugTimeOffset = ((target - m) + 720) % 720; }, { tick, target });
  const look = async (c, zoom) => {
    await page.evaluate(({ c, zoom }) => { const g = window.aeon.game; g.cam.x = c.x * 4; g.cam.y = c.y * 4 - 6; g.cam.zoom = zoom; }, { c, zoom });
    await page.waitForTimeout(900);
  };
  const best = (people) => cities.filter((c) => c.people === people).sort((a, b) => b.tier - a.tier)[0];
  await at(144);
  const pick = cities.slice().sort((a, b) => b.tier - a.tier)[0];
  // LOD steps on the biggest city.
  for (const [z, n] of [[0.6, "lod-1-icon"], [1.05, "lod-2-cluster"], [2.2, "lod-3-buildings"], [5, "lod-4-close"]]) {
    await look(pick, z);
    await page.screenshot({ path: out(`world-${n}.png`) });
  }
  for (let p = 0; p < 5; p++) {
    const c = best(p);
    if (!c) continue;
    await at(144);
    await look(c, 5);
    await page.screenshot({ path: out(`world-p${p}-day.png`) });
    await at(560);
    await page.waitForTimeout(500);
    await page.screenshot({ path: out(`world-p${p}-night.png`) });
  }
  // Photo mode: UI hidden, 2× export.
  await at(330);
  const d = best(3) ?? pick;
  await look(d, 4.5);
  await page.keyboard.press("p");
  await page.waitForTimeout(400);
  await page.screenshot({ path: out("world-photo-mode.png") });
  const url = await page.evaluate(() => window.aeon.game.renderPhoto(2));
  fs.writeFileSync(out("world-photo-2x.png"), Buffer.from(url.split(",")[1], "base64"));
  await page.keyboard.press("Escape");
  console.log(errors.length ? errors.join("\n") : "no errors");
  await browser.close();
})();
