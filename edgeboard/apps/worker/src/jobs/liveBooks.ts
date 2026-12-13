import WebSocket from "ws";
import {
  WS_MARKET_URL,
  WS_PING_INTERVAL_MS,
  WS_PING_PAYLOAD,
  applyWsEvent,
  parseWsFrame,
  subscribeMessage,
  toBookSnapshot,
  type MarketRecord,
  type OrderBook,
  type Store,
} from "@edgeboard/core";
import type { Logger } from "../log.js";

/**
 * Live order books for watched markets over the public CLOB market channel.
 * Read-only: subscribes to public book updates, never sends orders.
 * Books are flushed to book_snapshots every `flushMs`. Reconnects with backoff.
 */
export function startLiveBooks(opts: { store: Store; log: Logger; markets: MarketRecord[]; flushMs?: number; url?: string }): { stop: () => void } {
  const books = new Map<string, OrderBook>();
  const marketByToken = new Map<string, MarketRecord>();
  for (const m of opts.markets) {
    const t = m.tokenIds[0];
    if (!t) continue;
    marketByToken.set(t, m);
    books.set(t, { tokenId: t, marketId: m.id, ts: new Date().toISOString(), bids: [], asks: [], tickSize: null, minOrderSize: null });
  }
  let ws: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let ping: NodeJS.Timeout | null = null;
  const dirty = new Set<string>();

  const connect = () => {
    if (stopped || marketByToken.size === 0) return;
    ws = new WebSocket(opts.url ?? WS_MARKET_URL);
    ws.on("open", () => {
      attempt = 0;
      ws?.send(subscribeMessage([...marketByToken.keys()]));
      ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send(WS_PING_PAYLOAD), WS_PING_INTERVAL_MS);
      opts.log.info("ws connected", { assets: marketByToken.size });
    });
    ws.on("message", (data) => {
      for (const ev of parseWsFrame(data.toString())) {
        if (ev.kind !== "book" && ev.kind !== "price_change") continue;
        const b = books.get(ev.assetId);
        if (!b) continue;
        books.set(ev.assetId, applyWsEvent(b, ev));
        dirty.add(ev.assetId);
      }
    });
    ws.on("close", () => {
      if (ping) clearInterval(ping);
      if (stopped) return;
      const wait = Math.min(60_000, 1000 * 2 ** attempt++);
      opts.log.warn("ws closed, reconnecting", { waitMs: wait });
      setTimeout(connect, wait);
    });
    ws.on("error", (e) => opts.log.warn("ws error", { error: e.message }));
  };

  const flush = setInterval(async () => {
    if (!dirty.size) return;
    const snaps = [...dirty].map((t) => toBookSnapshot(books.get(t)!)).filter((s) => s.bids.length || s.asks.length);
    dirty.clear();
    try {
      await opts.store.insertBookSnapshots(snaps.map((s) => ({ ...s, ts: new Date().toISOString() })));
    } catch (e) {
      opts.log.warn("ws flush failed", { error: e instanceof Error ? e.message : String(e) });
    }
  }, opts.flushMs ?? 15_000);

  connect();
  return {
    stop: () => {
      stopped = true;
      clearInterval(flush);
      if (ping) clearInterval(ping);
      ws?.close();
    },
  };
}
