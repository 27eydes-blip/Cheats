import { PAL } from "./palette";

/** Bake a string-grid pixel art definition into a canvas. '.' or ' ' is transparent. */
export function bake(rows: readonly string[], scale = 1, flip = false): HTMLCanvasElement {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const c = document.createElement("canvas");
  c.width = w * scale;
  c.height = h * scale;
  const ctx = c.getContext("2d")!;
  drawPixels(ctx, rows, 0, 0, scale, flip);
  return c;
}

export function drawPixels(
  ctx: CanvasRenderingContext2D, rows: readonly string[], ox: number, oy: number, scale = 1, flip = false,
  tint?: string,
): void {
  const w = Math.max(...rows.map((r) => r.length));
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === "." || ch === " ") continue;
      const col = tint ?? PAL[ch];
      if (!col) continue;
      ctx.fillStyle = col;
      const dx = flip ? w - 1 - x : x;
      ctx.fillRect(ox + dx * scale, oy + y * scale, scale, scale);
    }
  }
}

/** Data URL for use in CSS/img (icons). */
export function bakeURL(rows: readonly string[], scale = 4, silhouette = false): string {
  const c = document.createElement("canvas");
  const w = Math.max(...rows.map((r) => r.length));
  c.width = w * scale;
  c.height = rows.length * scale;
  drawPixels(c.getContext("2d")!, rows, 0, 0, scale, false, silhouette ? "#5a5070" : undefined);
  return c.toDataURL();
}
