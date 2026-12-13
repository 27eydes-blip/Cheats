import "server-only";
import type { Store } from "@edgeboard/core";
import { env } from "./env";

/**
 * The page's notion of "now". Production: wall clock. Demo: the fixture data
 * is pinned to a fixed date, so we use 20 minutes after the newest stored
 * signal or snapshot, which lets the
 * 15-minute Free delay and "x minutes ago" labels read sensibly offline.
 */
export async function appNow(store: Store): Promise<Date> {
  if (!env.demoMode) return new Date();
  const [latestSignal] = await store.listSignals({ limit: 1 });
  const t = latestSignal ? Date.parse(latestSignal.createdAt) : NaN;
  return Number.isFinite(t) ? new Date(t + 20 * 60_000) : new Date();
}
