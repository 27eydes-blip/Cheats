// Citizen-scale phone screenshots at the town zoom (3): day town, night town, coast,
// Dunewalker city, and the same inland town in winter, plus 3× magnified crops of each town
// centre. Usage: node scripts/shots-citizens.cjs <label> [baseUrl] [seed]
const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");
const label = process.argv[2] || "after";
const base = process.argv[3] || "http://localhost:5173/";
const seed = process.argv[4] || "amber-isle-101";
const dir = path.join(__dirname, "..", "docs", "screenshots", process.env.SHOT_DIR || "citizens");
fs.mkdirSync(dir, { recursive: true });
const ZOOM = 3;

async function runTo(page, tick) {
  const go = async (speed, until, poll) => {
    await page.evaluate((s) => { const g = window.aeon.game; g.send({ c: "setPaused", paused: false }); g.state.paused = false; g.send({ c: "setSpeed", speed: s }); }, speed);
    await page.waitForFunction((t) => window.aeon.game.state.stats.tick >= t, until, { timeout: 900000, polling: poll });
  };
  await go(25, tick - 300, 250);
  await go(1, tick, 20);
  await page.evaluate(() => { const g = window.aeon.game; g.send({ c: "setPaused", paused: true }); g.state.paused = true; g.send({ c: "setSpeed", speed: 1 }); g.state.speed = 1; });
  await page.waitForTimeout(1200);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}?seed=${seed}&size=256&nowelcome=1`);
  await page.waitForFunction(() => window.aeon?.game?.civ?.cities?.length > 0, null, { timeout: 60000 });
  const shoot = async (name) => {
    await page.waitForTimeout(700);
    const file = path.join(dir, `${label}-${name}.png`);
    await page.screenshot({ path: file });
    // A magnified crop of the town centre (hard pixels) to judge one citizen.
    await page.screenshot({ path: path.join(dir, `${label}-${name}-crop.png`), clip: { x: 110, y: 300, width: 170, height: 170 }, scale: "device" });
  };
  const tod = (target) => page.evaluate((target) => { const g = window.aeon.game; const m = g.state.stats.tick % 720; g.renderer.lightOffset = (target - m + 720) % 720; }, target);
  const look = (c) => page.evaluate(({ c, z }) => { const g = window.aeon.game; g.cam.x = c.x * 4; g.cam.y = c.y * 4; g.cam.zoom = z; }, { c, z: ZOOM });
  const cities = () => page.evaluate(() => window.aeon.game.civ.cities.map((c) => ({ x: c.x, y: c.y, tier: c.tier, people: c.people, name: c.name })));
  const best = (cs, peoples) => cs.filter((c) => peoples.includes(c.people)).sort((a, b) => b.tier - a.tier || a.name.localeCompare(b.name))[0];
  await runTo(page, 36450); // Highsun, year 31
  const cs = await cities();
  const inland = best(cs, [0, 2]) ?? cs[0];
  const coast = best(cs, [1]) ?? cs[0];
  const dune = best(cs, [3]) ?? cs[0];
  console.log("inland", inland.name, inland.tier, "coast", coast.name, coast.tier, "dune", dune.name, dune.tier);
  await tod(144);
  await look(inland); await shoot("town-day");
  await look(coast); await shoot("coast-day");
  await look(dune); await shoot("dunes-day");
  // Festival: the parade on the plaza (render-only debug switch).
  await page.evaluate(() => { window.aeon.game.renderer.cities.debugFestival = true; });
  await look(inland); await shoot("town-festival");
  await look(dune); await shoot("dunes-festival");
  await page.evaluate(() => { window.aeon.game.renderer.cities.debugFestival = false; });
  await tod(560);
  await look(inland); await shoot("town-night");
  await runTo(page, 37000); // Frostwane, year 31
  await tod(144);
  await look(inland); await shoot("town-winter");
  console.log(errors.length ? errors.join("\n") : "no errors");
  await browser.close();
})();
