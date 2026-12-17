import { describe, expect, it } from "vitest";
import { ANIMAL_LIST } from "../src/content/animals";
import { PEOPLES } from "../src/content/peoples";
import { cityArt, cityPlan, TIER_R } from "../src/render/citygen";
import { citizenPixels, citizenStyle } from "../src/render/citizenArt";
import { FOLK_H, FOLK_W, folkFrame } from "../src/render/folkart";
import { microFrame, microSize } from "../src/render/microart";

const STYLES = ["stonekin", "tidewrights", "greenfolk", "dunewalkers", "ashborn"] as const;

describe("art pass: one pixel grid, consistent scale", () => {
  it("citizens are one tile-ish figure with a head, a body and a colour per people", () => {
    const bodies = new Set<number>();
    for (let p = 0; p < PEOPLES.length; p++) {
      const f = folkFrame(p, 0);
      expect(f.length).toBe(FOLK_W * FOLK_H);
      let top = FOLK_H, bot = -1;
      const count = new Map<number, number>();
      for (let y = 0; y < FOLK_H; y++)
        for (let x = 0; x < FOLK_W; x++) {
          const c = f[y * FOLK_W + x];
          if (!(c >>> 24)) continue;
          top = Math.min(top, y);
          bot = Math.max(bot, y);
          count.set(c, (count.get(c) ?? 0) + 1);
        }
      expect(bot - top + 1).toBeGreaterThanOrEqual(5);
      expect(bot - top + 1).toBeLessThanOrEqual(9);
      // The most common colour is the people's body colour.
      bodies.add([...count.entries()].sort((a, b) => b[1] - a[1])[0][0]);
    }
    expect(bodies.size).toBe(PEOPLES.length);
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

  it("animals are drawn at world scale (no animal bigger than a house) with distinct silhouettes", () => {
    const masks = new Set<string>();
    for (const a of ANIMAL_LIST) {
      const s = microSize(a.id);
      expect(s.w, a.key).toBeLessThanOrEqual(a.body.t === "whale" ? 20 : 16);
      expect(s.h, a.key).toBeLessThanOrEqual(12);
      const f = microFrame(a.id, 0, 0);
      masks.add(`${f.w}x${f.h}:` + Array.from(f.data, (c) => (c >>> 24 ? 1 : 0)).join(""));
    }
    expect(masks.size).toBeGreaterThanOrEqual(Math.floor(ANIMAL_LIST.length * 0.85));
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

  it("cities stay compact (town core within the 16-tile spacing; caravans and piers may reach a little further)", () => {
    // Cities are at least 16 tiles (64 px) apart.
    expect(TIER_R[5]).toBeLessThanOrEqual(30);
    for (const s of STYLES) {
      const a = cityArt(s, 5, 1, 0, { lod: true });
      expect(Math.max(a.ax, a.w - a.ax), s).toBeLessThanOrEqual(s === "tidewrights" ? 64 : 44);
    }
  });

  it("buildings keep house and landmark scale (houses about 2-3 tiles, nothing over 6 tiles tall)", () => {
    for (const s of STYLES) {
      const b = cityPlan(s, 5, 1, 0);
      for (const r of b) expect(r.h, s).toBeLessThanOrEqual(24);
      const houses = b.filter((r) => r.w <= 10);
      expect(houses.length, s).toBeGreaterThan(3);
      for (const r of houses) expect(r.h, s).toBeLessThanOrEqual(16);
    }
  });
});
