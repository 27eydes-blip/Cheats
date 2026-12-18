import { describe, expect, it } from "vitest";
import { ANIMAL_LIST } from "../src/content/animals";
import { PEOPLES } from "../src/content/peoples";
import { CROWD_CAP, CROWD_GAP, CROWD_MAX, cityArt, cityPlan, TIER_R } from "../src/render/citygen";
import { citizenPixels, citizenStyle } from "../src/render/citizenArt";
import { FIG_H, FIG_W, FIG_X, FIG_Y, FOLK_FEET, FOLK_H, FOLK_W, F_SWING, figAt, folkFrame } from "../src/render/folkart";
import { Tool } from "../src/content/folklook";
import { microFrame, microSize } from "../src/render/microart";
import { MIN_CITY_DIST } from "../src/sim/civ/founding";

const STYLES = ["stonekin", "tidewrights", "greenfolk", "dunewalkers", "ashborn"] as const;

describe("art pass: one pixel grid, consistent scale", () => {
  it("world people are small 5×6 figures: a head with skin and hair, a shirt per people, dark legs, a tool, outline and shadow", () => {
    const shirts: [number, number, number][] = [];
    const rgb = (c: number): [number, number, number] => [c & 255, (c >> 8) & 255, (c >> 16) & 255];
    const lum = (c: number) => { const [r, g, b] = rgb(c); return 0.299 * r + 0.587 * g + 0.114 * b; };
    expect([FIG_W, FIG_H]).toEqual([5, 6]);
    expect(FOLK_FEET).toBe(FIG_Y + FIG_H - 1);
    for (let p = 0; p < PEOPLES.length; p++) {
      const f = folkFrame(p, 0);
      expect(f.length).toBe(FOLK_W * FOLK_H);
      const at = (x: number, y: number) => f[figAt(x, y)];
      // Head: row 0 hair or headwear (≥ 3 px), a skin face in front on row 1.
      const top = [0, 1, 2, 3, 4].filter((x) => at(x, 0) >>> 24).length;
      expect(top, PEOPLES[p].key).toBeGreaterThanOrEqual(3);
      expect(lum(at(3, 1)), PEOPLES[p].key).toBeGreaterThan(90);
      // Shirt row 2, three px wide, then a belt row; a hand in front.
      for (const y of [2, 3]) expect([1, 2, 3].filter((x) => at(x, y) >>> 24).length).toBe(3);
      expect(at(4, 2) >>> 24).toBe(255);
      shirts.push(rgb(at(2, 2)));
      // Rows 4–5: dark legs and boots.
      for (const y of [4, 5]) for (let x = 0; x < 5; x++) if (at(x, y) >>> 24) expect(lum(at(x, y))).toBeLessThan(90);
      // Walk frames move the legs; the stroke frame moves the tool.
      for (const fr of [1, 2]) {
        const g = folkFrame(p, fr);
        let diff = 0;
        for (let y = 4; y <= 5; y++) for (let x = 0; x < 5; x++) if (g[figAt(x, y)] !== f[figAt(x, y)]) diff++;
        expect(diff).toBeGreaterThan(0);
      }
      const axe = folkFrame(p, 0, { tool: Tool.Axe });
      const chop = folkFrame(p, F_SWING, { tool: Tool.Axe });
      expect(axe[figAt(6, -1)] >>> 24).toBe(255);
      let moved = 0;
      for (let i = 0; i < axe.length; i++) if (axe[i] !== chop[i]) moved++;
      expect(moved).toBeGreaterThan(4);
      // Outline above the head; a half-transparent shadow row under the feet.
      expect(f[figAt(2, -1)] >>> 24).toBe(255);
      const sh = f[(FOLK_H - 1) * FOLK_W + FIG_X];
      expect(sh >>> 24).toBeGreaterThan(0);
      expect(sh >>> 24).toBeLessThan(160);
    }
    // Shirt colours far apart; Stonekin and Ashborn clearly different.
    const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (let i = 0; i < shirts.length; i++) for (let j = i + 1; j < shirts.length; j++) expect(d(shirts[i], shirts[j])).toBeGreaterThan(80);
    const si = PEOPLES.findIndex((p) => p.key === "stonekin");
    const ai = PEOPLES.findIndex((p) => p.key === "ashborn");
    expect(d(shirts[si], shirts[ai])).toBeGreaterThan(150);
  });

  it("people differ: skin, hair and headwear vary by look, and the armed wear helmets", () => {
    for (let p = 0; p < PEOPLES.length; p++) {
      const seen = new Set<string>();
      for (let look = 0; look < 64; look++) seen.add(folkFrame(p, 0, { look }).join(","));
      expect(seen.size, PEOPLES[p].key).toBeGreaterThanOrEqual(16);
      const helm = folkFrame(p, 0, { helm: true, tool: Tool.Spear });
      expect(helm[figAt(2, 0)]).not.toBe(folkFrame(p, 0)[figAt(2, 0)]);
      // A raised spear rises above the head.
      expect(helm[figAt(5, -2)] >>> 24).toBe(255);
    }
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
      const shirt = f[figAt(2, 2)];
      const hat = f[figAt(2, 0)];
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
          // A face: skin (the people's own, green for the Xyl) and an eye on the head rows.
          const head = px.slice(2, 5).flat().filter(Boolean).map((c) => c!.join(","));
          expect(head, p.key).toContain((citizenStyle(p.key).skin ?? [232, 180, 130]).join(","));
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
      // Scaled up with the 8×10 people (houses ×1.4); the spacing grew to 40 tiles (160 px).
      expect(Math.max(a.ax, a.w - a.ax), s).toBeLessThanOrEqual(s === "tidewrights" ? 128 : s === "dunewalkers" ? 96 : 84);
    }
  });

  it("houses are 20–27 px wide and 15–24 px tall (Dunewalker huts from 14 × 11); landmarks 20–44 px; streets ≥ 3 px", () => {
    for (const s of STYLES)
      for (let t = 1; t <= 5; t++) {
        const b = cityPlan(s, t, 1, 0);
        const houses = b.filter((r) => !r.landmark);
        expect(houses.length, `${s} t${t}`).toBeGreaterThanOrEqual(t === 1 ? 2 : 3);
        for (const r of houses) {
          // An 8×10 person reaches about the eaves of a house.
          expect(r.w, s).toBeGreaterThanOrEqual(s === "dunewalkers" ? 14 : 20);
          expect(r.w, s).toBeLessThanOrEqual(27);
          expect(r.tall, s).toBeGreaterThanOrEqual(s === "dunewalkers" ? 11 : 15);
          expect(r.tall, s).toBeLessThanOrEqual(24);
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
