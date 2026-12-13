import { describe, expect, it } from "vitest";
import { applyWsEvent, parseWsFrame, subscribeMessage } from "../src/polymarket/ws.js";
import type { OrderBook } from "../src/types.js";

describe("ws market channel", () => {
  it("builds the subscribe message", () => {
    expect(JSON.parse(subscribeMessage(["1", "2"]))).toEqual({ assets_ids: ["1", "2"], type: "market" });
  });

  it("parses book, price_change (both shapes) and last_trade_price", () => {
    const evs = parseWsFrame(
      JSON.stringify([
        { event_type: "book", asset_id: "1", bids: [{ price: "0.4", size: "10" }], asks: [{ price: "0.5", size: "5" }], timestamp: "1765627200000" },
        { event_type: "price_change", market: "0x", price_changes: [{ asset_id: "1", price: "0.45", size: "7", side: "BUY" }], timestamp: "1765627201000" },
        { event_type: "price_change", asset_id: "1", changes: [{ price: "0.5", size: "0", side: "SELL" }], timestamp: "1765627202000" },
        { event_type: "last_trade_price", asset_id: "1", price: "0.45", size: "3", side: "BUY", timestamp: "1765627203000" },
        { event_type: "tick_size_change", asset_id: "1" },
      ]),
    );
    expect(evs.map((e) => e.kind)).toEqual(["book", "price_change", "price_change", "last_trade_price", "ignored"]);
    expect(parseWsFrame("PONG")).toEqual([]);
    expect(parseWsFrame("garbage")[0]!.kind).toBe("ignored");
  });

  it("applies updates to a local book", () => {
    let book: OrderBook = { tokenId: "1", marketId: "m", ts: "", bids: [], asks: [], tickSize: null, minOrderSize: null };
    for (const e of parseWsFrame(
      JSON.stringify([
        { event_type: "book", asset_id: "1", bids: [{ price: "0.4", size: "10" }], asks: [{ price: "0.5", size: "5" }] },
        { event_type: "price_change", price_changes: [{ asset_id: "1", price: "0.45", size: "7", side: "BUY" }] },
        { event_type: "price_change", price_changes: [{ asset_id: "1", price: "0.5", size: "0", side: "SELL" }] },
        { event_type: "price_change", price_changes: [{ asset_id: "2", price: "0.1", size: "9", side: "BUY" }] },
      ]),
    ))
      book = applyWsEvent(book, e);
    expect(book.bids).toEqual([{ price: 0.45, size: 7 }, { price: 0.4, size: 10 }]);
    expect(book.asks).toEqual([]);
  });
});
