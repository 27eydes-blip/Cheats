// Before/after art-pass screenshots at fixed zooms: phone (390 px) and desktop, summer day,
// summer night, winter day. Usage: node scripts/shots-artpass.cjs <label> [baseUrl] [seed]
const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");
const label = process.argv[2] || "after";
const base = process.argv[3] || "http://localhost:5173/";
const seed = process.argv[4] || "amber-isle-101";
const dir = path.join(__dirname, "..", "docs", "screenshots", "art-pass");
fs.mkdirSync(dir, { recursive: true });
const VIEWS = [
  { name: "phone", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  { name: "desktop", viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
];
const ZOOMS = { close: 3, far: 1.2 };

// Fast-forward to an exact tick: full speed until close, then slow with fine polling so the
// before and after runs stop at the same moment of the same season.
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
  for (const v of VIEWS) {
    const page = await browser.newPage(v);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}?seed=${seed}&size=256&nowelcome=1`);
    await page.waitForFunction(() => window.aeon?.game?.civ?.cities?.length > 0, null, { timeout: 60000 });
    const shoot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: path.join(dir, `${label}-${v.name}-${name}.png`) }); };
    const tod = async (target) => page.evaluate((target) => { const g = window.aeon.game; const m = g.state.stats.tick % 720; g.renderer.lightOffset = (target - m + 720) % 720; }, target);
    const look = async (c, zoom) => page.evaluate(({ c, zoom }) => { const g = window.aeon.game; g.cam.x = c.x * 4; g.cam.y = c.y * 4; g.cam.zoom = zoom; if (g.cam.targetZoom !== undefined) g.cam.targetZoom = zoom; }, { c, zoom });
    const cities = async () => page.evaluate(() => window.aeon.game.civ.cities.map((c) => ({ x: c.x, y: c.y, tier: c.tier, people: c.people, name: c.name })));
    await runTo(page, 36450); // Highsun, year 31
    let cs = await cities();
    // Same towns in every run (fall back to the biggest if a name is missing).
    const big = cs.find((c) => c.name === "Neraholm") ?? cs.slice().sort((a, b) => b.tier - a.tier)[0];
    const dune = cs.find((c) => c.name === "Qaaad") ?? cs.filter((c) => c.people === 3).sort((a, b) => b.tier - a.tier)[0] ?? big;
    console.log(v.name, "big", big.name, big.tier, "dune", dune.name, dune.tier);
    let md = 1e9, mp = "";
    for (const a of cs) for (const b of cs) if (a !== b) { const d = Math.hypot(a.x - b.x, a.y - b.y); if (d < md) { md = d; mp = `${a.name}-${b.name}`; } }
    console.log(v.name, "closest cities", mp, md.toFixed(1), "tiles");
    await tod(144);
    await look(big, ZOOMS.far); await shoot("overview-day");
    await look(big, ZOOMS.close); await shoot("city-day");
    await look(dune, ZOOMS.close); await shoot("dunes-day");
    await tod(330); await shoot("dunes-dusk");
    await tod(560);
    await look(big, ZOOMS.close); await shoot("city-night");
    await look(dune, ZOOMS.close); await shoot("dunes-night");
    await runTo(page, 37000); // Frostwane, year 31
    await tod(144);
    await look(big, ZOOMS.close); await shoot("city-winter");
    await look(big, ZOOMS.far); await shoot("overview-winter");
    console.log(v.name, errors.length ? errors.join("\n") : "no errors");
    await page.close();
  }
  await browser.close();
})();
