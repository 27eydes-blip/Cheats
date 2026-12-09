// Plays a race in a real browser (capture clock) and saves HUD stills:
//   node scripts/play.mjs <outdir>  ->  countdown, go, corridor, chamber, breach, results (+ a sheet)
// A crude in-page bot drags toward pollen with real mouse events and holds boost (Space).
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = process.argv[2] ?? 'docs/art/play';
const PORT = 4322;
mkdirSync(OUT, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
const names = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${PORT}/?capture&seed=7`);
  await page.waitForFunction(() => window.__hive?.ready);
  for (let i = 0; i < 20; i++) await page.evaluate(() => window.__hive.frame(1 / 60));
  await page.evaluate(async () => { for (let i = 0; i < 60; i++) await window.__hive.frame(1 / 60); });
  {
    const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
    writeFileSync(`${OUT}/title.1x.png`, Buffer.from(url.split(',')[1], 'base64'));
    names.push('title');
  }
  // tap PLAY like a player would
  await page.mouse.click(195, 660);
  const snap = async (name) => {
    const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
    writeFileSync(`${OUT}/${name}.1x.png`, Buffer.from(url.split(',')[1], 'base64'));
    names.push(name);
    const r = await page.evaluate(() => window.__hive.race());
    console.log(name, JSON.stringify(r));
  };
  const step = async (n) => {
    for (let i = 0; i < n; i++) await page.evaluate(() => window.__hive.frame(1 / 60));
  };
  await step(110);
  await snap('intro');
  await step(160);
  await snap('go');
  // drag: finger down in the lower middle, sweep side to side while racing
  await page.mouse.move(195, 600);
  await page.mouse.down();
  let x = 195;
  const shots = { 6: 'corridor', 15: 'chamber', 52: 'breach' };
  for (let sec = 1; sec <= 120; sec++) {
    const r = await page.evaluate(() => window.__hive.race());
    if (!r || r.phase === 'finished') break;
    if (sec % 3 === 0) await page.keyboard.down(' ');
    if (sec % 3 === 1) await page.keyboard.up(' ');
    for (let k = 0; k < 6; k++) {
      x += Math.sin(sec * 1.7 + k) * 14;
      x = Math.max(60, Math.min(330, x));
      await page.mouse.move(x, 600 + Math.sin(sec + k) * 20);
      await step(10);
    }
    if (shots[sec]) await snap(shots[sec]);
    if (r.surge > 2 && !names.includes('surge')) await snap('surge');
    if (r.draft > 0.6 && !names.includes('draft')) await snap('draft');
  }
  await page.mouse.up();
  await page.keyboard.up(' ');
  await step(90);
  await snap('results');
  // rematch: must restart in under a second
  const t0 = Date.now();
  await page.mouse.click(195, Math.round(844 * 0.7) + 20);
  await step(2);
  const r = await page.evaluate(() => window.__hive.race());
  console.log('rematch', JSON.stringify(r), `${Date.now() - t0} ms`);
  console.log('errors', JSON.stringify(errors));
} finally {
  await browser.close();
  server.kill();
}
execFileSync('python3', ['scripts/art_sheet.py', OUT, ...names], { stdio: 'inherit' });
