// Garbage per frame and GC count during a race (Chromium, precise memory info): node scripts/gc-rate.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4336', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const b = await chromium.launch({ args: ['--enable-precise-memory-info'] });
const page = await b.newPage({ viewport: { width: 390, height: 844 } });
await page.goto('http://127.0.0.1:4336/?seed=7');
await page.waitForFunction(() => window.__hive?.ready);
await page.evaluate(() => { window.__hive.race(); window.__hive.autopilot?.(0.9, 7); });
await page.waitForTimeout(8000);
const r = await page.evaluate(() => new Promise((res) => {
  let last = performance.memory.usedJSHeapSize, up = 0, gcs = 0, frames = 0;
  const t0 = performance.now();
  const f = () => {
    const m = performance.memory.usedJSHeapSize;
    if (m >= last) up += m - last; else gcs++;
    last = m; frames++;
    if (performance.now() - t0 < 5000) requestAnimationFrame(f); else res({ frames, kbPerFrame: up / 1024 / frames, gcs });
  };
  requestAnimationFrame(f);
}));
console.log(JSON.stringify(r));
await b.close(); srv.kill();
