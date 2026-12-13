import type { DataFreshness, JobRun } from "../store/types";

export type HealthState = "ok" | "stale" | "failing" | "never";

export interface JobHealth {
  job: string;
  state: HealthState;
  lastRun: string | null;
  lastOk: boolean | null;
  error: string | null;
  ageSec: number | null;
  expectedEverySec: number;
}

export interface DataHealth {
  kind: keyof DataFreshness;
  latest: string | null;
  ageSec: number | null;
  state: HealthState;
  maxAgeSec: number;
}

/** Default expected cadence per job (seconds); a job is "stale" after 3× its interval. */
export const EXPECTED_JOB_INTERVAL_SEC: Record<string, number> = {
  ingest: 600,
  snapshot: 60,
  news: 300,
  signals: 120,
  outcomes: 1800,
  alerts: 60,
};

/** How old each data kind may get before /status calls it stale. */
export const MAX_DATA_AGE_SEC: Record<keyof DataFreshness, number> = {
  markets: 1800,
  prices: 600,
  books: 600,
  trades: 3600,
  news: 6 * 3600,
  signals: 24 * 3600, // quiet markets can legitimately produce no signals for a while
};

export function jobHealth(runs: JobRun[], now: Date, expected = EXPECTED_JOB_INTERVAL_SEC): JobHealth[] {
  return Object.entries(expected).map(([job, every]) => {
    const r = runs.find((x) => x.job === job);
    if (!r) return { job, state: "never", lastRun: null, lastOk: null, error: null, ageSec: null, expectedEverySec: every };
    const ageSec = Math.max(0, Math.round((now.getTime() - Date.parse(r.finishedAt)) / 1000));
    const state: HealthState = !r.ok ? "failing" : ageSec > every * 3 ? "stale" : "ok";
    return { job, state, lastRun: r.finishedAt, lastOk: r.ok, error: r.error, ageSec, expectedEverySec: every };
  });
}

export function dataHealth(f: DataFreshness, now: Date, maxAge = MAX_DATA_AGE_SEC): DataHealth[] {
  return (Object.keys(maxAge) as (keyof DataFreshness)[]).map((kind) => {
    const latest = f[kind];
    if (!latest) return { kind, latest: null, ageSec: null, state: "never", maxAgeSec: maxAge[kind] };
    const ageSec = Math.max(0, Math.round((now.getTime() - Date.parse(latest)) / 1000));
    return { kind, latest, ageSec, state: ageSec > maxAge[kind] ? "stale" : "ok", maxAgeSec: maxAge[kind] };
  });
}

/** Overall: degraded if any job is failing/stale or core market data is stale. */
export function overallHealth(jobs: JobHealth[], data: DataHealth[]): "ok" | "degraded" | "down" {
  const core = data.filter((d) => d.kind === "markets" || d.kind === "prices");
  if (core.every((d) => d.state === "never")) return "down";
  if (jobs.some((j) => j.state === "failing" || j.state === "stale") || core.some((d) => d.state !== "ok")) return "degraded";
  return "ok";
}
