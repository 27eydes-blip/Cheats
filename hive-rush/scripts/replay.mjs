// Watched replay: plays a race in a real browser (capture clock) with a bot on real mouse/keys,
// grabbing one frame per second into a contact sheet:  node scripts/replay.mjs <out.png> [seed]
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const OUT = process.argv[2] ?? 'replay.png';
const SEED = Number(process.argv[3] ?? 7);
const PORT = 4323 + (SEED % 50);
const dir = `${dirname(OUT)}/replay-${SEED}`;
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
  await page.mouse.move(195, 560);
  await page.mouse.down();
  let x = 195;
  let y = 560;
  let ph = SEED;
  for (let sec = 0; sec < 110; sec++) {
    const r = await page.evaluate(() => window.__hive.race());
    const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
    writeFileSync(`${dir}/${String(n++).padStart(3, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
    if (r.phase === 'finished' && sec > 3) break;
    for (let k = 0; k < 6; k++) {
      ph += 0.37;
      x = Math.max(40, Math.min(350, x + Math.sin(ph * 1.3) * 18));
      y = Math.max(420, Math.min(700, y + Math.cos(ph) * 10));
      await page.mouse.move(x, y);
      if ((sec + k) % 7 === 0) await page.keyboard.down(' ');
      if ((sec + k) % 7 === 3) await page.keyboard.up(' ');
      await step(10);
    }
  }
  await page.mouse.up();
  await step(150);
  const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
  writeFileSync(`${dir}/${String(n++).padStart(3, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
} finally {
  await browser.close();
  server.kill();
}
execFileSync('python3', ['-c', `
import glob
from PIL import Image
fs=sorted(glob.glob('${dir}/*.png'))
ims=[Image.open(f).convert('RGB') for f in fs]
w,h=ims[0].size; cols=12; rows=(len(ims)+cols-1)//cols
c=Image.new('RGB',(cols*(w+2),rows*(h+2)),(0,0,0))
for i,im in enumerate(ims): c.paste(im,((i%cols)*(w+2),(i//cols)*(h+2)))
c.save('${OUT}')
print('frames',len(ims),c.size)
`], { stdio: 'inherit' });
