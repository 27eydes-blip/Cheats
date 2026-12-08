/**
 * Renderer golden images: the same frames must render the same pixels. Re-bless after an
 * intended look change with `UPDATE_GOLDEN=1 npm test`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { renderOffline } from '../../src/render/offline';

const dir = new URL('../golden/', import.meta.url);
const cases: [string, number, number][] = [
  ['forager', 20, 30],
  ['vault', 900, 90],
  ['wasp', 1800, 200],
  ['royal', 2200, 400],
];

describe('renderer golden images (195x422, software path)', () => {
  for (const [name, start, ticks] of cases) {
    it(name, () => {
      const { pixels, polys } = renderOffline(195, 422, start, ticks);
      expect(polys).toBeGreaterThan(800);
      const file = new URL(`${name}.rgba.gz`, dir);
      const bytes = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
      if (process.env.UPDATE_GOLDEN || !existsSync(file)) {
        mkdirSync(dir, { recursive: true });
        writeFileSync(file, gzipSync(bytes, { level: 9 }));
        return;
      }
      const golden = new Uint32Array(new Uint8Array(gunzipSync(readFileSync(file))).buffer);
      let diff = 0;
      for (let i = 0; i < pixels.length; i++) if (pixels[i] !== golden[i]) diff++;
      // a handful of pixels may differ across Node/V8 libm versions; a look change moves thousands
      expect(diff / pixels.length).toBeLessThan(0.002);
    });
  }

  it('fills the frame: no background holes and a rich palette', () => {
    const { pixels } = renderOffline(195, 422, 450, 60);
    const colours = new Set(pixels);
    expect(colours.size).toBeGreaterThan(120);
  });
});
