import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ClobClient,
  DataClient,
  GammaClient,
  HttpClient,
  MemoryStore,
  cassetteTransport,
  type CassetteEntry,
  type Store,
  type Transport,
} from "@edgeboard/core";
import type { Config } from "./config.js";
import { createLogger, type Logger } from "./log.js";
import { buildSyntheticCassette } from "./fixtures/synthetic.js";

export interface WorkerContext {
  config: Config;
  store: Store;
  http: HttpClient;
  gamma: GammaClient;
  clob: ClobClient;
  data: DataClient;
  log: Logger;
  now: () => Date;
  mode: "live" | "fixture";
}

export function loadCassette(path: string): CassetteEntry[] {
  return JSON.parse(readFileSync(path, "utf8")) as CassetteEntry[];
}

/**
 * Wiring rules:
 *  - DEMO_MODE=1 or FIXTURE_CASSETTE set -> replay HTTP from a cassette (no network).
 *  - DATABASE_URL set (and not demo)      -> Postgres store; else JSON-file MemoryStore.
 */
export async function createContext(config: Config, overrides: Partial<WorkerContext> & { transport?: Transport } = {}): Promise<WorkerContext> {
  const log = overrides.log ?? createLogger(config.LOG_LEVEL, { app: "worker" });
  let transport = overrides.transport;
  let mode: WorkerContext["mode"] = "live";
  if (!transport && (config.DEMO_MODE || config.FIXTURE_CASSETTE)) {
    const entries = config.FIXTURE_CASSETTE ? loadCassette(resolve(config.FIXTURE_CASSETTE)) : buildSyntheticCassette();
    transport = cassetteTransport(entries);
    mode = "fixture";
  } else if (transport) mode = "fixture";

  const http = new HttpClient({
    ...(transport ? { transport } : {}),
    limits: {
      "gamma-api.polymarket.com": { capacity: config.GAMMA_RATE_PER_10S, windowMs: 10_000 },
      "clob.polymarket.com": { capacity: config.CLOB_RATE_PER_10S, windowMs: 10_000 },
      "data-api.polymarket.com": { capacity: config.DATA_RATE_PER_10S, windowMs: 10_000 },
    },
    onEvent: (e) => {
      if (e.type !== "cache_hit") log.warn(`http ${e.type}`, { url: e.url, status: e.status, waitMs: e.waitMs });
    },
  });

  let store = overrides.store;
  if (!store) {
    if (config.DATABASE_URL && !config.DEMO_MODE) {
      const { PgStore } = await import("@edgeboard/core/store/pg");
      store = new PgStore(config.DATABASE_URL);
    } else {
      store = new MemoryStore(resolve(config.DEMO_STORE_FILE));
    }
  }
  return {
    config,
    store,
    http,
    gamma: new GammaClient(http),
    clob: new ClobClient(http),
    data: new DataClient(http),
    log,
    now: overrides.now ?? (() => new Date()),
    mode,
  };
}
