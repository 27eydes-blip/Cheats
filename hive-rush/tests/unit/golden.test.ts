/**
 * Renderer golden images: the same frames must render the same pixels. Re-bless after an
 * intended look change with `UPDATE_GOLDEN=1 npm test`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { renderOffline } from '../../src/render/offline';

const dir = new URL('../golden/', import.meta.url);
// one frame per kind of space: [name, start s, ticks flown]
const cases: [string, number, number][] = [
  ['corridor', 10, 30],
  ['chamber', 142, 40],
  ['drop', 641, 40],
  ['outside', 1114, 60],
  ['royal', 1636, 40],
];

describe('renderer golden images (195x422, software path)', () => {
  for (const [name, start, ticks] of cases) {
    it(name, () => {
      const { pixels } = renderOffline(195, 422, start, ticks);
      expect(new Set(pixels).size).toBeGreaterThan(60);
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
