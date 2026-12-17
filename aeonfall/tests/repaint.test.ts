import { describe, expect, it } from "vitest";
import { Engine } from "../src/sim/engine";
import { Feature, Ground } from "../src/sim/constants";
import { Cover } from "../src/sim/seasons";
import { TerrainPainter, TILE_PX } from "../src/render/terrain";
import { Rng } from "../src/sim/rng";

/**
 * The renderer repaints only the tiles a change can touch (TerrainPainter.touched), not whole
 * chunks. That is only correct if the result is pixel for pixel what a full repaint gives.
 */
function painterOf(e: Engine): TerrainPainter {
  const w = e.world;
  return new TerrainPainter(w.w, w.h, w.seed, w.height.slice(), w.ground.slice(), w.feature.slice(), w.river.slice(), w.cover.slice(), w.road.slice());
}

function paintAll(p: TerrainPainter): Uint32Array {
  const stride = p.w * TILE_PX;
  const buf = new Uint32Array(stride * p.h * TILE_PX);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) p.paintTile(buf, stride, x * TILE_PX, y * TILE_PX, x, y);
  return buf;
}

describe("partial terrain repaints", () => {
  it("repainting only the touched tiles matches a full repaint, for every kind of change", () => {
    const e = Engine.create(64, 4242);
    const p = painterOf(e);
    const stride = p.w * TILE_PX;
    const buf = paintAll(p);
    const rng = new Rng(7);
    const kinds = ["cover", "tree", "road", "ground", "river", "height"] as const;
    for (let n = 0; n < 600; n++) {
      const x = rng.int(p.w);
      const y = rng.int(p.h);
      const i = y * p.w + x;
      const kind = kinds[n % kinds.length];
      const next = { g: p.ground[i], h: p.height[i], f: p.feature[i], r: p.river[i], c: p.cover[i], rd: p.road[i] };
      if (kind === "cover") next.c = [Cover.None, Cover.Snow, Cover.Autumn, Cover.Bare, Cover.Dry, Cover.Flood, Cover.Ice][rng.int(7)];
      else if (kind === "tree") next.f = next.f === Feature.Tree ? Feature.None : Feature.Tree;
      else if (kind === "road") next.rd = next.rd ? 0 : 1;
      else if (kind === "ground") next.g = [Ground.Grass, Ground.Shallow, Ground.Sand, Ground.Desert, Ground.Ocean][rng.int(5)];
      else if (kind === "river") next.r = rng.int(4);
      else next.h = Math.max(0, Math.min(1, next.h + rng.range(-0.15, 0.15)));
      const tree = p.feature[i] === Feature.Tree || next.f === Feature.Tree;
      const [x0, y0, x1, y1] = p.touched(x, y, tree, kind === "height" || kind === "river");
      p.ground[i] = next.g;
      p.height[i] = next.h;
      p.feature[i] = next.f;
      p.river[i] = next.r;
      p.cover[i] = next.c;
      p.road[i] = next.rd;
      p.invalidate(x, y);
      for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) p.paintTile(buf, stride, tx * TILE_PX, ty * TILE_PX, tx, ty);
      if (n % 50 !== 49) continue;
      // A fresh painter (no caches) painting everything must agree with the patched picture.
      const fresh = new TerrainPainter(p.w, p.h, p.seed, p.height, p.ground, p.feature, p.river, p.cover, p.road);
      const full = paintAll(fresh);
      let bad = -1;
      for (let k = 0; k < full.length; k++) if (full[k] !== buf[k]) { bad = k; break; }
      expect(bad, `after change ${n} (${kind}); first differing tile ${bad < 0 ? "" : `${((bad % stride) / TILE_PX) | 0},${((bad / stride / TILE_PX) | 0)}`}`).toBe(-1);
    }
  });
});
