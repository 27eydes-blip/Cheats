import { describe, expect, it } from "vitest";
import { PEOPLES, type CityStyle } from "../src/content/peoples";
import { SHARED_TONES, STYLE_DATA, cityArt, houseArt, ruinArt } from "../src/render/citygen";
import { dustAt } from "../src/render/citylife";

const STYLES = PEOPLES.map((p) => p.cityStyle as CityStyle);
const rgb = (p: number) => (p & 0xffffff) >>> 0;
const hex = (h: string) => {
  const v = parseInt(h.slice(1), 16);
  return (((v & 255) << 16) | (((v >> 8) & 255) << 8) | ((v >> 16) & 255)) >>> 0;
};
const colours = (px: Uint32Array) => {
  const s = new Set<number>();
  for (const p of px) if (p >>> 24) s.add(rgb(p));
  return s;
};

describe("city art rules", () => {
  it("each style uses at most 16 colours of its own plus the shared tones", () => {
    const shared = new Set(SHARED_TONES.map(hex));
    for (const s of STYLES) {
      const pal = STYLE_DATA[s].palette;
      expect(pal.length, s).toBe(16);
      const allowed = new Set([...pal.map(hex), ...shared]);
      for (const tier of [1, 3, 5])
        for (const season of [0, 1, 2, 3]) {
          const a = cityArt(s, tier, 1, 0, { season, wear: season === 2 ? 2 : 0 });
          for (const c of colours(a.px)) expect(allowed.has(c), `${s} t${tier} s${season} #${c.toString(16)}`).toBe(true);
        }
    }
  });

  it("6–10+ distinct house variants per style and tier", () => {
    for (const s of STYLES)
      for (const tier of [1, 3, 5]) {
        const seen = new Set<string>();
        for (let seed = 0; seed < 40; seed++) seen.add(Buffer.from(houseArt(s, tier, seed).px.buffer).toString("base64"));
        expect(seen.size, `${s} tier ${tier}`).toBeGreaterThanOrEqual(6);
      }
  });

  it("special buildings appear by tier", () => {
    for (const s of STYLES) {
      const t5 = cityArt(s, 5, 1, 0);
      // At house scale (14–20 px houses, 28–44 px landmarks) a tier-5 town holds 3–5 specials.
      expect(t5.specials.length, s).toBeGreaterThanOrEqual(3);
      expect(t5.specials.length, s).toBeGreaterThan(cityArt(s, 2, 1, 0).specials.length - 1);
      expect(cityArt(s, 1, 1, 0).specials.length, s).toBeLessThanOrEqual(1);
    }
    expect(cityArt("tidewrights", 3, 1, 0).specials).toContain("harbor");
    expect(cityArt("stonekin", 5, 1, 0).specials).toContain("observatory");
  });

  it("big towns have several districts; ports have docks", () => {
    for (const s of STYLES) expect(Object.keys(cityArt(s, 5, 1, 0).districts).length, s).toBeGreaterThanOrEqual(3);
    expect(cityArt("tidewrights", 5, 1, 0).districts.docks ?? 0).toBeGreaterThan(0);
  });

  it("winter puts snow on roofs; deserts only frost", () => {
    const snow = hex("#f2f6ff");
    const count = (s: CityStyle, season: number) => {
      let n = 0;
      for (const p of cityArt(s, 4, 1, 0, { season }).px) if (p >>> 24 === 255 && rgb(p) === snow) n++;
      return n;
    };
    expect(count("stonekin", 3)).toBeGreaterThan(count("stonekin", 1) + 40);
    expect(count("dunewalkers", 3)).toBeLessThan(count("stonekin", 3) / 2);
  });

  it("old towns show wear; ruins are roofless, scorched when burned, green when overgrown", () => {
    const a = cityArt("stonekin", 4, 1, 0);
    const b = cityArt("stonekin", 4, 1, 0, { wear: 2 });
    expect(Buffer.from(a.px.buffer).equals(Buffer.from(b.px.buffer))).toBe(false);
    const burned = ruinArt("stonekin", 4, 1, true, 0);
    const grown = ruinArt("stonekin", 4, 1, false, 1);
    const scorch = hex("#241e22");
    const leaf = hex("#2f7f3a");
    expect([...burned.px].filter((p) => rgb(p) === scorch).length).toBeGreaterThan(50);
    expect([...grown.px].filter((p) => rgb(p) === leaf).length).toBeGreaterThan(20);
    expect(burned.lights.length + grown.lights.length).toBe(0);
    expect(colours(burned.px).has(hex(STYLE_DATA.stonekin.palette[7]))).toBe(false); // no roofs left
  });

  it("Dunewalkers grow from tents to a domed capital with a pool, avenue and bunting", () => {
    const t1 = cityArt("dunewalkers", 1, 1, 0);
    const t5 = cityArt("dunewalkers", 5, 1, 0);
    const teal = hex(STYLE_DATA.dunewalkers.palette[10]);
    const tent = hex(STYLE_DATA.dunewalkers.palette[12]);
    expect([...t1.px].filter((p) => rgb(p) === tent).length).toBeGreaterThan(10);
    expect([...t5.px].filter((p) => rgb(p) === teal).length).toBeGreaterThan(40);
    expect(t5.specials).toContain("capitol");
    expect(t5.fountains.length).toBeGreaterThan(0);
    expect(t5.avenue).not.toBeNull();
    expect(t5.bunting.length).toBeGreaterThan(0);
    expect(t5.palms.length).toBeGreaterThan(4);
    expect(t5.px2).not.toBeNull(); // palms sway between two frames
    expect(t5.beasts.some((b) => b.key === "camel")).toBe(true);
  });

  it("night lights, smoke and flags are recorded for the live layer", () => {
    for (const s of STYLES) {
      const a = cityArt(s, 4, 1, 0);
      expect(a.lights.length, s).toBeGreaterThan(8);
      expect(a.flags.length, s).toBeGreaterThan(0);
    }
  });

  it("cluster LOD is a smaller, simpler sprite", () => {
    for (const s of STYLES) {
      const full = cityArt(s, 4, 1, 0);
      const lod = cityArt(s, 4, 1, 0, { lod: true });
      expect(colours(lod.px).size, s).toBeLessThan(colours(full.px).size);
    }
  });

  it("dust storms come and go, only in the hot seasons", () => {
    let on = 0;
    for (let t = 0; t < 720 * 30; t += 60) if (dustAt(t, 3, 1) > 0) on++;
    expect(on).toBeGreaterThan(0);
    expect(on).toBeLessThan((720 * 30) / 60 / 2);
    for (let t = 0; t < 720 * 30; t += 60) expect(dustAt(t, 3, 3)).toBe(0);
  });

  it("is deterministic", () => {
    for (const s of STYLES) {
      const a = cityArt(s, 3, 2, 1, { season: 2, wear: 1 });
      const b = cityArt(s, 3, 2, 1, { season: 2, wear: 1 });
      expect(Buffer.from(a.px.buffer).equals(Buffer.from(b.px.buffer)), s).toBe(true);
    }
  });
});
