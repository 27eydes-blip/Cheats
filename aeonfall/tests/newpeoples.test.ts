import { describe, expect, it } from "vitest";
import { PEOPLES, People } from "../src/content/peoples";
import { Tool, Load } from "../src/content/folklook";
import { cityArt } from "../src/render/citygen";
import { figAt, folkFrame } from "../src/render/folkart";
import { JET_NAMES } from "../src/render/warart";
import { Civ } from "../src/sim/civ/civ";
import { checkSite, cornerIsland } from "../src/sim/civ/founding";
import { maybeWar } from "../src/sim/civ/relations";
import { RelTier } from "../src/sim/civ/types";
import { tryRaid } from "../src/sim/civ/war";
import { SEA_LEVEL } from "../src/sim/constants";
import { Engine } from "../src/sim/engine";
import { Rng } from "../src/sim/rng";
import { EntityPool } from "../src/sim/world";
import { cornerIslands, generateWorld } from "../src/sim/worldgen";

describe("the Xyl: green star visitors on the corner islands", () => {
  it("every world has an island in each corner, ringed by open sea", () => {
    for (const size of [128, 256, 640]) {
      const w = generateWorld(size, 7);
      const isles = cornerIslands(w.w, w.h);
      expect(isles.length).toBe(4);
      for (const c of isles) {
        expect(w.height[c.y * w.w + c.x], `${size} centre`).toBeGreaterThan(SEA_LEVEL);
        // Open water all round, between the island and the mainland.
        for (let a = 0; a < 16; a++) {
          const t = (a / 16) * Math.PI * 2;
          const x = Math.round(c.x + Math.cos(t) * c.r * 1.7);
          const y = Math.round(c.y + Math.sin(t) * c.r * 1.7);
          if (x < 0 || y < 0 || x >= w.w || y >= w.h) continue;
          expect(w.height[y * w.w + x], `${size} ring`).toBeLessThan(SEA_LEVEL);
        }
      }
    }
  });

  it("the Xyl found towns only on the corner islands, and nobody else builds there", () => {
    const e = Engine.create(256, 5);
    const { civ, world } = e;
    let xyl = 0;
    for (let c = 0; c < civ.alive.length; c++) {
      if (!civ.alive[c]) continue;
      const on = cornerIsland(world, civ.x[c], civ.y[c]) >= 0;
      if (civ.ruler[c] === People.Xyl) {
        xyl++;
        expect(on).toBe(true);
      } else expect(on, PEOPLES[civ.ruler[c]].key).toBe(false);
    }
    expect(xyl).toBe(1);
    // A site on the mainland is refused to them; one on an island is refused to everyone else.
    const isle = cornerIslands(world.w, world.h)[3];
    expect(checkSite(world, [], People.Xyl, world.w / 2, world.h / 2, true).ok).toBe(false);
    expect(checkSite(world, [], People.Stonekin, isle.x, isle.y, true).ok).toBe(false);
  });

  it("a band set down anywhere comes down on a corner island", () => {
    const e = Engine.create(256, 9);
    const { civ, world } = e;
    const ids = civ.spawnBand(People.Xyl, world.w / 2, world.h / 2, 5);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(cornerIsland(world, civ.ents.x[id], civ.ents.y[id])).toBeGreaterThanOrEqual(0);
  });

  it("they keep to themselves: no trade with others, no raids, never the first to strike", () => {
    const e = Engine.create(256, 5);
    for (let t = 0; t < 6000; t++) e.step();
    const { civ } = e;
    for (const r of civ.routes) expect(civ.ruler[r.a] === People.Xyl, "a route between the Xyl and an outsider").toBe(civ.ruler[r.b] === People.Xyl);
    const w = civ.world;
    const c2 = new Civ(w, new EntityPool(4096), new Rng(2));
    const isle = cornerIslands(w.w, w.h)[0];
    const x = c2.foundCity(People.Xyl, isle.x, isle.y, 300);
    const s = c2.foundCity(People.Stonekin, isle.x + 50, isle.y + 50, 10);
    for (let k = 0; k < 50; k++) {
      maybeWar(c2, x, s, RelTier.Hatred, -100);
      tryRaid(c2, x, true);
    }
    expect(c2.wars.length).toBe(0);
    expect(c2.raids.length).toBe(0);
  });

  it("they look like nobody else: green skin, a huge black eye, pod towns and a silver disc", () => {
    const p = PEOPLES.findIndex((q) => q.key === "xyl");
    const f = folkFrame(p, 0);
    const [r, g, b] = [f[figAt(2, -1)] & 255, (f[figAt(2, -1)] >> 8) & 255, (f[figAt(2, -1)] >> 16) & 255];
    expect(g).toBeGreaterThan(r + 40);
    expect(g).toBeGreaterThan(b + 40);
    expect(f[figAt(3, 0)] & 0xffffff).toBeLessThan(0x202020);
    const a = cityArt("xyl", 4, 1, 0);
    expect(a.specials).toEqual(expect.arrayContaining(["hive", "beacon", "saucer"]));
    expect(cityArt("xyl", 1, 1, 0).specials).not.toContain("saucer");
    expect(JET_NAMES[People.Xyl]).toBe("Skydisc");
  });
});

describe("the Coreborn: humans whose robots do everything", () => {
  it("robots do the work: a tool or a load makes a machine, an idle citizen is a person", () => {
    const p = PEOPLES.findIndex((q) => q.key === "coreborn");
    const idle = folkFrame(p, 0);
    const working = folkFrame(p, 0, { tool: Tool.Pick });
    const carrying = folkFrame(p, 1, { load: Load.Ore });
    const soldier = folkFrame(p, 0, { helm: true, tool: Tool.Spear });
    const rgb = (c: number) => [c & 255, (c >> 8) & 255, (c >> 16) & 255];
    // The person has a skin face; the robot a glowing cyan visor where the face would be.
    const [fr] = rgb(idle[figAt(3, 1)]);
    expect(fr).toBeGreaterThan(150);
    for (const m of [working, carrying]) {
      const [vr, vg, vb] = rgb(m[figAt(3, 1)]);
      expect(vb).toBeGreaterThan(200);
      expect(vg).toBeGreaterThan(180);
      expect(vr).toBeLessThan(100);
    }
    // War robots glow red.
    const [sr, , sb] = rgb(soldier[figAt(3, 1)]);
    expect(sr).toBeGreaterThan(200);
    expect(sb).toBeLessThan(100);
    // An antenna rises over every machine.
    expect(working[figAt(2, -2)] >>> 24).toBe(255);
  });

  it("their cities are glass towers round a Core, taller and taller as they grow", () => {
    expect(cityArt("coreborn", 1, 1, 0).specials).toContain("core");
    const mid = cityArt("coreborn", 4, 1, 0);
    const big = cityArt("coreborn", 8, 1, 0);
    expect(mid.specials).toContain("towers");
    expect(big.h).toBeGreaterThan(mid.h + 40);
    // Huge cities: taller than any other people's town of the same size.
    for (const s of ["stonekin", "gildborn", "vorsk", "lumenari"] as const) expect(big.h, s).toBeGreaterThan(cityArt(s, 8, 1, 0).h);
    expect(JET_NAMES[People.Coreborn]).toBe("Wraith");
  });

  it("they grow faster and build more than other peoples", () => {
    const C = PEOPLES[People.Coreborn];
    for (const p of PEOPLES) if (p.id !== People.Coreborn) expect(C.extraSkills.settlement ?? 1, p.key).toBeGreaterThanOrEqual(p.extraSkills.settlement ?? 1);
    expect(C.skills.smithing).toBe(2);
  });
});
