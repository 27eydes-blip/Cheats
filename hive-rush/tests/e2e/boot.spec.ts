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

    test('integer-scaled canvas, smooth GPU presentation, with the credit', async ({ page }) => {
      // ?hiout: the 2-3x GPU presentation even on CI's software WebGL (which keeps out = 1)
      await boot(page, '?capture&hiout');
      const info = await page.evaluate(() => {
        const c = document.querySelector('#game canvas') as HTMLCanvasElement;
        const r = c.getBoundingClientRect();
        return { res: window.__hive!.res!, cw: c.width, ch: c.height, cssW: r.width, cssH: r.height, dpr: devicePixelRatio, rendering: getComputedStyle(c).imageRendering, label: c.getAttribute('aria-label'), credit: document.querySelector('#credit')?.textContent };
      });
      const short = Math.min(info.res.width, info.res.height);
      expect(short).toBeGreaterThanOrEqual(180);
      expect(short).toBeLessThanOrEqual(216);
      // Round 41: the canvas is the raster x out (the GPU smooths and upscales), and CSS covers
      // the rest of the integer scale
      expect(Number.isInteger(info.res.scale)).toBe(true);
      expect(Number.isInteger(info.res.out)).toBe(true);
      expect(info.res.scale % info.res.out).toBe(0);
      expect(info.cw).toBe(info.res.width * info.res.out);
      expect(info.ch).toBe(info.res.height * info.res.out);
      expect(Math.abs(info.cssW * info.dpr - info.res.width * info.res.scale)).toBeLessThan(1);
      expect(Math.abs(info.cssH * info.dpr - info.res.height * info.res.scale)).toBeLessThan(1);
      expect(info.res.out).toBeGreaterThan(1);
      expect(info.rendering).toBe('auto');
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

  test('a training week: sim a drill, rest, play, then race day', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: 'HATCH!' }).click();
    await page.getByRole('button', { name: 'TO THE HIVE HOME' }).click();
    await page.getByRole('button', { name: /THIS WEEK/ }).click();
    await page.getByRole('button', { name: /^TRAIN/ }).click();
    await page.locator('[data-game="endurance"] button', { hasText: 'SIM IT' }).click();
    await expect(page.locator('#career .grade')).toHaveText(/^[ABC]$/);
    await page.getByRole('button', { name: 'NEXT' }).click();
    await page.getByRole('button', { name: /^REST/ }).click();
    await page.getByRole('button', { name: 'NEXT' }).click();
    await page.getByRole('button', { name: /^PLAY/ }).click();
    await page.getByRole('button', { name: 'NEXT' }).click();
    await expect(page.locator('#career [data-screen="week"]')).toBeVisible();
    // three actions done: race day is next
    await expect(page.getByRole('button', { name: /RACE DAY/ })).toBeVisible();
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.career.v1') ?? 'null'));
    expect(c.actions.map((a: { kind: string }) => a.kind)).toEqual(['train', 'rest', 'play']);
  });

  test('tapping the title opens the career: hatch a bee, the Hive Home, then a Free Race counts down and races', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 10; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    expect(await page.evaluate(() => window.__hive!.race())).toBeNull();
    await page.mouse.click(195, 660);
    await expect(page.locator('#career')).toBeVisible();
    // three eggs, a name (ZIP by default), HATCH
    await expect(page.locator('#career [data-egg]')).toHaveCount(3);
    await expect(page.locator('#career input')).toHaveValue('ZIP');
    await page.locator('#career [data-egg="1"]').click();
    await page.getByRole('button', { name: 'HATCH!' }).click();
    await page.getByRole('button', { name: 'TO THE HIVE HOME' }).click();
    await expect(page.locator('#career [data-screen="home"]')).toBeVisible();
    // the bee is saved
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.career.v1') ?? 'null'));
    expect(saved.bee.name).toBe('ZIP');
    expect(saved.bee.stage).toBe(0);
    await page.getByRole('button', { name: /FREE RACE/ }).click();
    await expect(page.locator('#career')).toBeHidden();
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

  test('the title menu: Settings opens a panel that saves; Garage, Daily and Ranks open', async ({ page }) => {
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
    // the Garage is open: a tap on empty space does not start a race; BACK closes it
    await page.evaluate(() => window.__hive!.garage!('back'));
    await page.evaluate(() => window.__hive!.frame(1 / 60));
    for (const [i, id] of [[2, '#daily'], [3, '#ranks']] as const) {
      const r = rects[i]!;
      const pr = frameToCss(r.x + r.w / 2, r.y + r.h / 2);
      await page.mouse.click(pr.x, pr.y);
      await expect(page.locator(id)).toBeVisible();
      await page.locator(id).getByRole('button', { name: 'DONE' }).click();
      await expect(page.locator(id)).toBeHidden();
    }
    await expect(page.locator('#daily [data-mission]')).toHaveCount(3);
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

  test('progression: a finished race pays pollen and XP and saves; the Garage buys and equips', async ({ page }) => {
    test.setTimeout(240_000);
    await boot(page, '?capture&race');
    await page.evaluate(() => window.__hive!.autopilot!(0.9, 99));
    for (let k = 0; k < 90; k++) {
      await page.evaluate(async () => {
        for (let i = 0; i < 60; i++) await window.__hive!.frame(1 / 60);
      });
      if ((await page.evaluate(() => window.__hive!.race()?.phase)) === 'finished') break;
    }
    expect((await page.evaluate(() => window.__hive!.race()))?.phase).toBe('finished');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.profile.v1') ?? '{}'));
    expect(saved.races).toBe(1);
    expect(saved.pollen).toBeGreaterThan(0);
    expect(saved.xp).toBeGreaterThan(0);
    expect(saved.bests['hive-2400']).toBeGreaterThan(30);
    expect(saved.daily.missions).toHaveLength(3);
    // give the wallet enough for Carpenter, buy and equip it in the Garage, and it sticks
    await page.evaluate(() => {
      const p = JSON.parse(localStorage.getItem('hive-rush.profile.v1')!);
      p.pollen = 5000;
      localStorage.setItem('hive-rush.profile.v1', JSON.stringify(p));
    });
    await page.reload();
    await page.waitForFunction(() => window.__hive?.ready);
    await page.evaluate(() => {
      const h = window.__hive!;
      h.openMenu!('garage');
      h.garage!('select', 2);
      h.garage!('buy');
      h.garage!('equip');
    });
    await page.evaluate(() => window.__hive!.frame(1 / 60));
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.profile.v1')!));
    expect(after.owned).toContain('carpenter');
    expect(after.equipped).toBe('carpenter');
    expect(after.pollen).toBe(5000 - 900);
  });

  test('no audio before the first tap (iOS autoplay rules)', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __acs: number; AudioContext: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      w.__acs = 0;
      const Real = w.AudioContext ?? w.webkitAudioContext;
      if (!Real) return;
      class Counted extends Real {
        constructor(o?: AudioContextOptions) {
          super(o);
          w.__acs++;
        }
      }
      w.AudioContext = Counted;
      w.webkitAudioContext = Counted;
    });
    await boot(page, '?capture');
    for (let i = 0; i < 30; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    expect(await page.evaluate(() => (window as unknown as { __acs: number }).__acs)).toBe(0);
    await page.mouse.click(195, 300);
    expect(await page.evaluate(() => (window as unknown as { __acs: number }).__acs)).toBe(1);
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

test.describe('steadiness (Run 3 glitch hunt)', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

  test('stationary camera: Zip and the camera never wobble between two positions', async ({ page }) => {
    await boot(page, '?capture&notitle&at=40&speed=0');
    const pts = await page.evaluate(async () => {
      const h = window.__hive!;
      const out: { x: number; y: number; sx: number; sy: number }[] = [];
      for (let i = 0; i < 240; i++) {
        await h.frame(1 / 60);
        const t = h.tele();
        out.push({ x: t.zipX, y: t.zipY, sx: t.swayX, sy: t.swayY });
      }
      return out;
    });
    // A-B-A on whole pixels: the sprite steps one way and straight back (the classic jitter)
    let wobbles = 0;
    let worstStep = 0;
    for (let i = 2; i < pts.length; i++) {
      for (const k of ['x', 'y', 'sx', 'sy'] as const) {
        const a = Math.round(pts[i - 2]![k]);
        const b = Math.round(pts[i - 1]![k]);
        const c = Math.round(pts[i]![k]);
        if (a === c && b !== a) wobbles++;
        worstStep = Math.max(worstStep, Math.abs(c - b));
      }
    }
    console.log(`[steady] A-B-A wobbles ${wobbles}, worst step ${worstStep}px`);
    expect(wobbles).toBe(0);
    // the bee carves the tube smoothly: never more than 2 px in a frame with the camera still
    expect(worstStep).toBeLessThanOrEqual(2);
  });

  test('frame-time hitch detector: no frame costs over 2x the median through title and race', async ({ page, browserName }) => {
    // two fresh loads of the same seeded race: a hitch our code causes (a sprite baked mid-race,
    // a big allocation) lands on the same frame both times; GC and timer noise do not
    const run = async (): Promise<number[]> => {
      await boot(page, '?capture&race&seed=7');
      return page.evaluate(async () => {
        const h = window.__hive!;
        const out: number[] = [];
        for (let i = 0; i < 120; i++) await h.frame(1 / 60);
        for (let i = 0; i < 720; i++) {
          await h.frame(1 / 60);
          out.push(h.stats().last.cpu);
        }
        return out;
      });
    };
    const a = await run();
    const b = await run();
    const limitOf = (cpu: number[]): number => {
      const sorted = [...cpu].sort((x, y) => x - y);
      // timer granularity: some engines round performance.now() to 1 ms (and jitter it); a 2x
      // test on a 1 ms median would measure the clock, so the limit never drops below 4 ms
      return Math.max(2 * sorted[Math.floor(sorted.length / 2)]!, 4);
    };
    const la = limitOf(a);
    const lb = limitOf(b);
    const hitches = a.map((v, i) => ({ i, a: v, b: b[i]! })).filter((f) => f.a > la && f.b > lb);
    console.log(`[hitch ${browserName}] limits ${la.toFixed(2)}/${lb.toFixed(2)} ms, max ${Math.max(...a).toFixed(2)}/${Math.max(...b).toFixed(2)} ms, repeatable over: ${JSON.stringify(hitches.slice(0, 8))}`);
    expect(hitches).toEqual([]);
  });
});

test.describe('race day', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

  test('the bee races itself: pre-race, three coach calls that freeze the race, a Cheer, Coach\'s Notes, a replay', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: 'HATCH!' }).click();
    await page.getByRole('button', { name: 'TO THE HIVE HOME' }).click();
    await page.getByRole('button', { name: /THIS WEEK/ }).click();
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: /^PLAY/ }).click();
      await page.getByRole('button', { name: 'NEXT' }).click();
    }
    await page.getByRole('button', { name: /RACE DAY/ }).click();
    await expect(page.locator('#career [data-strategy]')).toHaveCount(4);
    await page.locator('#career [data-strategy="closer"]').click();
    await page.getByRole('button', { name: /START LINE/ }).click();
    await expect(page.locator('#bcast')).toBeVisible();
    let calls = 0;
    for (let i = 0; i < 400 && !(await page.locator('#career [data-screen="postrace"]').isVisible()); i++) {
      const card = page.locator('#bcast [data-call]').first();
      if (await card.isVisible()) {
        // the race is frozen while the card is up
        const t0 = await page.evaluate(() => window.__hive!.race()?.t ?? 0);
        await page.evaluate(() => window.__hive!.frame(0.5));
        expect(await page.evaluate(() => window.__hive!.race()?.t ?? 0)).toBe(t0);
        await card.click();
        calls++;
      }
      await page.evaluate(() => window.__hive!.frame(0.25));
    }
    expect(calls).toBe(3);
    await expect(page.locator('#career [data-screen="postrace"]')).toBeVisible();
    await expect(page.locator('#career')).toContainText("COACH'S NOTES");
    await expect(page.locator('#career')).toContainText('Train next:');
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.career.v1') ?? 'null'));
    expect(c.season.race).toBe(1);
    expect(c.bee.record.races).toBe(1);
    // the replay re-runs the same race and comes back
    await page.getByRole('button', { name: /REPLAY/ }).click();
    await expect(page.locator('#bcast')).toBeVisible();
    for (let i = 0; i < 80 && !(await page.locator('#career [data-screen="postrace"]').isVisible()); i++) await page.evaluate(() => window.__hive!.frame(0.25));
    await expect(page.locator('#career [data-screen="postrace"]')).toBeVisible();
  });

  test('a top-3 finale earns promotion: the ceremony, a trophy, a new skin, the next league', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: 'HATCH!' }).click();
    // jump to the Larva League finale with a bee far above the field
    await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('hive-rush.career.v1')!);
      c.season.race = 3;
      c.bee.stage = 1;
      c.bee.weeks = 3;
      for (const k of Object.keys(c.bee.stats)) c.bee.stats[k] = 50;
      c.actions = [0, 1, 2].map(() => ({ kind: 'rest', gains: {}, mood: c.bee.mood, bond: c.bee.bond, fatigue: 0, line: '' }));
      localStorage.setItem('hive-rush.career.v1', JSON.stringify(c));
    });
    await page.reload();
    await page.waitForFunction(() => window.__hive?.ready === true, null, { timeout: 30_000 });
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: /THIS WEEK/ }).click();
    await page.getByRole('button', { name: /RACE DAY/ }).click();
    await page.locator('#career [data-strategy="draft"]').click();
    await page.getByRole('button', { name: /START LINE/ }).click();
    for (let i = 0; i < 400 && !(await page.locator('#career [data-screen="postrace"]').isVisible()); i++) {
      const card = page.locator('#bcast [data-call]').first();
      if (await card.isVisible()) await card.click();
      await page.evaluate(() => window.__hive!.frame(0.25));
    }
    await page.getByRole('button', { name: 'CONTINUE' }).click();
    await expect(page.locator('#career [data-screen="ceremony"]')).toBeVisible();
    await expect(page.locator('#career')).toContainText('PROMOTED!');
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.career.v1')!));
    expect(c.league).toBe(1);
    expect(c.bee.record.trophies.length).toBe(1);
    const p = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.profile.v1') ?? '{}'));
    expect(p.owned).toContain('bumble');
    await page.getByRole('button', { name: 'CONTINUE' }).click();
    await page.getByRole('button', { name: /LEAGUE/ }).first().click();
    await expect(page.locator('#career [data-screen="league"]')).toContainText('MEADOW CIRCUIT');
  });

  test('the week has more to do: forage, study, cross-train, the next race, your bee and a log', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: 'HATCH!' }).click();
    await page.getByRole('button', { name: 'TO THE HIVE HOME' }).click();
    await page.getByRole('button', { name: /THIS WEEK/ }).click();
    await expect(page.locator('#career [data-next="race"]')).toBeVisible();
    await expect(page.locator('#career [data-bee="stats"]')).toContainText('Train next:');
    const p0 = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.profile.v1') ?? '{}').pollen ?? 0);
    await page.getByRole('button', { name: /^FORAGE/ }).click();
    await page.getByRole('button', { name: 'NEXT' }).click();
    const p1 = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.profile.v1') ?? '{}').pollen ?? 0);
    expect(p1).toBeGreaterThan(p0);
    await page.getByRole('button', { name: /^STUDY/ }).click();
    await expect(page.locator('#career')).toContainText('SCOUTING REPORT');
    await page.getByRole('button', { name: 'NEXT' }).click();
    await expect(page.locator('#career [data-log="week"]')).toContainText('Forage');
    await page.getByRole('button', { name: /^CROSS-TRAIN/ }).click();
    await page.getByRole('button', { name: 'NEXT' }).click();
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.career.v1') ?? 'null'));
    expect(c.actions.map((a: { kind: string }) => a.kind)).toEqual(['forage', 'study', 'cross']);
    await expect(page.getByRole('button', { name: /RACE DAY/ })).toBeVisible();
  });

  test('a story event comes before the week: a choice and its consequence', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: 'HATCH!' }).click();
    await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('hive-rush.career.v1')!);
      c.week = 2;
      c.bee.weeks = 2;
      c.flags.rolledWeek = 2;
      c.event = 'storm';
      localStorage.setItem('hive-rush.career.v1', JSON.stringify(c));
    });
    await page.reload();
    await page.waitForFunction(() => window.__hive?.ready === true, null, { timeout: 30_000 });
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: /THIS WEEK/ }).click();
    await expect(page.locator('#career [data-screen="event"]')).toContainText('STORM');
    await page.locator('#career [data-choice="0"]').click();
    await expect(page.locator('#career [data-screen="eventresult"]')).toBeVisible();
    await page.getByRole('button', { name: 'NEXT' }).click();
    await expect(page.locator('#career [data-screen="week"]')).toBeVisible();
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.career.v1')!));
    expect(c.event).toBeNull();
    expect(c.actions.length).toBe(1);
    expect(c.actions[0].kind).toBe('event');
  });

  test('retire into the Hall of Legends; the next egg inherits', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: 'HATCH!' }).click();
    await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('hive-rush.career.v1')!);
      c.bee.record.races = 8;
      c.bee.record.wins = 3;
      c.bee.abilities = ['last-gasp', 'honey-heart'];
      c.bee.equipped = ['last-gasp'];
      c.league = 2;
      localStorage.setItem('hive-rush.career.v1', JSON.stringify(c));
    });
    await page.reload();
    await page.waitForFunction(() => window.__hive?.ready === true, null, { timeout: 30_000 });
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: /HALL OF LEGENDS/ }).click();
    await page.getByRole('button', { name: /^RETIRE ZIP/ }).click();
    await expect(page.locator('#career [data-screen="retire"]')).toBeVisible();
    await page.locator('#career [data-pass="honey-heart"]').click();
    await page.locator('#career [data-screen="retire"]').getByRole('button', { name: /^RETIRE ZIP/ }).click();
    await expect(page.locator('#career [data-screen="legend"]')).toContainText('Passing on: Honey Heart');
    await page.getByRole('button', { name: 'THE NEXT GENERATION' }).click();
    await expect(page.locator('#career')).toContainText("ZIP's legacy lives on");
    await page.locator('#career input').fill('ZAP');
    await page.getByRole('button', { name: 'HATCH!' }).click();
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.career.v1')!));
    expect(c.hall).toHaveLength(1);
    expect(c.bee.name).toBe('ZAP');
    expect(c.bee.gen).toBe(2);
    expect(c.bee.abilities).toEqual(['honey-heart']);
  });

  test('friends: share a code, add it, race the friend\'s bee; the Hive Tournament bracket', async ({ page }) => {
    await boot(page, '?capture');
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: 'HATCH!' }).click();
    await page.getByRole('button', { name: 'TO THE HIVE HOME' }).click();
    await page.getByRole('button', { name: /FRIENDS & CUP/ }).click();
    const code = await page.locator('#career textarea').inputValue();
    expect(code).toMatch(/^HIVE-/);
    // a typo is caught
    await page.locator('#career input').fill(code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A'));
    await page.getByRole('button', { name: 'ADD', exact: true }).click();
    await expect(page.locator('#career [data-msg]')).toContainText("doesn't look right");
    await page.locator('#career input').fill(code);
    await page.getByRole('button', { name: 'ADD', exact: true }).click();
    await expect(page.locator('#career [data-friend]')).toHaveCount(1);
    await page.locator('#career [data-friend]').getByRole('button', { name: 'RACE' }).click();
    await expect(page.locator('#bcast')).toBeVisible();
    for (let i = 0; i < 500 && !(await page.locator('#career [data-screen="friendly"]').isVisible()); i++) {
      const card = page.locator('#bcast [data-call]').first();
      if (await card.isVisible()) await card.click();
      await page.evaluate(() => window.__hive!.frame(0.25));
    }
    await expect(page.locator('#career [data-screen="friendly"]')).toContainText('ZIP*');
    await page.getByRole('button', { name: 'BACK' }).click();
    // the weekly tournament: enter, then the bracket is raced after the next race day
    await page.getByRole('button', { name: /^ENTER ZIP/ }).click();
    await expect(page.locator('#career [data-cup="entered"]')).toBeVisible();
    await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('hive-rush.career.v1')!);
      c.week += 1;
      localStorage.setItem('hive-rush.career.v1', JSON.stringify(c));
    });
    await page.reload();
    await page.waitForFunction(() => window.__hive?.ready === true, null, { timeout: 30_000 });
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__hive!.frame(1 / 60));
    await page.evaluate(() => window.__hive!.openMenu!('career'));
    await page.getByRole('button', { name: /FRIENDS & CUP/ }).click();
    await page.getByRole('button', { name: /RESULTS ARE IN/ }).click();
    await expect(page.locator('#career [data-screen="bracket"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#career [data-match]')).toHaveCount(7);
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('hive-rush.career.v1')!));
    expect(c.cup.result.rounds).toHaveLength(3);
  });
});
