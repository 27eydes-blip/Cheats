/** Wilson score interval for a binomial proportion. */
export function wilson(successes: number, n: number, z = 1.96): { low: number; high: number; p: number } {
  if (n === 0) return { low: 0, high: 1, p: Number.NaN };
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half), p };
}

export const brier = (p: number, outcome: number): number => (p - outcome) ** 2;

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : Number.NaN;
}
