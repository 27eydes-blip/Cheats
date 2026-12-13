import type { CalibrationPoint } from "@edgeboard/core";

/**
 * Reliability diagram: our estimate (x) vs how often YES actually happened (y).
 * The dashed diagonal is perfect calibration. One series → no legend; each
 * dot has a hover tooltip, and the page shows the same numbers as a table.
 */
export function CalibrationChart({ points }: { points: CalibrationPoint[] }) {
  const s = 260;
  const p = 30;
  const sc = (v: number) => p + v * (s - 2 * p);
  const maxN = Math.max(1, ...points.map((q) => q.n));
  return (
    <svg viewBox={`0 0 ${s} ${s}`} className="w-full max-w-[320px]" role="img" aria-label="Calibration: estimated probability versus observed frequency">
      {[0, 0.5, 1].map((g) => (
        <g key={g}>
          <line x1={p} x2={s - p} y1={sc(1 - g)} y2={sc(1 - g)} stroke="#243041" />
          <line y1={p} y2={s - p} x1={sc(g)} x2={sc(g)} stroke="#243041" />
          <text x={p - 4} y={sc(1 - g) + 3} fontSize={9} textAnchor="end" fill="#8b98a9">{g * 100}%</text>
          <text x={sc(g)} y={s - p + 12} fontSize={9} textAnchor="middle" fill="#8b98a9">{g * 100}%</text>
        </g>
      ))}
      <line x1={sc(0)} y1={sc(1)} x2={sc(1)} y2={sc(0)} stroke="#8b98a9" strokeDasharray="4 4" />
      {points.map((q, i) => (
        <circle key={i} cx={sc(q.meanPredicted)} cy={sc(1 - q.observed)} r={4 + 6 * Math.sqrt(q.n / maxN)} fill="#4f9dde" stroke="#0b0f14" strokeWidth={2}>
          <title>{`${Math.round(q.bin[0] * 100)}–${Math.round(q.bin[1] * 100)}% bin · n=${q.n} · estimated ${(q.meanPredicted * 100).toFixed(1)}% · happened ${(q.observed * 100).toFixed(1)}%`}</title>
        </circle>
      ))}
      <text x={s / 2} y={s - 4} fontSize={9} textAnchor="middle" fill="#8b98a9">our estimate</text>
      <text x={8} y={s / 2} fontSize={9} textAnchor="middle" fill="#8b98a9" transform={`rotate(-90 8 ${s / 2})`}>observed YES rate</text>
    </svg>
  );
}
