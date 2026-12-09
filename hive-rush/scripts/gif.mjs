// Records a GIF of a raced stretch: node scripts/gif.mjs <out.gif> <seed> <startSec> <seconds> [fps] [playback speed] [colours]
// Bot input as in replay.mjs, or BOT=0.9 for the playtest's skilled bot (src/sim/bot.ts); frames at internal resolution, internal resolution, 96 colours.
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';

const [OUT = 'race.gif', SEED = '3', START = '0', SECS = '8', FPS = '15', SPEED = '1', COLS = '96'] = process.argv.slice(2);
const PORT = 4390;
const dir = `${OUT}.frames`;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
let n = 0;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/?capture&race&seed=${SEED}`);
  await page.waitForFunction(() => window.__hive?.ready);
  const step = (k) => page.evaluate(async (k) => { for (let i = 0; i < k; i++) await window.__hive.frame(1 / 60); }, k);
  const BOT = Number(process.env.BOT ?? 0);
  if (BOT) await page.evaluate(([k, s]) => window.__hive.autopilot(k, s), [BOT, Number(SEED) * 77 + 1000]);
  else {
    await page.mouse.move(195, 560);
    await page.mouse.down();
  }
  let surges = 0;
  let wasSurge = false;
  let x = 195;
  let y = 560;
  let ph = Number(SEED);
  const per = Math.round(60 / Number(FPS));
  const total = Math.round((Number(START) + Number(SECS)) * 60 / per);
  const first = Math.round((Number(START) * 60) / per);
  let after = -1;
  for (let f = 0; f < total; f++) {
    // once the race is over, hands off: hold the results for 3 s and stop (Space would rematch)
    if (after < 0 && (await page.evaluate(() => window.__hive.race()?.phase)) === 'finished') {
      after = f;
      await page.keyboard.up(' ');
      await page.mouse.up();
    }
    if (after >= 0) {
      if (f - after > 3 * Number(FPS)) break;
      await step(per);
      const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
      writeFileSync(`${dir}/${String(n++).padStart(4, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
      continue;
    }
    const st = await page.evaluate(() => window.__hive.race()?.surge ?? 0);
    if (st > 0 && !wasSurge) surges++, console.log(`surge at frame ${f} (${((f * per) / 60).toFixed(1)} s)`);
    wasSurge = st > 0;
    if (BOT) {
      await step(per);
      if (f >= first) {
        const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
        writeFileSync(`${dir}/${String(n++).padStart(4, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
      }
      continue;
    }
    ph += 0.06 * per;
    x = Math.max(40, Math.min(350, x + Math.sin(ph * 1.3) * 3 * per));
    y = Math.max(420, Math.min(700, y + Math.cos(ph) * 1.6 * per));
    await page.mouse.move(x, y);
    if (f % 40 === 0) await page.keyboard.down(' ');
    if (f % 40 === 18) await page.keyboard.up(' ');
    await step(per);
    if (f >= first) {
      const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
      writeFileSync(`${dir}/${String(n++).padStart(4, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
    }
  }
  console.log(`surges: ${surges}`);
} finally {
  await browser.close();
  server.kill();
}
execFileSync('python3', ['-c', `
import glob
from PIL import Image
fs=sorted(glob.glob('${dir}/*.png'))
ims=[Image.open(f).convert('RGB') for f in fs]
ims=[im.quantize(colors=${COLS},method=Image.Quantize.MEDIANCUT,dither=Image.Dither.NONE) for im in ims]
ims[0].save('${OUT}',save_all=True,append_images=ims[1:],duration=int(1000/${FPS}/${SPEED}),loop=0,optimize=True)
print('gif',len(ims))
`], { stdio: 'inherit' });
rmSync(dir, { recursive: true, force: true });
