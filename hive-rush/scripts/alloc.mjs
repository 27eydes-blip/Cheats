// Allocation sites during a race (Chromium sampling heap profiler, GC-collected objects included).
// Build unminified for readable names: npx vite build --minify false && node scripts/alloc.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4335', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 390, height: 844 } });
await page.goto('http://127.0.0.1:4335/?seed=7');
await page.waitForFunction(() => window.__hive?.ready);
await page.waitForTimeout(1500);
await page.evaluate(() => { window.__hive.race(); window.__hive.autopilot?.(0.9, 7); });
await page.waitForTimeout(8000);
const cdp = await page.context().newCDPSession(page);
await cdp.send('HeapProfiler.enable');
const h0 = (await cdp.send('Runtime.getHeapUsage')).usedSize;
await cdp.send('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMinorGC: true, includeObjectsCollectedByMajorGC: true });
const f0 = await page.evaluate(() => window.__hive.frames);
await page.waitForTimeout(5000);
const f1 = await page.evaluate(() => window.__hive.frames);
const { profile } = await cdp.send('HeapProfiler.stopSampling');
const agg = new Map();
let total = 0;
const walk = (n, stack) => {
  const fn = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}:${n.callFrame.columnNumber}`;
  const self = n.selfSize;
  total += self;
  if (self) agg.set(fn, (agg.get(fn) ?? 0) + self);
  for (const c of n.children) walk(c, stack);
};
walk(profile.head, []);
console.log('frames', f1 - f0, 'sampled KB', (total / 1024).toFixed(0), 'KB/frame', (total / 1024 / (f1 - f0)).toFixed(1));
for (const [k, v] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log((v / 1024).toFixed(1).padStart(8), 'KB', k);
await b.close(); srv.kill();
