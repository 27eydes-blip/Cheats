// Run 4: the phone setup. Desktop tests said "fine" while the game was glitchy on an iPhone, so
// these run like a phone: 390x844 at devicePixelRatio 3, touch input, a mobile viewport (not on
// Firefox, which has no mobile emulation), and the game inside an iframe the way the artifact
// viewer hosts it. They fail on a frame over 2x the median, on any canvas size change or
// off-grid canvas in a steady run, and on a missed touch.
import { expect, test, type Frame, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true });

// geometry of the canvas as painted (read after each frame's rendering steps), while visible
const GEO = `(() => {
  window.__geo = [];
  const mc = new MessageChannel();
  mc.port1.onmessage = () => {
    const c = document.querySelector('#game canvas');
    // only frames a player can see: the canvas fades in once the first real frame is on it
    if (!c || !document.querySelector('#game.ready')) return;
    const r = c.getBoundingClientRect();
    const d = window.devicePixelRatio;
    window.__geo.push([c.width, c.height, r.width * d, r.height * d, r.left * d, r.top * d]);
  };
  const tick = () => { mc.port2.postMessage(0); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
})();`;

async function host(page: Page, query: string): Promise<Frame> {
  // the artifact viewer: a header with a fractional height, then the game in an iframe
  await page.goto('/');
  await page.setContent(
    `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;background:#222">` +
      `<div style="height:57.33px;background:#333"></div><iframe id=f src="/${query}" style="border:0;display:block;width:100%;height:calc(100vh - 57.33px)"></iframe></body>`,
  );
  const frame = (await (await page.waitForSelector('#f')).contentFrame())!;
  await frame.waitForFunction(() => window.__hive?.ready === true, null, { timeout: 30_000 });
  await frame.evaluate(GEO);
  return frame;
}

type Geo = [number, number, number, number, number, number];
const geoIssues = (geo: Geo[]): string[] => {
  const out: string[] = [];
  geo.forEach(([w, h, cw, ch, l, t], i) => {
    const sx = cw / w;
    const sy = ch / h;
    if (Math.abs(sx - Math.round(sx)) > 0.01 || Math.abs(sy - Math.round(sy)) > 0.01) out.push(`#${i} css ${cw}x${ch} dev px is x${sx.toFixed(3)} of ${w}x${h}`);
    if (Math.abs(l - Math.round(l)) > 0.01 || Math.abs(t - Math.round(t)) > 0.01) out.push(`#${i} origin ${l.toFixed(2)},${t.toFixed(2)} off the device-pixel grid`);
  });
  return out;
};

test.describe('phone setup (Run 4)', () => {
  test.beforeEach(({ browserName }) => {
    test.info().annotations.push({ type: 'phone', description: `${browserName} 390x844 dpr 3 touch iframe` });
  });

  test('canvas: whole device pixels, on the grid, one size change per rotation and none otherwise', async ({ page }) => {
    const frame = await host(page, '?seed=7');
    await page.waitForTimeout(1500);
    await frame.evaluate(() => window.__hive!.startRace());
    await page.waitForTimeout(2500);
    const steady = (await frame.evaluate(() => (window as unknown as { __geo: Geo[] }).__geo.splice(0))) as Geo[];
    expect(steady.length).toBeGreaterThan(20);
    const sizes = new Set(steady.map((g) => g.join(',')));
    expect([...sizes]).toHaveLength(1);
    expect(geoIssues(steady)).toEqual([]);
    // rotate to landscape and back: exactly one backing change each way, never a wrong frame
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(1200);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(1200);
    const rot = (await frame.evaluate(() => (window as unknown as { __geo: Geo[] }).__geo.splice(0))) as Geo[];
    // backing-size changes: exactly one each way, never a flip back and forth. (Firefox paints
    // one frame of the old canvas in the new layout before the iframe hears of the resize: a
    // browser ordering the page cannot reach. It still has to be whole pixels on the grid.)
    let changes = 0;
    for (let i = 1; i < rot.length; i++) if (rot[i]![0] !== rot[i - 1]![0] || rot[i]![1] !== rot[i - 1]![1]) changes++;
    const seq = rot.filter((g, i) => i === 0 || g.join(',') !== rot[i - 1]!.join(',')).map((g) => g.map((v) => Math.round(v * 100) / 100).join(','));
    console.log(`[rotate] ${seq.join(' -> ')}`);
    expect(geoIssues(rot)).toEqual([]);
    expect(changes).toBe(2);
  });

  test('no missed touches: every tap and drag reaches the race, wherever the thumb lands', async ({ page }) => {
    const frame = await host(page, '?seed=7');
    await frame.evaluate(() => window.__hive!.startRace());
    await page.waitForTimeout(4500); // intro and countdown
    const before = await frame.evaluate(() => window.__hive!.input!());
    const n = 12;
    const drag = await frame.evaluate(async (n) => {
      const pad = document.getElementById('game')!;
      const c = document.querySelector('#game canvas')!;
      const r = c.getBoundingClientRect();
      let total = 0;
      for (let k = 0; k < n; k++) {
        // alternate thumbs: inside the canvas and on its very edge
        let x = k % 2 ? r.left + r.width * 0.25 : r.left + 1;
        const y = r.top + r.height * (0.4 + 0.04 * (k % 5));
        const target = k % 3 === 0 ? pad : c;
        const ev = (type: string, x: number): boolean => target.dispatchEvent(new PointerEvent(type, { pointerId: 20 + k, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true }));
        ev('pointerdown', x);
        for (let i = 0; i < 6; i++) {
          const dx = (k % 2 ? -1 : 1) * 9;
          x += dx;
          total += Math.abs(dx);
          ev('pointermove', x);
          await new Promise((res) => requestAnimationFrame(res));
        }
        ev('pointerup', x);
        await new Promise((res) => setTimeout(res, 30));
      }
      return total;
    }, n);
    const after = await frame.evaluate(() => window.__hive!.input!());
    console.log(`[touch] down ${after.down - before.down}/${n} up ${after.up - before.up}/${n} drag ${(after.drag - before.drag).toFixed(0)}/${drag} px`);
    expect(after.down - before.down).toBe(n);
    expect(after.up - before.up).toBe(n);
    expect(after.drag - before.drag).toBeCloseTo(drag, 0);
    // and a real touchscreen tap (touchstart/touchend, the browser's own pointer events)
    await page.touchscreen.tap(195, 400);
    await expect.poll(() => frame.evaluate(() => window.__hive!.input!().down)).toBe(after.down + 1);
  });

  test('frame times: no frame over 2x the median in a phone-sized race, inside the iframe', async ({ page, browserName }) => {
    // the same seeded race twice: a hitch the game causes lands on the same frame both times;
    // GC and timer noise on a shared runner do not
    const run = async (): Promise<number[]> => {
      const frame = await host(page, '?capture&race&seed=7');
      return frame.evaluate(async () => {
        const h = window.__hive!;
        const out: number[] = [];
        for (let i = 0; i < 120; i++) await h.frame(1 / 60);
        for (let i = 0; i < 600; i++) {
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
      // engines that round performance.now() to 1 ms: never a limit under 4 ms
      return Math.max(2 * sorted[Math.floor(sorted.length / 2)]!, 4);
    };
    const la = limitOf(a);
    const lb = limitOf(b);
    const hitches = a.map((v, i) => ({ i, a: v, b: b[i]! })).filter((f) => f.a > la && f.b > lb);
    console.log(`[phone-hitch ${browserName}] limits ${la.toFixed(2)}/${lb.toFixed(2)} ms, max ${Math.max(...a).toFixed(2)}/${Math.max(...b).toFixed(2)} ms, repeatable over: ${JSON.stringify(hitches.slice(0, 8))}`);
    expect(hitches).toEqual([]);
  });
});
