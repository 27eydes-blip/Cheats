import { randomUUID } from "node:crypto";
import type { Store } from "@edgeboard/core";
import type { Logger } from "../log.js";

export interface JobResult {
  ok: boolean;
  counts: Record<string, number>;
  error: string | null;
}

/**
 * Run a job with retries; record every run in job_runs (feeds /status) and
 * push the final failure to the dead-letter table instead of crashing the loop.
 */
export async function runJob(
  name: string,
  store: Store,
  log: Logger,
  fn: () => Promise<Record<string, number>>,
  opts: { retries?: number; backoffMs?: number; sleep?: (ms: number) => Promise<void>; payload?: unknown } = {},
): Promise<JobResult> {
  const retries = opts.retries ?? 2;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const startedAt = new Date().toISOString();
  let lastErr = "";
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const counts = await fn();
      await store.recordJobRun({ job: name, startedAt, finishedAt: new Date().toISOString(), ok: true, counts, error: null });
      log.info("job ok", { job: name, attempt, ...counts });
      return { ok: true, counts, error: null };
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      log.warn("job attempt failed", { job: name, attempt, error: lastErr });
      if (attempt < retries) await sleep((opts.backoffMs ?? 2000) * 2 ** attempt);
    }
  }
  await store.recordJobRun({ job: name, startedAt, finishedAt: new Date().toISOString(), ok: false, counts: {}, error: lastErr });
  await store.pushDeadLetter({ id: randomUUID(), job: name, payload: opts.payload ?? null, error: lastErr, attempts: retries + 1, createdAt: new Date().toISOString() });
  log.error("job failed, dead-lettered", { job: name, error: lastErr });
  return { ok: false, counts: {}, error: lastErr };
}
