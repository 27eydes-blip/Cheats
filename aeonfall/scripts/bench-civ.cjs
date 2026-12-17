// Peoples & Cities benchmark: grow a SIZE² world (default 512, the game's own) to ≥ 20 cities, top it up to ~5k agents,
// then measure frame times (rAF) and sim tick cost at fit and close zoom.
// Usage: node scripts/bench-civ.cjs [baseUrl]
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:5173/";
const size = +(process.env.SIZE || 512);
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto(`${base}?seed=bench-world-1&size=${size}&nowelcome=1&bench=4700`);
  await page.waitForFunction(() => window.aeon?.game?.civ?.cities?.length > 0, null, { timeout: 60000 });
  // Fast-forward (with a few extra settler bands) until there are 20 cities.
  await page.evaluate((size) => {
    const g = window.aeon.game;
    g.send({ c: "setSpeed", speed: 25 });
    const f = size / 256;
    const spots = [[60, 60], [190, 70], [70, 190], [190, 190], [128, 40], [40, 128], [215, 128], [128, 215]];
    spots.forEach(([x, y], k) => g.send({ c: "settlers", people: k % 5, x: Math.round(x * f), y: Math.round(y * f) }));
  }, size);
  const t0 = Date.now();
  await page.waitForFunction(() => window.aeon.game.civ.cities.length >= 20, null, { timeout: 600000, polling: 1000 });
  const grow = (Date.now() - t0) / 1000;
  // (bench=4700 scatters creatures at start; with folk that makes ~5k agents.)
  await page.evaluate(() => window.aeon.game.send({ c: "setSpeed", speed: 1 }));
  await page.waitForTimeout(3000);
  const measure = () => page.evaluate(() => new Promise((res) => {
    const times = [];
    let last = performance.now();
    const t0 = last;
    const f = (now) => {
      times.push(now - last);
      last = now;
      if (now - t0 < 5000) requestAnimationFrame(f);
      else {
        times.sort((a, b) => a - b);
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        const st = window.aeon.game.state.stats;
        res({
          fps: +(1000 / avg).toFixed(1), p95ms: +times[Math.floor(times.length * 0.95)].toFixed(1), maxMs: +times[times.length - 1].toFixed(1),
          agents: st.entities, folk: st.folk, cities: st.cities, tickMs: +st.tickMs.toFixed(3), tps: st.ticksPerSec,
        });
      }
    };
    requestAnimationFrame(f);
  }));
  const out = { growSeconds: grow };
  out.fit = await measure();
  await page.evaluate(() => {
    const g = window.aeon.game;
    const c = g.civ.cities.slice().sort((a, b) => b.pop - a.pop)[0];
    g.cam.x = c.x * 4; g.cam.y = c.y * 4; g.cam.zoom = 3;
  });
  await page.waitForTimeout(1000);
  out.close = await measure();
  await page.evaluate(() => window.aeon.game.setRenderOption("relations", true));
  out.relations = await measure();
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
