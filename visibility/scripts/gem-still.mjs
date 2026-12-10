// Renders the hero gem's static still with the same Three.js code as the live gem, in headless
// Chromium, and saves it as WebP (two widths) in web/img/ (scripts/build.mjs then copies them into public/build/ with hashed names). Run after changing web/gem/core.js:
//   node scripts/gem-still.mjs
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `import { createGem, STILL_T, ASPECT } from './web/gem/core.js';
window.renderStill = async (W) => {
  const H = Math.round(W * ASPECT), c = document.createElement('canvas');
  document.body.append(c);
  const g = await createGem({ canvas: c, width: W, height: H, dpr: 1, still: true,
    makeCanvas: (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }) });
  g.render(STILL_T, 1 / 60, 1);
  return c.toDataURL('image/png');
};`,
    resolveDir: root, loader: 'js',
  },
  bundle: true, format: 'iife', write: false, minify: true, logLevel: 'error',
});
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.setContent('<!doctype html><body style="margin:0;background:#0A1630"></body>');
await page.addScriptTag({ content: out.outputFiles[0].text });
mkdirSync(join(root, 'web/img'), { recursive: true });
const tmp = join(tmpdir(), 'gem-still');
mkdirSync(tmp, { recursive: true });
for (const W of [360, 720]) {
  const url = await page.evaluate((w) => window.renderStill(w), W);
  const png = join(tmp, `gem-${W}.png`);
  writeFileSync(png, Buffer.from(url.split(',')[1], 'base64'));
  const webp = join(root, `web/img/gem-${W}.webp`);
  execFileSync('python3', ['-I', '-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).save(sys.argv[2],"WEBP",quality=82,method=6)', png, webp]);
  console.log(webp);
}
if (errors.length) console.error(errors.join('\n'));
await browser.close();
