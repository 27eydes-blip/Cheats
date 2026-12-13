import type { MarketRecord, NewsItem } from "../types.js";
import type { NewsSource } from "../sources.js";
import type { FeedEntry } from "./rss.js";
import { cosine, hashEmbedder, type Embedder } from "./embed.js";
import { extractEntities } from "./entities.js";
import { canonicalUrl, jaccardSets, newsId, tokenSet } from "./text.js";

/**
 * Item-level reliability: the source prior, nudged by signals we can check
 * (missing timestamp, empty summary, official domain). It never invents
 * credibility a source doesn't have.
 */
export function scoreReliability(src: NewsSource, e: FeedEntry): number {
  let r = src.reliability;
  if (!e.publishedAt) r -= 0.15;
  if (e.summary.length < 40) r -= 0.05;
  try {
    const host = new URL(e.url).host;
    if (/\.gov(\.[a-z]{2})?$/.test(host) && src.official) r += 0.03;
  } catch {
    r -= 0.2;
  }
  return Math.round(Math.min(1, Math.max(0, r)) * 100) / 100;
}

export interface ProcessResult {
  items: NewsItem[];
  duplicates: number;
  skippedUndated: number;
}

/**
 * Turn raw feed entries into news_items: canonical-URL ids, near-duplicate
 * headline suppression (Jaccard ≥ 0.8 within 48h, keeping the more reliable
 * source), entities, embedding and reliability.
 */
export function processEntries(
  batches: { source: NewsSource; entries: FeedEntry[] }[],
  existing: NewsItem[],
  now: Date,
  embedder: Embedder = hashEmbedder,
  maxAgeHours = 72,
): ProcessResult {
  const seenIds = new Set(existing.map((n) => n.id));
  const kept: NewsItem[] = [];
  let duplicates = 0;
  let skippedUndated = 0;
  const candidates = batches
    .flatMap(({ source, entries }) => entries.map((e) => ({ source, e })))
    .sort((a, b) => b.source.reliability - a.source.reliability);
  const pool = [...existing];
  for (const { source, e } of candidates) {
    if (!e.publishedAt) {
      skippedUndated++;
      continue; // NEWS_LAG needs a timestamp to compare against price history
    }
    const age = (now.getTime() - Date.parse(e.publishedAt)) / 3_600_000;
    if (age > maxAgeHours || age < -1) continue;
    const id = newsId(e.url);
    if (seenIds.has(id)) {
      duplicates++;
      continue;
    }
    const tset = tokenSet(e.title);
    const near = pool.find((p) => Math.abs(Date.parse(p.publishedAt) - Date.parse(e.publishedAt!)) < 48 * 3_600_000 && jaccardSets(tset, tokenSet(p.title)) >= 0.8);
    if (near) {
      duplicates++;
      continue;
    }
    const text = `${e.title}. ${e.summary}`;
    const item: NewsItem = {
      id,
      source: source.name,
      url: canonicalUrl(e.url),
      title: e.title,
      publishedAt: e.publishedAt,
      summary: e.summary,
      embedding: embedder.embed(text),
      entities: extractEntities(`${e.title}. ${e.summary}`),
      reliability: scoreReliability(source, e),
    };
    seenIds.add(id);
    pool.push(item);
    kept.push(item);
  }
  return { items: kept, duplicates, skippedUndated };
}

export interface MatchConfig {
  minCosine: number;
  minSharedEntities: number;
  maxPerMarket: number;
  maxAgeHours: number;
  minReliability: number;
}
export const MATCH_DEFAULTS: MatchConfig = { minCosine: 0.2, minSharedEntities: 1, maxPerMarket: 5, maxAgeHours: 48, minReliability: 0.5 };

export function marketText(m: MarketRecord, eventTitle = ""): string {
  return [m.question, m.groupItemTitle ?? "", eventTitle].join(". ");
}

/** Entities from the market, minus generic words that would match everything. */
export function marketEntities(m: MarketRecord, eventTitle = ""): Set<string> {
  const generic = new Set(["yes", "no", "will", "us", "u.s.", "synthetic", "other"]);
  return new Set(extractEntities(marketText(m, eventTitle).replace(/\[SYNTHETIC\]/g, "")).filter((e) => !generic.has(e)));
}

export interface NewsMatch {
  marketId: string;
  newsId: string;
  score: number;
  cosine: number;
  sharedEntities: string[];
}

/** Score = 0.6·cosine + 0.4·entity overlap; requires both a shared entity and minimum similarity. */
export function matchNews(
  markets: { market: MarketRecord; eventTitle: string }[],
  news: NewsItem[],
  now: Date,
  cfg: MatchConfig = MATCH_DEFAULTS,
  embedder: Embedder = hashEmbedder,
): NewsMatch[] {
  const fresh = news.filter((n) => n.reliability >= cfg.minReliability && now.getTime() - Date.parse(n.publishedAt) <= cfg.maxAgeHours * 3_600_000);
  const out: NewsMatch[] = [];
  for (const { market, eventTitle } of markets) {
    if (market.status !== "active") continue;
    const ents = marketEntities(market, eventTitle);
    if (!ents.size) continue;
    const emb = embedder.embed(marketText(market, eventTitle));
    const scored: NewsMatch[] = [];
    for (const n of fresh) {
      const shared = n.entities.filter((e) => ents.has(e) || [...ents].some((me) => me.length > 3 && (e.includes(me) || me.includes(e)) && Math.min(e.length, me.length) > 3));
      if (shared.length < cfg.minSharedEntities) continue;
      const c = cosine(emb, n.embedding);
      if (c < cfg.minCosine) continue;
      const overlap = shared.length / Math.max(1, ents.size);
      scored.push({ marketId: market.id, newsId: n.id, score: 0.6 * c + 0.4 * Math.min(1, overlap), cosine: c, sharedEntities: [...new Set(shared)] });
    }
    out.push(...scored.sort((a, b) => b.score - a.score).slice(0, cfg.maxPerMarket));
  }
  return out;
}
