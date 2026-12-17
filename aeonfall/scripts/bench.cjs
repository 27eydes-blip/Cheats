// Measures render fps + sim tick cost at several creature counts. Usage: node scripts/bench.cjs [baseUrl]
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:5173/";
const size = +(process.env.SIZE || 512);
(async () => {
  const browser = await chromium.launch();
  for (const n of [0, 5000, 20000]) {
    for (const zoom of ["fit", "close"]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.goto(`${base}?seed=bench-world-1&size=${size}&nowelcome=1&bench=${n}`);
      await page.waitForFunction(() => window.aeon?.game?.renderer, null, { timeout: 30000 });
      await page.waitForTimeout(1500);
      if (zoom === "close") await page.evaluate(() => { const c = window.aeon.game.cam; c.zoomAt(4, c.viewW / 2, c.viewH / 2); });
      await page.waitForTimeout(2500);
      const s = await page.evaluate(() => {
        const st = window.aeon.game.state;
        return { fps: st.fps, ents: st.stats.entities, tickMs: +st.stats.tickMs.toFixed(3), tps: st.stats.ticksPerSec };
      });
      console.log(JSON.stringify({ requested: n, zoom, ...s }));
      await page.close();
    }
  }
  await browser.close();
})();
