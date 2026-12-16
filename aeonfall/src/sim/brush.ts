import { classify } from "./biome";
import { Feature, Ground, SEA_LEVEL, isWater } from "./constants";
import type { BrushPower, BrushShape } from "./protocol";
import type { Rng } from "./rng";
import type { UndoJournal } from "./undo";
import type { World } from "./world";

/** Visit every tile covered by a brush. `falloff` is 1 at the center and ~0 at the rim. */
export function forEachInBrush(
  world: World, cx: number, cy: number, radius: number, shape: BrushShape, rng: Rng,
  fn: (i: number, falloff: number) => void,
): void {
  const r = Math.max(0, radius);
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(world.w - 1, Math.floor(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(world.h - 1, Math.floor(cy + r));
  const r2 = (r + 0.5) * (r + 0.5);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d2 = dx * dx + dy * dy;
      if (shape !== "square" && d2 > r2) continue;
      if (shape === "spray" && !rng.chance(0.18)) continue;
      const falloff = r === 0 ? 1 : Math.max(0.15, 1 - Math.sqrt(d2) / (r + 0.5));
      fn(y * world.w + x, falloff);
    }
  }
}

const LAND_PAINT: Partial<Record<BrushPower, Ground>> = {
  sand: Ground.Sand,
  grass: Ground.Grass,
  snow: Ground.Snow,
  lava: Ground.Lava,
};

/** Apply a terrain power. Records undo info and marks tiles dirty. */
export function applyBrush(
  world: World, undo: UndoJournal, rng: Rng,
  power: BrushPower, cx: number, cy: number, radius: number, shape: BrushShape,
): number {
  let touched = 0;
  const { height, ground, feature, moisture, temp } = world;
  forEachInBrush(world, cx, cy, radius, shape, rng, (i, f) => {
    undo.touch(i);
    touched++;
    switch (power) {
      case "raise":
      case "lower": {
        const dir = power === "raise" ? 1 : -1;
        height[i] = Math.min(1, Math.max(0, height[i] + dir * 0.018 * f));
        ground[i] = classify(height[i], moisture[i], temp[i]);
        if (isWater(ground[i]) && feature[i] !== Feature.Reeds) feature[i] = Feature.None;
        break;
      }
      case "water": {
        height[i] = Math.max(0, Math.min(height[i], SEA_LEVEL - 0.02) - 0.012 * f);
        ground[i] = classify(height[i], moisture[i], temp[i]);
        feature[i] = Feature.None;
        break;
      }
      case "forest": {
        const g = ground[i];
        if (!isWater(g) && g !== Ground.Lava && g !== Ground.Peak && g !== Ground.Ash && rng.chance(0.45)) {
          feature[i] = g === Ground.Desert ? Feature.Cactus : Feature.Tree;
        }
        break;
      }
      case "clear":
        feature[i] = Feature.None;
        break;
      default: {
        const g = LAND_PAINT[power];
        if (g === undefined) break;
        if (height[i] < SEA_LEVEL + 0.004) height[i] = SEA_LEVEL + 0.006;
        ground[i] = g;
        if (g === Ground.Lava || g === Ground.Sand) feature[i] = Feature.None;
      }
    }
    world.markDirty(i);
  });
  return touched;
}
