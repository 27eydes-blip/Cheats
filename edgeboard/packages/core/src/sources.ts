/**
 * News sources. Edit this list to add or remove feeds; no code changes needed.
 *
 * `reliability` is our prior for the source (0..1): official primary sources
 * high, wire services high, aggregators lower. It is shown next to every news
 * citation and passed to the LLM, which is told to weigh it.
 *
 * Only public RSS/Atom feeds. Respect each publisher's terms; we store the
 * headline, link, timestamp and the feed's own short summary, never full articles.
 */
export interface NewsSource {
  id: string;
  name: string;
  url: string;
  kind: "rss" | "atom";
  reliability: number;
  /** Polymarket categories this source is most relevant to (for ranking only). */
  categories: string[];
  official: boolean;
  enabled: boolean;
}

export const NEWS_SOURCES: NewsSource[] = [
  { id: "fed-press", name: "Federal Reserve press releases", url: "https://www.federalreserve.gov/feeds/press_all.xml", kind: "rss", reliability: 0.95, categories: ["Economy"], official: true, enabled: true },
  { id: "bls-releases", name: "U.S. Bureau of Labor Statistics", url: "https://www.bls.gov/feed/bls_latest.rss", kind: "rss", reliability: 0.95, categories: ["Economy"], official: true, enabled: true },
  { id: "sec-press", name: "SEC press releases", url: "https://www.sec.gov/news/pressreleases.rss", kind: "rss", reliability: 0.9, categories: ["Crypto", "Business"], official: true, enabled: true },
  { id: "whitehouse", name: "White House briefing room", url: "https://www.whitehouse.gov/briefing-room/feed/", kind: "rss", reliability: 0.85, categories: ["Politics"], official: true, enabled: true },
  { id: "bbc-world", name: "BBC News - World", url: "https://feeds.bbci.co.uk/news/world/rss.xml", kind: "rss", reliability: 0.8, categories: ["Politics", "World"], official: false, enabled: true },
  { id: "bbc-business", name: "BBC News - Business", url: "https://feeds.bbci.co.uk/news/business/rss.xml", kind: "rss", reliability: 0.8, categories: ["Economy", "Business"], official: false, enabled: true },
  { id: "npr-politics", name: "NPR Politics", url: "https://feeds.npr.org/1014/rss.xml", kind: "rss", reliability: 0.8, categories: ["Politics"], official: false, enabled: true },
  { id: "espn-top", name: "ESPN top headlines", url: "https://www.espn.com/espn/rss/news", kind: "rss", reliability: 0.7, categories: ["Sports"], official: false, enabled: true },
  { id: "coindesk", name: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/", kind: "rss", reliability: 0.65, categories: ["Crypto"], official: false, enabled: true },
];

export function enabledSources(list: NewsSource[] = NEWS_SOURCES): NewsSource[] {
  return list.filter((s) => s.enabled);
}
