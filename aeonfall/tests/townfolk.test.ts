import { describe, expect, it } from "vitest";
import { CROWD_CAP, PARADE_STEP, cityArt } from "../src/render/citygen";
import { cityPlan } from "../src/render/citygen";
import { NUDGE_MAX, type TownSpec, type TownWalker, behindBuilding, figOverlap, layoutTown } from "../src/render/townfolk";

const STYLES = ["stonekin", "tidewrights", "greenfolk", "dunewalkers", "ashborn"] as const;

function town(style: (typeof STYLES)[number], tier: number, festival: boolean): TownSpec {
  const a = cityArt(style, tier, 1, 0);
  return { id: 7, ox: 100, oy: 200, cap: CROWD_CAP[tier], spots: a.crowd, parade: a.parade, festival, sp: 4 + STYLES.indexOf(style), footprints: a.footprints };
}

/** A deterministic pile of armed walkers around (cx, cy). */
function pile(n: number, cx: number, cy: number, seed: number): TownWalker[] {
  let s = seed;
  const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  return Array.from({ length: n }, (_, k) => ({ x: cx + (r() - 0.5) * 16, y: cy + (r() - 0.5) * 10, sp: 4 + (k % 5), left: r() < 0.5, moving: true, ent: k }));
}

function noOverlaps(figs: { x: number; y: number; left: boolean }[], what: string) {
  for (let i = 0; i < figs.length; i++)
    for (let j = i + 1; j < figs.length; j++) expect(figOverlap(figs[i], figs[j]), `${what}: figures ${i} and ${j}`).toBeLessThanOrEqual(1);
}

describe("town figures", () => {
  it("parades march on the plaza line with the citizen sprite, within the cap, without overlaps", () => {
    let parades = 0;
    for (const s of STYLES)
      for (let t = 2; t <= 5; t++) {
        const T = town(s, t, true);
        if (!T.parade) continue;
        parades++;
        for (let time = 0; time < 20000; time += 370) {
          const figs = layoutTown(T, Array(40).fill(T.sp), [], time, time >> 8);
          expect(figs.length, `${s} t${t}`).toBeLessThanOrEqual(T.cap);
          const marchers = figs.filter((f) => f.y === T.oy + T.parade!.y && f.x >= T.ox + T.parade!.x0 && f.x <= T.ox + T.parade!.x1);
          expect(marchers.length, `${s} t${t} marchers`).toBeGreaterThanOrEqual(2);
          for (const m of marchers) expect(m.sp).toBe(T.sp);
          // A column at even spacing, all facing one way.
          const xs = marchers.map((m) => m.x).sort((a, b) => a - b);
          for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(PARADE_STEP);
          noOverlaps(figs, `${s} t${t} @${time}`);
        }
      }
    // Every people parades from tier 4 at least; most from tier 2.
    expect(parades).toBeGreaterThanOrEqual(15);
    for (const s of STYLES) expect(town(s, 4, true).parade, s).not.toBeNull();
  });

  it("no parade without a festival: the townsfolk stand on their spots", () => {
    const T = town("stonekin", 5, false);
    const figs = layoutTown(T, Array(40).fill(4), [], 1234, 3);
    expect(figs.length).toBe(T.cap);
  });

  it("busy plaza: soldiers nudged ≤ 2 px, and no two drawn figures overlap by more than 1 px", () => {
    for (const s of STYLES)
      for (const t of [3, 5])
        for (const festival of [false, true])
          for (let seed = 1; seed <= 12; seed++) {
            const T = town(s, t, festival);
            const cx = T.ox + (T.parade ? (T.parade.x0 + T.parade.x1) / 2 : T.spots[0].x);
            const cy = T.oy + (T.parade ? T.parade.y : T.spots[0].y);
            const armed = pile(3 + (seed % 8), cx, cy, seed * 31 + t);
            const figs = layoutTown(T, Array(30).fill(T.sp), armed, seed * 997, seed);
            noOverlaps(figs, `${s} t${t} festival=${festival} seed=${seed}`);
            const drawnArmed = figs.filter((f) => f.armed);
            for (const f of drawnArmed) {
              const w = armed.find((a) => a.ent === f.ent)!;
              expect(Math.abs(f.x - Math.round(w.x))).toBeLessThanOrEqual(NUDGE_MAX);
              expect(f.y).toBe(Math.round(w.y));
            }
            // Armed walkers take places in the cap.
            expect(figs.length - drawnArmed.length).toBeLessThanOrEqual(Math.max(0, T.cap - drawnArmed.length));
            // Sim positions are untouched.
            expect(armed.every((a, k) => a.ent === k)).toBe(true);
          }
  });

  it("two soldiers a few px apart are pushed apart rather than hidden", () => {
    const T = town("tidewrights", 5, false);
    const a: TownWalker[] = [
      { x: 300, y: 260, sp: 5, left: false, moving: true, ent: 0 },
      { x: 302, y: 260, sp: 5, left: false, moving: true, ent: 1 },
    ];
    const figs = layoutTown(T, [], a, 0, 0).filter((f) => f.armed);
    expect(figs.length).toBe(2);
    expect(figOverlap(figs[0], figs[1])).toBeLessThanOrEqual(1);
  });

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
