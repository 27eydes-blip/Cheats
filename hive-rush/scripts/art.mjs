// Art-review capture: one still per space type (plus the title) at fixed seeds, phone size
// (195x422 internal, nearest-neighbour upscaled 6x), and a side-by-side contact sheet.
//   node scripts/art.mjs <round>   ->  docs/art/round-NN/*.png + sheet.png
// Shots come from the build (window.__hive.shots()) so they follow the track data; a build
// without it (round 00, the old tunnel) falls back to the old zone positions.
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const round = String(process.argv[2] ?? '00').padStart(2, '0');
const OUT = `docs/art/round-${round}`;
const PORT = 4321;
mkdirSync(OUT, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const FALLBACK = [
  { name: 'title', s: 2, title: true },
  { name: 'forager', s: 150 },
  { name: 'nursery', s: 500 },
  { name: 'vault', s: 950 },
  { name: 'stores', s: 1400 },
  { name: 'wasp', s: 1850 },
  { name: 'royal', s: 2250 },
];
const browser = await chromium.launch();
const names = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/?capture&seed=7`);
  await page.waitForFunction(() => window.__hive?.ready);
  // SHOTS="name:s,name:s" captures just those track positions (for quick checks)
  const custom = process.env.SHOTS?.split(',').map((p) => ({ name: p.split(':')[0], s: Number(p.split(':')[1]) }));
  const shots = custom ?? (await page.evaluate(() => (window.__hive.shots ? window.__hive.shots() : null))) ?? FALLBACK;
  for (const shot of shots) {
    const warm = shot.warm ?? 1.5;
    await page.goto(`http://127.0.0.1:${PORT}/?capture&seed=${shot.seed ?? 7}&at=${Math.max(0, shot.s - warm * 17)}${shot.title ? '' : '&notitle'}`);
    await page.waitForFunction(() => window.__hive?.ready);
    for (let i = 0; i < Math.round(warm * 60); i++) await page.evaluate(() => window.__hive.frame(1 / 60));
    const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
    const raw = `${OUT}/${shot.name}.1x.png`;
    writeFileSync(raw, Buffer.from(url.split(',')[1], 'base64'));
    names.push(shot.name);
    const v = await page.evaluate(() => window.__hive.view());
    console.log(shot.name, 's', v.s.toFixed(1));
  }
} finally {
  await browser.close();
  server.kill();
}
execFileSync('python3', ['scripts/art_sheet.py', OUT, ...names], { stdio: 'inherit' });
