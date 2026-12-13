import { createServer, type Server } from "node:http";
import { dataHealth, jobHealth, overallHealth, type Store } from "@edgeboard/core";
import type { Logger } from "./log.js";

/** GET /healthz → 200 ok|degraded, 503 down. JSON body, no secrets. Bind to localhost or a private port. */
export function startHealthServer(store: Store, port: number, log: Logger, now: () => Date = () => new Date()): Server {
  const srv = createServer(async (req, res) => {
    if (req.method !== "GET" || (req.url !== "/healthz" && req.url !== "/")) {
      res.writeHead(404).end();
      return;
    }
    try {
      const t = now();
      const jobs = jobHealth(await store.lastJobRuns(), t);
      const data = dataHealth(await store.freshness(), t);
      const status = overallHealth(jobs, data);
      res.writeHead(status === "down" ? 503 : 200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ status, at: t.toISOString(), jobs, data }));
    } catch (e) {
      res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ status: "down", error: "store unavailable" }));
      log.error("health check failed", { error: e instanceof Error ? e.message : String(e) });
    }
  });
  srv.listen(port, () => log.info("health server listening", { port }));
  return srv;
}

/** Optional error reporting. Loaded only when SENTRY_DSN is set; never sends PII (sendDefaultPii false). */
export async function initSentry(dsn: string | undefined, log: Logger): Promise<((e: unknown, ctx?: Record<string, unknown>) => void) | null> {
  if (!dsn) return null;
  const Sentry = await import("@sentry/node");
  Sentry.init({ dsn, sendDefaultPii: false, tracesSampleRate: 0, environment: process.env.NODE_ENV ?? "production" });
  log.info("sentry enabled");
  return (e, ctx) => Sentry.captureException(e, ctx ? { extra: ctx } : undefined);
}
