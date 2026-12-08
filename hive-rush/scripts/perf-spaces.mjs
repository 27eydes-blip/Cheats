// Real-browser CPU cost per space: boots at each space, lets warm-up finish, samples 2 s.
// BROWSER=webkit node scripts/perf-spaces.mjs
import { chromium, firefox, webkit } from 'playwright';
import { spawn } from 'node:child_process';
const PORT = 4322;
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const engine = { chromium, firefox, webkit }[process.env.BROWSER ?? 'chromium'];
const browser = await engine.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/?notitle&q=0`);
  await page.waitForFunction(() => window.__hive?.ready);
  const shots = await page.evaluate(() => window.__hive.shots());
  for (const s of shots) {
    await page.goto(`http://127.0.0.1:${PORT}/?q=0&at=${s.s - 20}${s.title ? '' : '&notitle'}`);
    await page.waitForFunction(() => window.__hive?.ready);
    await page.waitForTimeout(800);
    const r = await page.evaluate(async () => {
      window.__hive.resetStats();
      await new Promise((res) => setTimeout(res, 1600));
      return window.__hive.stats();
    });
    const ph = r.phases;
    console.log(`${s.name.padEnd(9)} cpu p50 ${r.cpuP50.toFixed(1)} p95 ${r.cpuP95.toFixed(1)} | build ${ph.build.p50.toFixed(1)}/${ph.build.p95.toFixed(1)} raster ${ph.raster.p50.toFixed(1)}/${ph.raster.p95.toFixed(1)} render ${ph.render.p50.toFixed(1)}`);
  }
} finally {
  await browser.close();
  server.kill();
}
