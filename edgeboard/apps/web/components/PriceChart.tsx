import type { PriceSnapshot } from "@edgeboard/core/types";

/**
 * Single-series YES price line (0–100¢ axis, recessive grid). Bid/ask band
 * drawn as a light area so the tradable range is visible. Native <title>
 * tooltips on each point; a table view sits beside it on the market page.
 */
export function PriceChart({ points, height = 180 }: { points: PriceSnapshot[]; height?: number }) {
  const pts = points.filter((p) => p.mid !== null);
  if (pts.length < 2) return <p className="text-xs text-muted">Not enough price history yet ({pts.length} snapshot{pts.length === 1 ? "" : "s"}).</p>;
  const w = 640;
  const pad = { l: 34, r: 8, t: 8, b: 20 };
  const t0 = Date.parse(pts[0]!.ts);
  const t1 = Date.parse(pts[pts.length - 1]!.ts);
  const x = (ts: string) => pad.l + ((Date.parse(ts) - t0) / Math.max(1, t1 - t0)) * (w - pad.l - pad.r);
  const y = (p: number) => pad.t + (1 - p) * (height - pad.t - pad.b);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.ts).toFixed(1)},${y(p.mid!).toFixed(1)}`).join("");
  const band = pts.filter((p) => p.bid !== null && p.ask !== null);
  const area = band.length > 1 ? `${band.map((p, i) => `${i ? "L" : "M"}${x(p.ts).toFixed(1)},${y(p.ask!).toFixed(1)}`).join("")}${[...band].reverse().map((p) => `L${x(p.ts).toFixed(1)},${y(p.bid!).toFixed(1)}`).join("")}Z` : "";
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="w-full" role="img" aria-label="YES price over time">
      {[0, 0.25, 0.5, 0.75, 1].map((g) => (
        <g key={g}>
          <line x1={pad.l} x2={w - pad.r} y1={y(g)} y2={y(g)} stroke="#243041" strokeWidth={1} />
          <text x={pad.l - 4} y={y(g) + 3} fontSize={9} textAnchor="end" fill="#8b98a9" className="num">{g * 100}¢</text>
        </g>
      ))}
      {area && <path d={area} fill="#4f9dde" opacity={0.15} />}
      <path d={line} fill="none" stroke="#4f9dde" strokeWidth={2} strokeLinejoin="round" />
      {pts.map((p, i) => (
        <circle key={i} cx={x(p.ts)} cy={y(p.mid!)} r={6} fill="transparent">
          <title>{`${new Date(p.ts).toLocaleString()} · mid ${(p.mid! * 100).toFixed(1)}¢${p.bid !== null && p.ask !== null ? ` · bid ${(p.bid * 100).toFixed(1)}¢ / ask ${(p.ask * 100).toFixed(1)}¢` : ""}`}</title>
        </circle>
      ))}
      <text x={pad.l} y={height - 4} fontSize={9} fill="#8b98a9">{new Date(t0).toLocaleDateString()}</text>
      <text x={w - pad.r} y={height - 4} fontSize={9} fill="#8b98a9" textAnchor="end">{new Date(t1).toLocaleString()}</text>
    </svg>
  );
}
