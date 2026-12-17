import { describe, expect, it } from "vitest";
import { ANIMAL_LIST } from "../src/content/animals";
import { PEOPLES } from "../src/content/peoples";
import { CROWD_CAP, CROWD_GAP, CROWD_MAX, cityArt, cityPlan, TIER_R } from "../src/render/citygen";
import { citizenPixels, citizenStyle } from "../src/render/citizenArt";
import { FOLK_H, FOLK_W, folkFrame } from "../src/render/folkart";
import { microFrame, microSize } from "../src/render/microart";
import { MIN_CITY_DIST } from "../src/sim/civ/founding";

const STYLES = ["stonekin", "tidewrights", "greenfolk", "dunewalkers", "ashborn"] as const;

describe("art pass: one pixel grid, consistent scale", () => {
  it("world citizens are 4×6 figures: hat, light face, a shirt per people, dark legs, outline and shadow", () => {
    const shirts: [number, number, number][] = [];
    const rgb = (c: number): [number, number, number] => [c & 255, (c >> 8) & 255, (c >> 16) & 255];
    const lum = (c: number) => { const [r, g, b] = rgb(c); return 0.299 * r + 0.587 * g + 0.114 * b; };
    for (let p = 0; p < PEOPLES.length; p++) {
      const f = folkFrame(p, 0);
      const f1 = folkFrame(p, 1);
      expect(f.length).toBe(FOLK_W * FOLK_H);
      // 4 × 6 figure, plus a 1-px outline (6 × 8) and one shadow row.
      expect(FOLK_W).toBe(6);
      expect(FOLK_H).toBe(9);
      const at = (x: number, y: number) => f[(y + 1) * FOLK_W + x + 1];
      // Row 1 hat/head (2–3 px), row 2 a light face.
      const hat = [0, 1, 2, 3].filter((x) => at(x, 0) >>> 24 && at(x, 0) !== at(3, 2)).length;
      expect(hat, PEOPLES[p].key).toBeGreaterThanOrEqual(2);
      expect(lum(at(1, 1)), PEOPLES[p].key).toBeGreaterThan(140);
      // Rows 3–4: 4 px of shirt (one hand or tool pixel allowed).
      const shirt = at(2, 2);
      for (const y of [2, 3]) expect([0, 1, 2, 3].filter((x) => at(x, y) >>> 24).length).toBe(4);
      shirts.push(rgb(shirt));
      // Rows 5–6: dark legs; the walk frame moves one leg pixel.
      for (const y of [4, 5]) for (let x = 0; x < 4; x++) if (at(x, y) >>> 24) expect(lum(at(x, y))).toBeLessThan(90);
      let diff = 0;
      for (let y = 5; y <= 6; y++) for (let x = 0; x < FOLK_W; x++) if ((f[y * FOLK_W + x] >>> 24 !== 0) !== (f1[y * FOLK_W + x] >>> 24 !== 0) || f[y * FOLK_W + x] !== f1[y * FOLK_W + x]) diff++;
      expect(diff).toBeGreaterThan(0);
      // Outline all round, a half-transparent shadow row under the feet.
      expect(f[0 * FOLK_W + 2] >>> 24).toBe(255);
      expect(f[(FOLK_H - 1) * FOLK_W + 2] >>> 24).toBeLessThan(160);
      expect(f[(FOLK_H - 1) * FOLK_W + 2] >>> 24).toBeGreaterThan(0);
    }
    // Shirt colours far apart; Stonekin and Ashborn clearly different.
    const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (let i = 0; i < shirts.length; i++) for (let j = i + 1; j < shirts.length; j++) expect(d(shirts[i], shirts[j])).toBeGreaterThan(80);
    const si = PEOPLES.findIndex((p) => p.key === "stonekin");
    const ai = PEOPLES.findIndex((p) => p.key === "ashborn");
    expect(d(shirts[si], shirts[ai])).toBeGreaterThan(150);
  });

  it("every people's citizen stands out on grass, sand and snow (CIE ΔE of shirt and hat)", () => {
    const lab = (c: number) => {
      const f = (v: number) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
      const [r, g, b] = [f(c & 255), f((c >> 8) & 255), f((c >> 16) & 255)];
      const t = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
      const X = t((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), Y = t(r * 0.2126 + g * 0.7152 + b * 0.0722), Z = t((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
      return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
    };
    const dE = (a: number, b: number) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
    const tile = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) | (n & 0xff00) | ((n & 255) << 16); };
    // Mid tones of the grass, sand and snow tiles (render/palette.ts GROUND_RGB).
    const grounds = { grass: tile("#6a9f4e"), sand: tile("#e0c990"), snow: tile("#e4ecf4") };
    for (let p = 0; p < PEOPLES.length; p++) {
      const f = folkFrame(p, 0);
      const at = (x: number, y: number) => f[(y + 1) * FOLK_W + x + 1];
      const shirt = at(2, 2);
      const hat = at(1, 0);
      for (const [g, c] of Object.entries(grounds)) {
        expect(dE(shirt, c), `${PEOPLES[p].key} shirt on ${g}`).toBeGreaterThanOrEqual(40);
        // Shirt or hat clearly stands out (the weakest pair before this check was Greenfolk on grass, 33).
        expect(Math.max(dE(shirt, c), dE(hat, c)), `${PEOPLES[p].key} on ${g}`).toBeGreaterThanOrEqual(44);
      }
    }
  });

  it("close-zoom detail citizens are 8×12 figures (plus outline) with a head, a body and one shirt colour per people", () => {
    const shirts = new Set<string>();
    for (const p of PEOPLES) {
      for (const frame of [0, 1] as const)
        for (const left of [false, true]) {
          const px = citizenPixels(citizenStyle(p.key), frame, left);
          expect(px.length, p.key).toBe(14);
          for (const row of px) expect(row.length, p.key).toBe(10);
          // A face: skin and an eye on the head rows.
          const head = px.slice(2, 5).flat().filter(Boolean).map((c) => c!.join(","));
          expect(head, p.key).toContain("232,180,130");
          expect(head, p.key).toContain("30,24,30");
        }
      shirts.add(citizenStyle(p.key).body.join(","));
      // Armed citizens carry an iron-tipped staff.
      const armed = citizenPixels(citizenStyle(p.key, true), 0, false).flat().filter(Boolean).map((c) => c!.join(","));
      expect(armed, p.key).toContain("200,204,212");
    }
    expect(shirts.size).toBe(PEOPLES.length);
  });

  it("animals are drawn at world scale: small 4–7 px, large 8–12 px long and no taller than a house wall", () => {
    const masks = new Set<string>();
    for (const a of ANIMAL_LIST) {
      const s = microSize(a.id);
      const small = a.size === "tiny" || a.size === "small";
      if (small) {
        expect(s.w, a.key).toBeGreaterThanOrEqual(4);
        expect(s.w, a.key).toBeLessThanOrEqual(7);
        expect(s.h, a.key).toBeLessThanOrEqual(7);
      } else {
        expect(s.w, a.key).toBeGreaterThanOrEqual(8);
        expect(s.w, a.key).toBeLessThanOrEqual(12);
        expect(s.h, a.key).toBeLessThanOrEqual(9);
      }
      const f = microFrame(a.id, 0, 0);
      masks.add(`${f.w}x${f.h}:` + Array.from(f.data, (c) => (c >>> 24 ? 1 : 0)).join(""));
    }
    expect(masks.size).toBeGreaterThanOrEqual(Math.floor(ANIMAL_LIST.length * 0.8));
  });

  it("town crowds: at most 16 at tier 5, fewer below, on spread-out street spots", () => {
    expect(CROWD_CAP[5]).toBe(CROWD_MAX);
    expect(CROWD_MAX).toBeLessThanOrEqual(16);
    for (let t = 2; t <= 5; t++) expect(CROWD_CAP[t]).toBeGreaterThan(CROWD_CAP[t - 1]);
    for (const s of STYLES)
      for (let t = 1; t <= 5; t++) {
        const a = cityArt(s, t, 1, 0);
        // Enough room on the streets for the whole crowd of that tier.
        expect(a.crowd.length, `${s} t${t}`).toBeGreaterThanOrEqual(CROWD_CAP[t]);
        const used = a.crowd.slice(0, CROWD_CAP[t]);
        for (let i = 0; i < used.length; i++)
          for (let j = i + 1; j < used.length; j++) {
            const dx = Math.abs(used[i].x - used[j].x), dy = Math.abs(used[i].y - used[j].y);
            expect(dx >= CROWD_GAP || dy >= 9, `${s} t${t} spots ${i},${j} overlap`).toBe(true);
          }
      }
  });

  it("cities are laid out on a grid without overlapping buildings", () => {
    for (const s of STYLES)
      for (let t = 1; t <= 5; t++)
        for (let v = 0; v < 3; v++) {
          const b = cityPlan(s, t, v, v % 4);
          for (let i = 0; i < b.length; i++)
            for (let j = i + 1; j < b.length; j++) {
              const p = b[i], q = b[j];
              const hit = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
              expect(hit, `${s} t${t} v${v}: ${JSON.stringify(p)} overlaps ${JSON.stringify(q)}`).toBe(false);
            }
        }
  });

  it("cities stay compact (the town core fits the city spacing; piers and caravans may reach further)", () => {
    // Cities are at least MIN_CITY_DIST tiles (4 px each) apart.
    expect(TIER_R[5] * 2).toBeLessThanOrEqual(MIN_CITY_DIST * 4);
    for (const s of STYLES) {
      const a = cityArt(s, 5, 1, 0, { lod: true });
      expect(Math.max(a.ax, a.w - a.ax), s).toBeLessThanOrEqual(s === "tidewrights" ? 96 : s === "dunewalkers" ? 72 : 60);
    }
  });

  it("houses are 14–20 px wide and 10–16 px tall; landmarks 20–44 px; streets 3–4 px", () => {
    for (const s of STYLES)
      for (let t = 1; t <= 5; t++) {
        const b = cityPlan(s, t, 1, 0);
        const houses = b.filter((r) => !r.landmark);
        expect(houses.length, `${s} t${t}`).toBeGreaterThanOrEqual(t === 1 ? 2 : 3);
        for (const r of houses) {
          expect(r.w, s).toBeGreaterThanOrEqual(14);
          expect(r.w, s).toBeLessThanOrEqual(20);
          expect(r.tall, s).toBeGreaterThanOrEqual(10);
          expect(r.tall, s).toBeLessThanOrEqual(16);
        }
        for (const r of b.filter((q) => q.landmark)) {
          expect(Math.max(r.w, r.tall), `${s} t${t} landmark`).toBeGreaterThanOrEqual(20);
          expect(Math.max(r.w, r.tall), `${s} t${t} landmark`).toBeLessThanOrEqual(44);
        }
        const a = cityArt(s, t, 1, 0, { lod: true });
        for (const st of a.streets) expect(Math.min(st.w, st.h), s).toBeGreaterThanOrEqual(3);
      }
  });
});
