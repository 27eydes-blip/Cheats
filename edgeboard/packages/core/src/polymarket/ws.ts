import type { BookLevel, OrderBook } from "../types.js";
import { normalizePrice } from "./normalize.js";

/**
 * Pure logic for the CLOB WebSocket market channel: subscribe payload,
 * message parsing, and applying updates to a local book. The socket itself
 * lives in the worker so this stays testable without a network.
 */

export function subscribeMessage(assetIds: string[]): string {
  return JSON.stringify({ assets_ids: assetIds, type: "market" });
}

/** The server expects an application-level ping roughly every 10s. */
export const WS_PING_INTERVAL_MS = 10_000;
export const WS_PING_PAYLOAD = "PING";

export type WsEvent =
  | { kind: "book"; assetId: string; bids: BookLevel[]; asks: BookLevel[]; ts: string }
  | { kind: "price_change"; assetId: string; side: "BUY" | "SELL"; price: number; size: number; ts: string }
  | { kind: "last_trade_price"; assetId: string; price: number; size: number; side: string | null; ts: string }
  | { kind: "ignored"; reason: string };

function toLevels(raw: unknown): BookLevel[] {
  if (!Array.isArray(raw)) return [];
  const out: BookLevel[] = [];
  for (const l of raw) {
    const r = l as { price?: unknown; size?: unknown };
    const price = normalizePrice(Number(r.price));
    const size = Number(r.size);
    if (price !== null && Number.isFinite(size)) out.push({ price, size });
  }
  return out;
}

function tsOf(raw: unknown): string {
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return new Date(n > 1e12 ? n : n * 1000).toISOString();
  return new Date().toISOString();
}

/** Parse one frame (which may be a single object or an array of objects). */
export function parseWsFrame(data: string): WsEvent[] {
  if (data === "PONG" || data === "PING") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return [{ kind: "ignored", reason: "non-json frame" }];
  }
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const out: WsEvent[] = [];
  for (const it of items) {
    const m = it as Record<string, unknown>;
    const type = String(m.event_type ?? m.type ?? "");
    if (type === "book") {
      out.push({
        kind: "book",
        assetId: String(m.asset_id),
        bids: toLevels(m.bids ?? m.buys),
        asks: toLevels(m.asks ?? m.sells),
        ts: tsOf(m.timestamp),
      });
    } else if (type === "price_change") {
      // Newer shape: { price_changes: [{ asset_id, price, size, side }] }; older: { asset_id, changes: [...] }
      const ts = tsOf(m.timestamp);
      const changes: Record<string, unknown>[] = Array.isArray(m.price_changes)
        ? (m.price_changes as Record<string, unknown>[])
        : Array.isArray(m.changes)
          ? (m.changes as Record<string, unknown>[]).map((c) => ({ ...c, asset_id: m.asset_id }))
          : [];
      for (const c of changes) {
        const price = normalizePrice(Number(c.price));
        const size = Number(c.size);
        const side = String(c.side).toUpperCase();
        if (price === null || !Number.isFinite(size) || (side !== "BUY" && side !== "SELL")) continue;
        out.push({ kind: "price_change", assetId: String(c.asset_id), side, price, size, ts });
      }
    } else if (type === "last_trade_price") {
      const price = normalizePrice(Number(m.price));
      if (price === null) continue;
      out.push({
        kind: "last_trade_price",
        assetId: String(m.asset_id),
        price,
        size: Number(m.size) || 0,
        side: m.side ? String(m.side) : null,
        ts: tsOf(m.timestamp),
      });
    } else {
      out.push({ kind: "ignored", reason: `event_type ${type || "unknown"}` });
    }
  }
  return out;
}

/** Apply a WS event to a local book. `size` in price_change is the new total at that level (0 removes it). */
export function applyWsEvent(book: OrderBook, ev: WsEvent): OrderBook {
  if (ev.kind === "book" && ev.assetId === book.tokenId) {
    return {
      ...book,
      ts: ev.ts,
      bids: [...ev.bids].sort((a, b) => b.price - a.price),
      asks: [...ev.asks].sort((a, b) => a.price - b.price),
    };
  }
  if (ev.kind === "price_change" && ev.assetId === book.tokenId) {
    const key = ev.side === "BUY" ? "bids" : "asks";
    const levels = book[key].filter((l) => Math.abs(l.price - ev.price) > 1e-9);
    if (ev.size > 0) levels.push({ price: ev.price, size: ev.size });
    levels.sort((a, b) => (key === "bids" ? b.price - a.price : a.price - b.price));
    return { ...book, ts: ev.ts, [key]: levels };
  }
  return book;
}
