import { describe, expect, it } from "vitest";
import { PEOPLES } from "../src/content/peoples";
import type { CityStyle } from "../src/content/peoples";
import { CITY_ICONS, cityArt } from "../src/render/citygen";

/**
 * Visual distinctness of the five city styles, measured on the generated pixels:
 * silhouettes (alpha masks aligned on the city anchor), palette (mean colour) and
 * grayscale value structure (luminance quartiles), plus the far-zoom icon shapes.
 */
const STYLES = PEOPLES.map((p) => p.cityStyle as CityStyle);
const G = 300;

function measure(style: CityStyle, tier: number) {
  const a = cityArt(style, tier, 0, 0);
  const mask = new Uint8Array(G * G);
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const lum: number[] = [];
  for (let y = 0; y < a.h; y++) {
    for (let x = 0; x < a.w; x++) {
      const p = a.px[y * a.w + x];
      if (p >>> 24 < 128) continue;
      mask[(y - a.ay + G / 2) * G + (x - a.ax + G / 2)] = 1;
      const R = p & 255;
      const Gr = (p >> 8) & 255;
      const B = (p >> 16) & 255;
      r += R;
      g += Gr;
      b += B;
      n++;
      lum.push(0.299 * R + 0.587 * Gr + 0.114 * B);
    }
  }
  lum.sort((x, y) => x - y);
  return { mask, n, mean: [r / n, g / n, b / n], lq: [0.25, 0.5, 0.75].map((q) => lum[Math.floor(n * q)]) };
}

const dist = (a: number[], b: number[]) => Math.hypot(...a.map((v, k) => v - b[k]));

describe("city styles", () => {
  it("every style has art for tiers 1–5 that grows with the tier", () => {
    for (const s of STYLES) {
      let prev = 0;
      for (let t = 1; t <= 5; t++) {
        const m = measure(s, t);
        expect(m.n, `${s} tier ${t}`).toBeGreaterThan(prev);
        prev = m.n;
      }
    }
  });

  it("silhouettes differ between every pair of styles at every tier", () => {
    for (let t = 1; t <= 5; t++) {
      const M = STYLES.map((s) => measure(s, t));
      for (let i = 0; i < 5; i++) {
        for (let j = i + 1; j < 5; j++) {
          let inter = 0;
          let uni = 0;
          for (let k = 0; k < G * G; k++) {
            inter += M[i].mask[k] & M[j].mask[k];
            uni += M[i].mask[k] | M[j].mask[k];
          }
          expect(inter / uni, `${STYLES[i]} vs ${STYLES[j]} tier ${t}`).toBeLessThan(0.7);
        }
      }
    }
  });

  it("palettes differ in colour and still read apart in grayscale", () => {
    for (const t of [1, 3, 5]) {
      const M = STYLES.map((s) => measure(s, t));
      for (let i = 0; i < 5; i++) {
        for (let j = i + 1; j < 5; j++) {
          const label = `${STYLES[i]} vs ${STYLES[j]} tier ${t}`;
          // Value structure alone must separate them (grayscale check)...
          expect(dist(M[i].lq, M[j].lq), label).toBeGreaterThan(25);
          // ...and the mean colour or the silhouette must too.
          expect(dist(M[i].mean, M[j].mean), label).toBeGreaterThan(6);
        }
      }
    }
  });

  it("far-zoom icons have distinct shapes", () => {
    const masks = STYLES.map((s) => CITY_ICONS[s].join("").split("").map((c) => (c === "." ? 0 : 1)));
    for (const m of masks) expect(m.length).toBe(121);
    for (let i = 0; i < 5; i++) {
      for (let j = i + 1; j < 5; j++) {
        let d = 0;
        for (let k = 0; k < 121; k++) d += masks[i][k] ^ masks[j][k];
        expect(d, `${STYLES[i]} vs ${STYLES[j]}`).toBeGreaterThanOrEqual(20);
      }
    }
  });

  it("is deterministic", () => {
    const a = cityArt("greenfolk", 4, 3, 2);
    const b = cityArt("greenfolk", 4, 3, 2);
    expect(Buffer.from(a.px.buffer).equals(Buffer.from(b.px.buffer))).toBe(true);
  });
});
