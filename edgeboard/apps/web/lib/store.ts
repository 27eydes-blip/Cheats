import "server-only";
import { resolve } from "node:path";
import { MemoryStore, type Store } from "@edgeboard/core";
import { env } from "./env";

let pg: Store | null = null;

/**
 * Production: one pooled Postgres connection per server process.
 * Demo: a fresh MemoryStore read from the worker's JSON file on each call,
 * so `pnpm worker seed` shows up without restarting the web server.
 */
export async function getStore(): Promise<Store> {
  if (!env.demoMode) {
    if (!pg) {
      const { PgStore } = await import("@edgeboard/core/store/pg");
      pg = new PgStore(env.databaseUrl, { max: 5 });
    }
    return pg;
  }
  return new MemoryStore(resolve(/*turbopackIgnore: true*/ process.cwd(), env.demoStoreFile));
}

/** Persist demo-mode writes (no-op for Postgres). */
export function persist(store: Store): void {
  if (store instanceof MemoryStore) store.flush();
}
