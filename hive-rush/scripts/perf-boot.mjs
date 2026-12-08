// The e2e frame-rate gate's scenario (boot, wait 1 s, sample 4 s), with URL variants to compare.
// npm run build && BROWSER=webkit node scripts/perf-boot.mjs "" "nowarm"
import { chromium, firefox, webkit } from 'playwright';
import { spawn } from 'node:child_process';
const PORT = 4323;
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const engine = { chromium, firefox, webkit }[process.env.BROWSER ?? 'chromium'];
const browser = await engine.launch();
const variants = process.argv.slice(2).length ? process.argv.slice(2) : [''];
try {
  for (let rep = 0; rep < Number(process.env.REPS ?? 2); rep++) {
    for (const v of variants) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
      if (process.env.THROTTLE) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.THROTTLE) });
      }
      await page.goto(`http://127.0.0.1:${PORT}/?${v}`);
      await page.waitForFunction(() => window.__hive?.ready);
      await page.waitForTimeout(1000);
      const r = await page.evaluate(async () => {
        window.__hive.resetStats();
        await new Promise((res) => setTimeout(res, 4000));
        return window.__hive.stats();
      });
      const ph = r.phases;
      const f = (k) => `${ph[k].p50.toFixed(1)}/${ph[k].p95.toFixed(1)}`;
      console.log(`${(v || 'default').padEnd(12)} cpu ${r.cpuP50.toFixed(1)}/${r.cpuP95.toFixed(1)} | build ${f('build')} raster ${f('raster')} upload ${f('upload')} render ${f('render')}`);
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}
