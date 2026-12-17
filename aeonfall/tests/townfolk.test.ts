import { describe, expect, it } from "vitest";
import { cityArt, cityPlan } from "../src/render/citygen";
import { type TownSpec, behindBuilding } from "../src/render/townfolk";

const STYLES = ["stonekin", "tidewrights", "greenfolk", "dunewalkers", "ashborn"] as const;

function town(style: (typeof STYLES)[number], tier: number, _festival: boolean): TownSpec & { spots: { x: number; y: number }[] } {
  const a = cityArt(style, tier, 1, 0);
  return { id: 7, ox: 100, oy: 200, spots: a.crowd, footprints: a.footprints };
}

describe("town figures", () => {
  it("animals inside a building's footprint are hidden behind it; on streets they show", () => {
    for (const s of STYLES)
      for (let t = 1; t <= 5; t++) {
        const T = town(s, t, false);
        // One footprint per building of the plan: the ground under its walls and roof.
        const plan = cityPlan(s, t, 1, 0);
        expect(T.footprints.length, `${s} t${t}`).toBe(plan.length);
        for (let i = 0; i < plan.length; i++) {
          expect(T.footprints[i].w).toBe(plan[i].w);
          expect(T.footprints[i].h).toBe(plan[i].h);
        }
        for (const b of T.footprints) {
          // Feet on the building's lower half (in front of its wall): behind it.
          expect(behindBuilding(T, T.ox + b.x + b.w / 2, T.oy + b.y + b.h - 2, 3), `${s} t${t}`).toBe(true);
          // Just south of its front wall, on the street: in front, drawn.
          const clear = !T.footprints.some((o) => o !== b && T.oy + b.y + b.h + 1 >= T.oy + o.y && b.y + b.h + 1 < o.y + o.h && b.x + b.w / 2 + 3 >= o.x && b.x + b.w / 2 - 3 < o.x + o.w);
          if (clear) expect(behindBuilding(T, T.ox + b.x + b.w / 2, T.oy + b.y + b.h + 1, 3)).toBe(false);
        }
        // Crowd spots are open paving: never behind a building.
        for (const p of T.spots) expect(behindBuilding(T, T.ox + p.x, T.oy + p.y, 0), `${s} t${t} spot`).toBe(false);
      }
  });
});
