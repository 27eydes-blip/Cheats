export const pct = (x: number | null | undefined, d = 1): string => (x === null || x === undefined || !Number.isFinite(x) ? "—" : `${(x * 100).toFixed(d)}%`);
export const cents = (x: number | null | undefined): string => (x === null || x === undefined ? "—" : `${(x * 100).toFixed(1)}¢`);
export const pts = (x: number | null | undefined): string => (x === null || x === undefined ? "—" : `${x > 0 ? "+" : ""}${(x * 100).toFixed(1)} pts`);
export const usd = (x: number | null | undefined): string => (x === null || x === undefined ? "—" : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(1)}k` : `$${Math.round(x)}`);

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export const TYPE_LABEL: Record<string, string> = {
  NEG_RISK_SUM: "Outcome sum",
  LOGICAL_INCONSISTENCY: "Logical inconsistency",
  NEWS_LAG: "News lag",
  FLOW_ANOMALY: "Flow anomaly",
  BOOK_FRAGILITY: "Book fragility",
  RESOLUTION_RISK: "Resolution risk",
  LONGSHOT_BIAS_NEAR_EXPIRY: "Longshot near expiry",
};

export const WARNING_TYPES = new Set(["BOOK_FRAGILITY", "RESOLUTION_RISK", "FLOW_ANOMALY"]);
