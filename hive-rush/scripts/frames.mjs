// Frame-by-frame capture for the glitch hunt: every frame at 60 fps (no skipping), plus the
// scene's telemetry for each one. node scripts/frames.mjs <outdir> <scenario> [frames]
//   scenarios: title | space:<s> (attract flythrough from track metre s) | surge | race
//              garage (browse, buy, equip) | results (skilled bot to the finish, then the results)
//              skin:<id> (race in that skin, skilled bot) | test:<id> (Garage test flight)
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
  // a profile far enough along that the Garage has things to buy and the results have a rank-up
  const all = ['honey', 'bumble', 'carpenter', 'hornet', 'neon', 'ghost', 'magma', 'royal'];
  const prof = { v: 1, pollen: 3200, xp: 380, owned: kind === 'skin' || kind === 'test' || kind === 'titleskin' ? all : ['honey', 'bumble', 'hornet'], equipped: kind === 'skin' || kind === 'titleskin' ? arg : 'honey', bests: { 'hive-2400': 53 } };
  await page.addInitScript((p) => localStorage.setItem('hive-rush.profile.v1', p), JSON.stringify(prof));
  const q = kind === 'title' || kind === 'titleskin' || kind === 'garage' || kind === 'test' ? '' : kind === 'results' || kind === 'skin' ? '&race' : kind === 'space' ? `&notitle&at=${arg}` : kind === 'still' ? `&notitle&at=${arg}&speed=0` : kind === 'race' || kind === 'surge' ? '&race' : '';
  await page.goto(`http://127.0.0.1:${PORT}/?capture&seed=7${q}`);
  await page.waitForFunction(() => window.__hive?.ready);
  const step = (k) => page.evaluate(async (k) => { for (let i = 0; i < k; i++) await window.__hive.frame(1 / 60); }, k);
  const bot = kind === 'race' || kind === 'surge';
  if (kind === 'surge') {
    // race to the river, fill Flow, then hold boost through the Surge
    await step(Math.round(60 * (4.4 + 12)));
    await page.evaluate(() => window.__hive.setFlow(1));
  } else await step(2);
  if (kind === 'results' || kind === 'skin') {
    await page.evaluate(() => window.__hive.autopilot(0.9, 4321));
    if (kind === 'results') {
      for (let k = 0; k < 120; k++) {
        await step(60);
        if ((await page.evaluate(() => window.__hive.race()?.phase)) === 'finished') break;
      }
    } else await step(60 * 20);
  }
  if (kind === 'garage') {
    await step(60);
    await page.evaluate(() => window.__hive.openMenu('garage'));
  }
  if (kind === 'test') {
    await step(60);
    await page.evaluate((id) => { window.__hive.openMenu('garage'); window.__hive.garage('select', ['honey', 'bumble', 'carpenter', 'hornet', 'neon', 'ghost', 'magma', 'royal'].indexOf(id)); window.__hive.garage('test'); }, arg);
  }
  // scripted Garage taps, by frame
  const garageScript = { 60: ['next'], 120: ['next'], 180: ['next'], 200: ['buy'], 260: ['equip'], 330: ['prev'], 390: ['select', 7], 450: ['buy'] };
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
    if (kind === 'garage' && garageScript[f]) await page.evaluate(([a, b]) => window.__hive.garage(a, b), garageScript[f]);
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
