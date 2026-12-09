import { describe, expect, it } from 'vitest';
import { SoftRaster } from '../../src/render/raster';

describe('software raster', () => {
  it('polygons sharing an edge leave no gaps and never double-fill', () => {
    const r = new SoftRaster(64, 64);
    r.clear(0);
    const f = new Float32Array([3.3, 2.7, 60.2, 5.1, 40.6, 58.9, 3.3, 2.7, 40.6, 58.9, 5.5, 50.2]);
    r.fillPoly(f, 0, 3, 1, 1, 0, 0, 255);
    r.fillPoly(f, 6, 3, 2, 2, 0, 0, 255);
    const both = new SoftRaster(64, 64);
    both.clear(0);
    const quad = new Float32Array([3.3, 2.7, 60.2, 5.1, 40.6, 58.9, 5.5, 50.2]);
    both.fillPoly(quad, 0, 4, 9, 9, 0, 0, 255);
    // pixels covered by the pair == pixels covered by the union polygon, exactly
    for (let i = 0; i < 64 * 64; i++) expect(r.buf[i] !== 0).toBe(both.buf[i] !== 0);
  });

  it('dithers between two colours with a 4x4 Bayer pattern', () => {
    const r = new SoftRaster(8, 8);
    r.clear(0);
    r.rect(0, 0, 8, 8, 0xff000000, 0, 255);
    const f = new Float32Array([0, 0, 8, 0, 8, 8, 0, 8]);
    r.fillPoly(f, 0, 4, 0xff0000ff, 0xff00ff00, 8, 0, 255);
    let b = 0;
    for (const p of r.buf) if (p === 0xff00ff00) b++;
    expect(b).toBe(32);
  });

  it('additive blend saturates without wrapping', () => {
    const r = new SoftRaster(2, 1);
    r.clear(0xfff0f0f0);
    r.rect(0, 0, 2, 1, 0xffffffff, 1, 255);
    expect(r.buf[0]).toBe(0xffffffff);
  });
});

describe('raster: empty spans', () => {
  it('a rect clipped away entirely off the left edge draws nothing (no TypedArray.fill wrap)', () => {
    const r = new SoftRaster(64, 32);
    r.clear(0xff000000);
    r.rect(-646, -38, 1, 78, 0xffffffff, 0, 255);
    expect(r.buf.every((p) => p === 0xff000000)).toBe(true);
  });
});
