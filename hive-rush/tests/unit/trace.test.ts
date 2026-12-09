import { describe, expect, it } from 'vitest';
import { decodeGlitchCode, FrameTrace } from '../../src/core/trace';

describe('glitch catcher trace (Run 4)', () => {
  it('round-trips the last frames, device and state through the glitch code', () => {
    const tr = new FrameTrace();
    let t = 0;
    for (let i = 0; i < 400; i++) {
      const raw = i === 300 ? 50 : 16.75;
      t += raw;
      if (i === 200) tr.pending |= 2;
      tr.push(t, raw, raw, 4.25, 1, 1);
    }
    const code = tr.code({ quality: 1, scene: 'race:racing', s: 812, speed: 31.5 }, { dpr: 3 }, 5);
    expect(code.startsWith('HR4.')).toBe(true);
    expect(code.length).toBeLessThan(3000);
    const { head, frames } = decodeGlitchCode(code);
    expect(head).toMatchObject({ dpr: 3, scene: 'race:racing', s: 812, hitches: 1 });
    expect(frames.length).toBeGreaterThan(250);
    expect(frames.some((f) => f.raw === 50)).toBe(true);
    expect(frames.some((f) => f.flags & 2)).toBe(true);
    expect(frames[0]!.cpu).toBe(4.25);
  });

  it('counts hitches against the display cadence (120 Hz), not 60 Hz, and never on a resume', () => {
    const tr = new FrameTrace();
    let t = 0;
    for (let i = 0; i < 300; i++) {
      t += 8.33;
      tr.push(t, 8.33, 8.33, 3, 1, 0);
    }
    expect(tr.hitches).toBe(0);
    tr.push((t += 20), 20, 20, 3, 2, 0); // a dropped frame at 120 Hz: a hitch
    expect(tr.hitches).toBe(1);
    tr.pending |= 8;
    tr.push((t += 1500), 1500, 8.33, 3, 1, 0); // back from the background
    expect(tr.hitches).toBe(1);
  });
});
