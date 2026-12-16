/** Tiny 5×7 bitmap font for the logo and pixel headings. Original glyphs. */
const G: Record<string, string[]> = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
};

/** Render text as chunky pixel letters with a vertical gradient and dark outline. */
export function renderPixelText(
  text: string, scale: number, gradient: string[] = ["#fff3a8", "#f2c94c", "#e8792e", "#c83a3a"],
  outline = "#0d0b14",
): HTMLCanvasElement {
  const chars = text.toUpperCase().split("");
  const gw = 5;
  const gap = 1;
  const wPx = chars.length * (gw + gap) - gap + 2;
  const hPx = 7 + 3;
  const c = document.createElement("canvas");
  c.width = wPx * scale;
  c.height = hPx * scale;
  const ctx = c.getContext("2d")!;
  const plot = (color: (row: number) => string, dx: number, dy: number) => {
    chars.forEach((ch, ci) => {
      const g = G[ch] ?? G[" "];
      for (let y = 0; y < 7; y++)
        for (let x = 0; x < 5; x++) {
          if (g[y][x] !== "#") continue;
          ctx.fillStyle = color(y);
          ctx.fillRect((1 + ci * (gw + gap) + x + dx) * scale, (1 + y + dy) * scale, scale, scale);
        }
    });
  };
  // Outline (8 directions) + drop shadow, then the gradient face.
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1], [0, 2], [1, 2]])
    plot(() => outline, dx, dy);
  plot((row) => gradient[Math.min(gradient.length - 1, Math.floor((row / 7) * gradient.length))], 0, 0);
  return c;
}
