import "server-only";
import { dataHealth, jobHealth, overallHealth, type Store } from "@edgeboard/core";
import { appNow } from "./clock";

export async function healthReport(store: Store) {
  const now = await appNow(store);
  const [runs, fresh, dead] = await Promise.all([store.lastJobRuns(), store.freshness(), store.listDeadLetters(20)]);
  const jobs = jobHealth(runs, now);
  const data = dataHealth(fresh, now);
  return { status: overallHealth(jobs, data), at: now.toISOString(), jobs, data, deadLetters: dead };
}
