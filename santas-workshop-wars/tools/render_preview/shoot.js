const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const views = process.argv.slice(2);
  for (const v of views) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    page.on('console', m => { if (m.type() === 'error') console.log(v, 'console error:', m.text()); });
    page.on('pageerror', e => console.log(v, 'page error:', e.message));
    const t = Date.now();
    await page.goto('http://127.0.0.1:8765/viewer.html#' + v);
    await page.waitForFunction(() => window.__rendered === true, null, { timeout: 240000 });
    await page.screenshot({ path: `${v}.png` });
    console.log(v, 'ok', ((Date.now() - t) / 1000).toFixed(1) + 's');
    await page.close();
  }
  await browser.close();
})();
