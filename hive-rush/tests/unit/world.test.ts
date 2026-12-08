import { describe, expect, it } from 'vitest';
import { AttractPilot } from '../../src/sim/attract';
import { BendTable, curvatureAt } from '../../src/world/bend';
import { cellTypeAt } from '../../src/world/cells';
import { APOTHEM, CR, NX, NY, R, ROW, VX, VY } from '../../src/world/geometry';
import { CELL_TYPES, paletteFor, TRACK_LENGTH, ZONES, zoneMixAt } from '../../src/world/zones';

describe('geometry', () => {
  it('matches the spec constants', () => {
    expect(R).toBe(1.1);
    expect(APOTHEM).toBeCloseTo(0.9526, 4);
    expect(CR).toBeCloseTo(R / 3 / Math.sqrt(3), 9);
    expect(ROW).toBeCloseTo(1.5 * CR, 9);
  });
  it('inward normals point at the axis and walls are at the apothem', () => {
    for (let w = 0; w < 6; w++) {
      const mx = (VX[w]! + VX[w + 1]!) / 2;
      const my = (VY[w]! + VY[w + 1]!) / 2;
      expect(Math.hypot(mx, my)).toBeCloseTo(APOTHEM, 9);
      expect(mx * NX[w]! + my * NY[w]!).toBeCloseTo(-APOTHEM, 9);
    }
  });
});

describe('zones', () => {
  it('cover the 2,400 m track contiguously', () => {
    expect(ZONES).toHaveLength(6);
    expect(ZONES[0]!.start).toBe(0);
    expect(ZONES[5]!.end).toBe(TRACK_LENGTH);
    for (let i = 1; i < 6; i++) expect(ZONES[i]!.start).toBe(ZONES[i - 1]!.end);
  });

  it('blend continuously: no hard palette cuts anywhere', () => {
    const pal = new Float32Array(96);
    const prev = new Float32Array(96);
    paletteFor(zoneMixAt(0), prev);
    let maxStep = 0;
    for (let s = 0.5; s < TRACK_LENGTH; s += 0.5) {
      paletteFor(zoneMixAt(s), pal);
      for (let i = 0; i < 96; i++) maxStep = Math.max(maxStep, Math.abs(pal[i]! - prev[i]!));
      prev.set(pal);
    }
    // the steepest point of a 40 m smoothstep moves a channel < 4% per half metre
    expect(maxStep).toBeLessThan(0.04);
  });

  it('every ramp is a valid 8-step colour ramp', () => {
    for (const z of ZONES) for (const r of z.rampsPacked) {
      expect(r).toHaveLength(8);
      for (const c of r) expect(c >>> 24).toBe(255);
    }
  });
});

describe('cells', () => {
  it('are a pure function of (row, col)', () => {
    for (let r = 0; r < 200; r += 7) for (let c = 0; c < 18; c++) expect(cellTypeAt(r, c, r * ROW)).toBe(cellTypeAt(r, c, r * ROW));
  });

  it('follow each zone’s authored weights', () => {
    for (const z of ZONES) {
      const counts = new Array(CELL_TYPES.length).fill(0);
      const r0 = Math.ceil((z.start + 25) / ROW);
      const r1 = Math.floor((z.end - 25) / ROW);
      let n = 0;
      for (let r = r0; r < r1; r++) for (let c = 0; c < 18; c++) {
        counts[cellTypeAt(r, c, r * ROW)]++;
        n++;
      }
      let total = 0;
      for (const t of CELL_TYPES) total += z.cellWeights[t];
      CELL_TYPES.forEach((t, i) => expect(Math.abs(counts[i] / n - z.cellWeights[t] / total)).toBeLessThan(0.03));
    }
  });
});

describe('bend', () => {
  it('is smooth (curvature continuous) and bounded', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 0, y: 0 };
    for (let s = 0; s < TRACK_LENGTH; s += 0.25) {
      curvatureAt(s, a);
      curvatureAt(s + 0.25, b);
      expect(Math.abs(b.x - a.x)).toBeLessThan(0.005);
      expect(Math.abs(b.y - a.y)).toBeLessThan(0.005);
      expect(Math.hypot(a.x, a.y)).toBeLessThan(0.1);
    }
  });

  it('keeps the far end of the tunnel near the screen (offset at 17 m under ~3 tunnel widths)', () => {
    const t = new BendTable(20, 0.1);
    let worst = 0;
    for (let s = 0; s < TRACK_LENGTH; s += 10) {
      t.build(s);
      const o = { x: 0, y: 0, r: 1 };
      t.sample(17, o);
      worst = Math.max(worst, Math.hypot(o.x, o.y));
    }
    expect(worst).toBeGreaterThan(0.5); // it genuinely snakes
    expect(worst).toBeLessThan(5.6);
  });
});

describe('attract pilot', () => {
  it('is deterministic: same seed, same flight', () => {
    const a = new AttractPilot(9);
    const b = new AttractPilot(9);
    for (let i = 0; i < 3600; i++) {
      a.step();
      b.step();
    }
    expect(a.cur).toEqual(b.cur);
    expect(a.cur.s).toBeGreaterThan(900);
    expect(a.cur.rho).toBeGreaterThanOrEqual(0.1);
    expect(a.cur.rho).toBeLessThanOrEqual(0.78);
  });
});
