import {
  enabledSources,
  matchNews,
  parseFeed,
  processEntries,
  type HttpClient,
  type NewsItem,
  type NewsSource,
  type Store,
} from "@edgeboard/core";
import type { Logger } from "../log.js";

export interface NewsDeps {
  http: HttpClient;
  store: Store;
  log: Logger;
  now: () => Date;
  sources?: NewsSource[];
}

/** Fetch all enabled feeds, dedupe, enrich, store. One failing feed never blocks the rest. */
export async function ingestNews(deps: NewsDeps): Promise<Record<string, number>> {
  const now = deps.now();
  const sources = deps.sources ?? enabledSources();
  const batches = [];
  let failed = 0;
  for (const source of sources) {
    try {
      const xml = await deps.http.getText(source.url, 60_000);
      batches.push({ source, entries: parseFeed(xml) });
    } catch (e) {
      failed++;
      deps.log.warn("feed failed", { source: source.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  const existing = await deps.store.newsSince(new Date(now.getTime() - 72 * 3_600_000).toISOString());
  const res = processEntries(batches, existing, now);
  const inserted = await deps.store.upsertNewsItems(res.items);
  return { feeds: sources.length, feedsFailed: failed, entries: batches.reduce((s, b) => s + b.entries.length, 0), inserted, duplicates: res.duplicates, skippedUndated: res.skippedUndated };
}

/** Market id -> matched news items, for NEWS_LAG and FLOW_ANOMALY's "no news" check. */
export async function newsMatchesFor(store: Store, now: Date): Promise<Map<string, NewsItem[]>> {
  const news = await store.newsSince(new Date(now.getTime() - 48 * 3_600_000).toISOString());
  if (!news.length) return new Map();
  const events = new Map((await store.listEvents()).map((e) => [e.id, e.title]));
  const markets = (await store.listMarkets({ status: ["active"] })).map((market) => ({ market, eventTitle: events.get(market.eventId) ?? "" }));
  const byId = new Map(news.map((n) => [n.id, n]));
  const out = new Map<string, NewsItem[]>();
  for (const m of matchNews(markets, news, now)) {
    const n = byId.get(m.newsId);
    if (n) out.set(m.marketId, [...(out.get(m.marketId) ?? []), n]);
  }
  return out;
}
