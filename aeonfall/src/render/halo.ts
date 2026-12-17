/**
 * Small additive light halos on the pixel grid (no circles): the lit pixel, its four neighbours
 * and, for bigger lights, the diagonals and a second ring. Call with "lighter" compositing.
 * (x, y) is the top-left of the lit pixel on screen; z is the size of one logical pixel.
 */
const RINGS: [number, number, number][][] = [
  [[0, 0, 1]],
  [[-1, 0, 0.38], [1, 0, 0.38], [0, -1, 0.38], [0, 1, 0.38]],
  [[-1, -1, 0.16], [1, -1, 0.16], [-1, 1, 0.16], [1, 1, 0.16]],
  [[-2, 0, 0.12], [2, 0, 0.12], [0, -2, 0.12], [0, 2, 0.12]],
];

export function pixelHalo(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, color: string, alpha: number, r: number) {
  const rings = r <= 1.5 ? 1 : r < 2.6 ? 3 : 4;
  const s = Math.max(1, Math.round(z));
  x = Math.round(x);
  y = Math.round(y);
  ctx.fillStyle = color;
  for (let k = 0; k < rings; k++)
    for (const [dx, dy, a] of RINGS[k]) {
      ctx.globalAlpha = Math.min(1, alpha * a);
      ctx.fillRect(x + dx * s, y + dy * s, s, s);
    }
  ctx.globalAlpha = 1;
}
