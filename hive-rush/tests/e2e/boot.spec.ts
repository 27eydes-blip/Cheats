import { expect, test, type Page } from '@playwright/test';

const CREDIT = 'Gleyde Technologies, LLC · Created by Sam Eyde III';

async function boot(page: Page, query = ''): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/${query}`);
  await page.waitForFunction(() => window.__hive?.ready === true, null, { timeout: 30_000 });
  expect(errors).toEqual([]);
}

const sizes = [
  { name: 'iPhone portrait', width: 390, height: 844, dpr: 3 },
  { name: 'iPhone landscape', width: 844, height: 390, dpr: 3 },
  { name: 'desktop', width: 1280, height: 800, dpr: 1 },
];

for (const s of sizes) {
  test.describe(s.name, () => {
    test.use({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.dpr });

    test('integer-scaled pixel canvas with the credit', async ({ page }) => {
      await boot(page, '?capture');
      const info = await page.evaluate(() => {
        const c = document.querySelector('#game canvas') as HTMLCanvasElement;
        const r = c.getBoundingClientRect();
        return { res: window.__hive!.res!, cw: c.width, ch: c.height, cssW: r.width, cssH: r.height, dpr: devicePixelRatio, rendering: getComputedStyle(c).imageRendering, label: c.getAttribute('aria-label'), credit: document.querySelector('#credit')?.textContent };
      });
      const short = Math.min(info.res.width, info.res.height);
      expect(short).toBeGreaterThanOrEqual(180);
      expect(short).toBeLessThanOrEqual(216);
      expect(info.cw).toBe(info.res.width);
      expect(info.ch).toBe(info.res.height);
      expect(Number.isInteger(info.res.scale)).toBe(true);
      expect(Math.abs(info.cssW * info.dpr - info.cw * info.res.scale)).toBeLessThan(1);
      expect(Math.abs(info.cssH * info.dpr - info.ch * info.res.scale)).toBeLessThan(1);
      expect(['pixelated', 'crisp-edges', 'optimizespeed']).toContain(info.rendering);
      expect(info.label).toContain(CREDIT);
      expect(info.credit).toContain(CREDIT);
    });
  });
}

test.describe('frame', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

  test('draws a rich, non-blank frame and the title credit band', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 30; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    const px = await page.evaluate(() => window.__hive!.pixels());
    const colours = new Set<number>();
    let luma = 0;
    for (let i = 0; i < px.data.length; i += 4) {
      colours.add((px.data[i]! << 16) | (px.data[i + 1]! << 8) | px.data[i + 2]!);
      luma += px.data[i]! * 0.3 + px.data[i + 1]! * 0.59 + px.data[i + 2]! * 0.11;
    }
    luma /= px.data.length / 4;
    expect(colours.size).toBeGreaterThan(24);
    expect(luma).toBeGreaterThan(30);
    expect(luma).toBeLessThan(230);
    // the bottom rows hold the dark credit band with light text on it
    let light = 0;
    for (let y = px.h - 8; y < px.h - 3; y++) for (let x = 0; x < px.w; x++) {
      const i = (y * px.w + x) * 4;
      if (px.data[i]! > 180 && px.data[i + 1]! > 160) light++;
    }
    expect(light).toBeGreaterThan(40);
  });

  test('is deterministic: same seed and clock, same pixels', async ({ page }) => {
    const grab = async (): Promise<string> => {
      await boot(page, '?capture&notitle&at=700');
      for (let i = 0; i < 45; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
      return page.evaluate(async () => {
        const px = await window.__hive!.pixels();
        let h = 2166136261;
        for (const b of px.data) h = Math.imul(h ^ b, 16777619);
        return (h >>> 0).toString(16);
      });
    };
    const a = await grab();
    const b = await grab();
    expect(a).toBe(b);
  });
});

test.describe('frame rate', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

  test('holds 60 fps in real time with a 60 Hz fixed-step sim', async ({ page, browserName }) => {
    await boot(page);
    await page.waitForTimeout(1000);
    const r = await page.evaluate(async () => {
      const h = window.__hive!;
      h.resetStats();
      const f0 = h.frames;
      const t0 = h.stats().ticks;
      const start = performance.now();
      await new Promise((res) => setTimeout(res, 4000));
      const secs = (performance.now() - start) / 1000;
      const s = h.stats();
      return { fps: (h.frames - f0) / secs, tickRate: (s.ticks - t0) / secs, cpuP50: s.cpuP50, cpuP95: s.cpuP95, phases: s.phases };
    });
    console.log(`[perf ${browserName}] ${JSON.stringify(r)}`);
    test.info().annotations.push({ type: 'perf', description: JSON.stringify(r) });
    // sim always runs at 60 Hz regardless of display rate
    expect(r.tickRate).toBeGreaterThan(56);
    expect(r.tickRate).toBeLessThan(64);
    // The game's own per-frame work must fit a 60 fps budget (16.7 ms) with headroom on every engine.
    expect(r.cpuP95).toBeLessThan(12);
    // Wall-clock fps also depends on the compositor. GPU-less CI runners draw WebGL in software,
    // so CI sets a lower floor through FPS_MIN; on a machine with a GPU the default is 55.
    const min = Number(process.env.FPS_MIN ?? (browserName === 'chromium' ? 55 : 30));
    expect(r.fps).toBeGreaterThan(min);
  });

  test('holds the CPU budget mid-race, through a corridor into the Great Chamber', async ({ page, browserName }) => {
    // the title hovers in the Chamber; the race itself starts in the first corridor
    await boot(page, '?notitle');
    await page.waitForTimeout(1000);
    const r = await page.evaluate(async () => {
      const h = window.__hive!;
      h.resetStats();
      await new Promise((res) => setTimeout(res, 4000));
      const s = h.stats();
      return { cpuP50: s.cpuP50, cpuP95: s.cpuP95, phases: s.phases };
    });
    console.log(`[perf-race ${browserName}] ${JSON.stringify(r)}`);
    expect(r.cpuP95).toBeLessThan(12);
  });
});

test.describe('race', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

  test('tapping the title starts a race that counts down, then races; rematch restarts at once', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 10; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    expect(await page.evaluate(() => window.__hive!.race())).toBeNull();
    await page.mouse.click(195, 660);
    await page.evaluate(() => window.__hive!.frame(1 / 60));
    const r0 = await page.evaluate(() => window.__hive!.race());
    expect(r0?.phase).toBe('countdown');
    // the countdown (with the rival intro cards) is 4.4 s
    for (let i = 0; i < 330; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    const r1 = await page.evaluate(() => window.__hive!.race());
    expect(r1?.phase).toBe('racing');
    expect(r1!.s).toBeGreaterThan(5);
    // a fresh race replaces the old one instantly
    await page.evaluate(() => window.__hive!.startRace());
    await page.evaluate(() => window.__hive!.frame(1 / 60));
    expect((await page.evaluate(() => window.__hive!.race()))?.phase).toBe('countdown');
  });

  test('the title menu: Settings opens a panel that saves, the others say coming soon', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 10; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    // the SETTINGS pill sits under PLAY, at the left of the row
    const btn = await page.evaluate(() => {
      const c = document.querySelector('#game canvas')!.getBoundingClientRect();
      return { x: c.left, y: c.top, w: c.width, h: c.height };
    });
    const res = await page.evaluate(() => window.__hive!.res!);
    const frameToCss = (fx: number, fy: number) => ({ x: btn.x + (fx / res.width) * btn.w, y: btn.y + (fy / res.height) * btn.h });
    const rects = await page.evaluate(() => window.__hive!.menu());
    expect(rects.map((m) => m.id)).toEqual(['settings', 'garage', 'daily', 'ranks']);
    const g = rects[1]!;
    const pg = frameToCss(g.x + g.w / 2, g.y + g.h / 2);
    await page.mouse.click(pg.x, pg.y);
    await page.evaluate(() => window.__hive!.frame(1 / 60));
    expect(await page.evaluate(() => window.__hive!.race())).toBeNull();
    const st = rects[0]!;
    const ps = frameToCss(st.x + st.w / 2, st.y + st.h / 2);
    await page.mouse.click(ps.x, ps.y);
    await expect(page.locator('#settings')).toBeVisible();
    await page.getByLabel('HAPTICS').uncheck();
    await page.getByRole('button', { name: 'DONE' }).click();
    await expect(page.locator('#settings')).toBeHidden();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.settings.v1') ?? '{}'));
    expect(saved.haptics).toBe(false);
    expect(await page.evaluate(() => window.__hive!.race())).toBeNull();
  });

  test('holds the CPU budget racing five rivals', async ({ page, browserName }) => {
    await boot(page, '?race');
    await page.waitForTimeout(5000);
    const r = await page.evaluate(async () => {
      const h = window.__hive!;
      h.resetStats();
      await new Promise((res) => setTimeout(res, 4000));
      const s = h.stats();
      return { cpuP50: s.cpuP50, cpuP95: s.cpuP95, race: h.race() };
    });
    console.log(`[perf-play ${browserName}] ${JSON.stringify(r)}`);
    expect(r.race?.phase).toBe('racing');
    expect(r.cpuP95).toBeLessThan(12);
  });
});
