// Deterministic flythrough capture. Drives the game's manual clock (capture mode) one 60 Hz
// tick at a time, grabs every 2nd frame at internal resolution (post-FX included), and encodes
//   .capture/flythrough.mp4     20 s zone tour, 30 fps, 2x nearest-neighbour upscale (not committed)
//   docs/stage2/flythrough.gif  5 s excerpt, 12 fps, 2x
//   docs/stage2/*.png            stills (2x)
// Usage: npm run build && npm run capture   (needs ffmpeg on PATH)
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const PORT = 4320;
const OUT = 'docs/stage2';
const TMP = '.capture';
const ENCODE_ONLY = process.env.ENCODE_ONLY === '1';
if (!ENCODE_ONLY) rmSync(TMP, { recursive: true, force: true });
rmSync(`${OUT}/flythrough.mp4`, { force: true });
mkdirSync(TMP, { recursive: true });
mkdirSync(OUT, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));

// the tour: [seconds into the video, action]
const TOUR = [
  [0, { jump: 0, title: true }],
  [4.5, { title: false }],
  [6.0, { jump: 268 }],
  [9.0, { jump: 668 }],
  [12.0, { jump: 1118 }],
  [15.0, { jump: 1568 }],
  [17.5, { jump: 2015 }],
];
const SECONDS = 20.5;
const FPS = 30;

const browser = await chromium.launch();
try {
  if (ENCODE_ONLY) throw new Error('skip');
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/?capture&seed=7`);
  await page.waitForFunction(() => window.__hive?.ready);
  const total = Math.round(SECONDS * 60);
  let next = 0;
  let saved = 0;
  for (let tick = 0; tick < total; tick++) {
    const t = tick / 60;
    while (next < TOUR.length && TOUR[next][0] <= t) {
      const a = TOUR[next][1];
      await page.evaluate((a) => {
        if (a.jump !== undefined) window.__hive.jump(a.jump);
        if (a.title !== undefined) window.__hive.setTitle(a.title);
      }, a);
      next++;
    }
    await page.evaluate(() => window.__hive.frame(1 / 60));
    if (tick % (60 / FPS) === 0) {
      const url = await page.evaluate(() => document.querySelector('#game canvas').toDataURL('image/png'));
      writeFileSync(`${TMP}/f${String(saved).padStart(5, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
      saved++;
    }
  }
  console.log(`captured ${saved} frames`);
} catch (e) {
  if (!ENCODE_ONLY) throw e;
} finally {
  await browser.close();
  server.kill();
}

const ff = (args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
ff(['-framerate', String(FPS), '-i', `${TMP}/f%05d.png`, '-vf', 'scale=iw*2:ih*2:flags=neighbor', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${TMP}/flythrough.mp4`]);
// GIF excerpt: two zone transitions (6.8 s .. 12 s), 12 fps, 2x
ff(['-ss', '6.8', '-t', '5.2', '-framerate', String(FPS), '-i', `${TMP}/f%05d.png`, '-vf', 'fps=12,scale=iw*2:ih*2:flags=neighbor,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none', `${OUT}/flythrough.gif`]);
const stills = { title: 2.0, forager: 5.6, nursery: 8.6, vault: 11.6, stores: 14.6, wasp: 17.3, royal: 20.3 };
for (const [name, t] of Object.entries(stills)) {
  const idx = String(Math.round(t * FPS)).padStart(5, '0');
  ff(['-i', `${TMP}/f${idx}.png`, '-vf', 'scale=iw*2:ih*2:flags=neighbor', `${OUT}/${name}.png`]);
}
console.log('done');
