import { describe, expect, it } from "vitest";
import { PEOPLES, People } from "../src/content/peoples";
import { JET_NAMES, headingOf, hexRgb, rasterUnit, unitModel } from "../src/render/warart";

const team = hexRgb("#c83232");
const sig = (people: number) => {
  const a = rasterUnit(unitModel(1, 3, 0, team, people), headingOf(0), 0);
  let h = 2166136261;
  for (const v of a.px) h = Math.imul(h ^ v, 16777619);
  return `${a.w}x${a.h}:${h >>> 0}`;
};

describe("national jets", () => {
  it("every people has a named jet", () => {
    expect(JET_NAMES.length).toBe(PEOPLES.length);
    expect(new Set(JET_NAMES).size).toBe(JET_NAMES.length);
  });

  it("every people's jet looks different from the others and from the generic jet", () => {
    const seen = new Set<string>([sig(-1)]);
    for (let p = 0; p < PEOPLES.length; p++) {
      const s = sig(p);
      expect(seen.has(s), `${JET_NAMES[p]} duplicates another design`).toBe(false);
      seen.add(s);
    }
  });

  it("each jet flies as a jet, fits its sprite and carries the country colour", () => {
    for (let p = 0; p < PEOPLES.length; p++) {
      const m = unitModel(1, 3, 0, team, p);
      expect(m.jet).toBe(true);
      expect(m.altitude).toBeGreaterThan(0);
      expect(m.engines.length).toBeGreaterThan(0);
      expect(m.reach).toBeGreaterThanOrEqual(8);
      expect(m.reach).toBeLessThanOrEqual(p === People.Vorsk ? 16 : 14);
      expect(m.prims.some((q) => q.col === team), `${JET_NAMES[p]} has no insignia`).toBe(true);
      const a = rasterUnit(m, headingOf(3), 0);
      let opaque = 0;
      for (const v of a.px) if (v >>> 24 > 128) opaque++;
      expect(opaque).toBeGreaterThan(200);
    }
  });

  it("older aircraft and other units are the same for every people", () => {
    for (const [kind, era] of [[1, 0], [1, 1], [1, 2], [0, 3], [2, 3]] as const) {
      const a = JSON.stringify(unitModel(kind, era, 0, team, -1));
      for (let p = 0; p < PEOPLES.length; p++) expect(JSON.stringify(unitModel(kind, era, 0, team, p))).toBe(a);
    }
  });

  it("the Vorsk fly the Red Air, the biggest jet in the sky", () => {
    expect(JET_NAMES[People.Vorsk]).toBe("Red Air");
    const big = unitModel(1, 3, 0, team, People.Vorsk).reach;
    for (let p = 0; p < PEOPLES.length; p++) if (p !== People.Vorsk) expect(unitModel(1, 3, 0, team, p).reach).toBeLessThan(big);
  });

  it("only the Red Air trails a long jet exhaust", () => {
    for (let p = 0; p < PEOPLES.length; p++) expect(!!unitModel(1, 3, 0, team, p).exhaust).toBe(p === People.Vorsk);
    expect(unitModel(1, 3, 0, team, -1).exhaust).toBeFalsy();
  });
});
