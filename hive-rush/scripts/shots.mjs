// Screenshot the attract-mode flythrough at several points of the hive.
// usage: node scripts/shots.mjs [baseUrl] [outDir]   (needs `npm run build && npm run preview`)
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? 'shots';
mkdirSync(out, { recursive: true });

const stops = [
  ['1-forager', 60, 3],
  ['2-nursery', 470, 21],
  ['3-vault', 880, 40],
  ['4-pollen', 1330, 52],
  ['5-wasp', 1800, 66],
  ['6-royal', 2200, 88],
  ['blend-2-3', 700, 30],
];
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
for (const [label, opts] of [
  ['portrait', { ...devices['iPhone 12'] }],
  ['landscape', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }],
]) {
  const page = await browser.newPage(opts);
  for (const [name, d, t] of stops) {
    const extra = process.env.NOTITLE ? '&notitle' : '';
    await page.goto(`${base}?d=${d}&t=${t}&freeze${extra}`);
    await page.waitForFunction(() => (window.__hive?.frames ?? 0) > 5);
    await page.screenshot({ path: `${out}/${label}-${name}.png` });
  }
  await page.close();
}
await browser.close();
console.log('saved to', out);
