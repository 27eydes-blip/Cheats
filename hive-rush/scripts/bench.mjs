// Backend benchmark: software raster vs Canvas2D vs Phaser Graphics, same display lists.
// Runs the real game page in Chromium (real time, 60 Hz rAF) at an iPhone-12-sized internal
// target (195x422), at 1x CPU and with 4x CPU throttling (a rough mid-range-phone stand-in),
// and reports per-phase CPU time. Usage: npm run build && npm run bench
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const PORT = 4319;
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));

// quality pinned to full (q=0) for the backend comparison; 'soft+adaptive' lets it adapt
const backends = ['soft', 'canvas', 'graphics', 'soft+adaptive'];
const throttles = [1, 2, 4];
const SECONDS = Number(process.env.BENCH_SECONDS || 6);
const results = [];
const browser = await chromium.launch();
try {
  for (const throttle of throttles) {
    for (const backend of backends) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
      const cdp = await page.context().newCDPSession(page);
      const adaptive = backend.endsWith('+adaptive');
      await page.goto(`http://127.0.0.1:${PORT}/?notitle&at=880&backend=${backend.replace('+adaptive', '')}${adaptive ? '' : '&q=0'}`);
      await page.waitForFunction(() => window.__hive?.ready);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
      await page.waitForTimeout(adaptive ? 6000 : 1500);
      const r = await page.evaluate(async (secs) => {
        const h = window.__hive;
        h.resetStats();
        const f0 = h.frames;
        const t0 = performance.now();
        await new Promise((res) => setTimeout(res, secs * 1000));
        const s = h.stats();
        return { fps: (h.frames - f0) / ((performance.now() - t0) / 1000), quality: h.quality(), ...s };
      }, SECONDS);
      const row = {
        backend,
        throttle,
        fps: +r.fps.toFixed(1),
        cpuP50: +r.cpuP50.toFixed(2),
        cpuP95: +r.cpuP95.toFixed(2),
        build: +r.phases.build.p50.toFixed(2),
        raster: +r.phases.raster.p50.toFixed(2),
        upload: +r.phases.upload.p50.toFixed(2),
        render: +r.phases.render.p50.toFixed(2),
        polys: r.polys,
        quality: r.quality,
      };
      console.log(JSON.stringify(row));
      results.push(row);
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}
mkdirSync('bench', { recursive: true });
writeFileSync('bench/results.json', JSON.stringify({ date: new Date().toISOString(), seconds: SECONDS, results }, null, 2));
const md = [
  '| backend | CPU throttle | adaptive quality | fps | CPU/frame p50 | p95 | build | raster/draw | upload | Phaser render | polys |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...results.map((r) => `| ${r.backend} | ${r.throttle}x | ${r.quality} | ${r.fps} | ${r.cpuP50} ms | ${r.cpuP95} ms | ${r.build} | ${r.raster} | ${r.upload} | ${r.render} | ${r.polys} |`),
].join('\n');
writeFileSync('bench/results.md', md + '\n');
console.log(md);
