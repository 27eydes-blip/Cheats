// Frame-by-frame capture for the glitch hunt: every frame at 60 fps (no skipping), plus the
// scene's telemetry for each one. node scripts/frames.mjs <outdir> <scenario> [frames]
//   scenarios: title | space:<s> (attract flythrough from track metre s) | surge | race
// Writes <outdir>/<scenario>/NNNNN.png and tele.json. Analyse with scripts/glitch.py.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';

const [OUT = 'frames', SCEN = 'title', N = '240'] = process.argv.slice(2);
const PORT = 4400 + Math.floor(Math.random() * 400);
const dir = `${OUT}/${SCEN.replace(':', '-')}`;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
const tele = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const [kind, arg] = SCEN.split(':');
  const q = kind === 'title' ? '' : kind === 'space' ? `&notitle&at=${arg}` : kind === 'still' ? `&notitle&at=${arg}&speed=0` : kind === 'race' || kind === 'surge' ? '&race' : '';
  await page.goto(`http://127.0.0.1:${PORT}/?capture&seed=7${q}`);
  await page.waitForFunction(() => window.__hive?.ready);
  const step = (k) => page.evaluate(async (k) => { for (let i = 0; i < k; i++) await window.__hive.frame(1 / 60); }, k);
  const bot = kind === 'race' || kind === 'surge';
  if (kind === 'surge') {
    // race to the river, fill Flow, then hold boost through the Surge
    await step(Math.round(60 * (4.4 + 12)));
    await page.evaluate(() => window.__hive.setFlow(1));
  } else await step(2);
  if (bot) {
    await page.mouse.move(195, 560);
    await page.mouse.down();
  }
  let x = 195;
  let ph = 0;
  const total = Number(N);
  for (let f = 0; f < total; f++) {
    if (bot) {
      const r = await page.evaluate(() => window.__hive.race());
      if (r?.phase === 'finished' && kind === 'race') {
        await page.mouse.up();
        await page.keyboard.up(' ');
      } else {
        ph += 0.06;
        x = Math.max(40, Math.min(350, x + Math.sin(ph * 1.3) * 3));
        await page.mouse.move(x, 560 + Math.cos(ph) * 40);
        if (kind === 'surge') {
          if (f === 2) await page.keyboard.down(' ');
        } else {
          if (f % 40 === 0) await page.keyboard.down(' ');
          if (f % 40 === 18) await page.keyboard.up(' ');
        }
      }
    }
    await step(1);
    const t = await page.evaluate(() => ({ ...window.__hive.tele(), race: window.__hive.race() }));
    tele.push(t);
    const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
    writeFileSync(`${dir}/${String(f).padStart(5, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }
  writeFileSync(`${dir}/tele.json`, JSON.stringify(tele));
  console.log(SCEN, 'frames', tele.length, 'errors', JSON.stringify(errors));
} finally {
  await browser.close();
  server.kill();
}
