import { createHash } from "node:crypto";
import { CLOB_BASE, DATA_BASE, GAMMA_BASE, type CassetteEntry } from "@edgeboard/core";

/**
 * SYNTHETIC fixture world for tests and the offline demo.
 *
 * Every name, market and number here is invented. Shapes follow Polymarket's
 * public Gamma / CLOB / Data API responses (string-encoded arrays, string
 * prices, etc.). Replace or supplement with real recordings via
 * `pnpm worker record-fixtures` (see DECISIONS.md D-002).
 *
 * The world is built so each Phase 2 detector has something to find:
 *  - ev-nominee:   neg-risk, YES asks sum to 0.93          -> NEG_RISK_SUM
 *  - ev-general:   Rivera general bid 0.36 > nominee ask 0.30 -> LOGICAL_INCONSISTENCY
 *  - ev-btc:       >$110k bid above >$100k ask              -> LOGICAL_INCONSISTENCY (ladder)
 *  - ev-fed:       liquid binary + a matching news item     -> NEWS_LAG candidate
 *  - ev-rover:     2 cent bid / 40 cent ask, vague rules    -> BOOK_FRAGILITY, RESOLUTION_RISK
 *  - ev-ordinance: UMA status "disputed"                    -> RESOLUTION_RISK
 *  - ev-final:     cluster of large one-sided buys          -> FLOW_ANOMALY
 */

export const SYNTHETIC_NOW = "2026-12-13T12:00:00.000Z";
const nowSec = Date.parse(SYNTHETIC_NOW) / 1000;

const tok = (s: string) => BigInt(`0x${createHash("sha256").update(s).digest("hex").slice(0, 30)}`).toString();
const cond = (s: string) => `0x${createHash("sha256").update(`cond:${s}`).digest("hex")}`;
const wallet = (s: string) => `0x${createHash("sha256").update(`wallet:${s}`).digest("hex").slice(0, 40)}`;

interface MarketSpec {
  id: string;
  question: string;
  group?: string;
  bid: number;
  ask: number;
  vol: number;
  liq: number;
  description?: string;
  uma?: string;
  bookDepth?: number;
  bookTs?: number;
  closed?: boolean;
  finalYes?: boolean;
}
interface EventSpec {
  id: string;
  slug: string;
  title: string;
  tag: string;
  negRisk: boolean;
  endDate: string;
  markets: MarketSpec[];
  closed?: boolean;
}

const STD_RULES =
  "This market will resolve to \"Yes\" if the stated outcome occurs by the end date listed, 11:59 PM ET. Otherwise, it will resolve to \"No\". The primary resolution source will be official announcements from the responsible authority.";

export const SYNTHETIC_EVENTS: EventSpec[] = [
  {
    id: "9001",
    slug: "synthetic-2028-party-a-nominee",
    title: "[SYNTHETIC] Party A 2028 presidential nominee",
    tag: "Politics",
    negRisk: true,
    endDate: "2028-08-31T00:00:00Z",
    markets: [
      { id: "90011", question: "Will Alex Rivera win the 2028 Party A presidential nomination?", group: "Alex Rivera", bid: 0.28, ask: 0.3, vol: 420000, liq: 180000 },
      { id: "90012", question: "Will Jordan Lee win the 2028 Party A presidential nomination?", group: "Jordan Lee", bid: 0.23, ask: 0.25, vol: 310000, liq: 150000 },
      { id: "90013", question: "Will Sam Ortiz win the 2028 Party A presidential nomination?", group: "Sam Ortiz", bid: 0.16, ask: 0.18, vol: 150000, liq: 90000 },
      { id: "90014", question: "Will Casey Park win the 2028 Party A presidential nomination?", group: "Casey Park", bid: 0.1, ask: 0.11, vol: 90000, liq: 60000 },
      { id: "90015", question: "Will another candidate win the 2028 Party A presidential nomination?", group: "Other", bid: 0.08, ask: 0.09, vol: 40000, liq: 30000 },
    ],
  },
  {
    id: "9002",
    slug: "synthetic-2028-presidential-winner",
    title: "[SYNTHETIC] 2028 presidential election winner",
    tag: "Politics",
    negRisk: true,
    endDate: "2028-11-07T00:00:00Z",
    markets: [
      { id: "90021", question: "Will Alex Rivera win the 2028 presidential election?", group: "Alex Rivera", bid: 0.36, ask: 0.38, vol: 520000, liq: 220000 },
      { id: "90022", question: "Will Jordan Lee win the 2028 presidential election?", group: "Jordan Lee", bid: 0.12, ask: 0.13, vol: 200000, liq: 90000 },
      { id: "90023", question: "Will Morgan Blake win the 2028 presidential election?", group: "Morgan Blake", bid: 0.4, ask: 0.42, vol: 480000, liq: 200000 },
      { id: "90024", question: "Will another candidate win the 2028 presidential election?", group: "Other", bid: 0.08, ask: 0.09, vol: 30000, liq: 20000 },
    ],
  },
  {
    id: "9003",
    slug: "synthetic-btc-above-dec-31",
    title: "[SYNTHETIC] Bitcoin price on December 31",
    tag: "Crypto",
    negRisk: false,
    endDate: "2026-12-31T23:59:00Z",
    markets: [
      { id: "90031", question: "Will Bitcoin be above $100,000 on December 31?", group: "↑ $100,000", bid: 0.52, ask: 0.54, vol: 300000, liq: 120000 },
      { id: "90032", question: "Will Bitcoin be above $110,000 on December 31?", group: "↑ $110,000", bid: 0.56, ask: 0.58, vol: 150000, liq: 70000 },
      { id: "90033", question: "Will Bitcoin be above $120,000 on December 31?", group: "↑ $120,000", bid: 0.19, ask: 0.21, vol: 80000, liq: 40000 },
    ],
  },
  {
    id: "9004",
    slug: "synthetic-central-bank-cut-january",
    title: "[SYNTHETIC] Central bank rate cut in January?",
    tag: "Economy",
    negRisk: false,
    endDate: "2027-01-28T19:00:00Z",
    markets: [
      { id: "90041", question: "Will the Central Bank of Examplia cut rates at its January 2027 meeting?", bid: 0.31, ask: 0.32, vol: 650000, liq: 300000, description: `${STD_RULES} Resolves Yes if the Central Bank of Examplia announces a reduction to its policy rate at the meeting scheduled to conclude January 28, 2027.` },
    ],
  },
  {
    id: "9005",
    slug: "synthetic-rover-zeta-launch",
    title: "[SYNTHETIC] Rover Zeta launch by March 31?",
    tag: "Science",
    negRisk: false,
    endDate: "2027-03-31T23:59:00Z",
    markets: [
      {
        id: "90051",
        question: "Will Rover Zeta launch by March 31?",
        bid: 0.02,
        ask: 0.4,
        vol: 1200,
        liq: 300,
        bookDepth: 0.15,
        bookTs: nowSec - 6 * 3600,
        uma: "proposed",
        description:
          "This market will resolve to \"Yes\" if Rover Zeta launches by March 31. A launch may be considered to have occurred based on credible reporting. Scrubbed or postponed attempts may or may not count at the discretion of the resolver. If the launch is substantially delayed, this market may resolve 50-50.",
      },
    ],
  },
  {
    id: "9006",
    slug: "synthetic-ordinance-12",
    title: "[SYNTHETIC] Will Springfield pass Ordinance 12?",
    tag: "Politics",
    negRisk: false,
    endDate: "2026-12-10T23:59:00Z",
    markets: [
      { id: "90061", question: "Will the Springfield council pass Ordinance 12 by December 10?", bid: 0.55, ask: 0.6, vol: 25000, liq: 8000, uma: "disputed", description: `${STD_RULES} Passage means a majority vote in favour of the ordinance as officially recorded.` },
    ],
  },
  {
    id: "9007",
    slug: "synthetic-league-final",
    title: "[SYNTHETIC] League final winner",
    tag: "Sports",
    negRisk: false,
    endDate: "2026-12-20T23:59:00Z",
    markets: [
      { id: "90071", question: "Will the Harbor Hawks win the league final?", bid: 0.44, ask: 0.45, vol: 900000, liq: 350000 },
    ],
  },
];

/** A few closed, resolved markets so the outcome pipeline has something to score. */
export const SYNTHETIC_CLOSED_EVENTS: EventSpec[] = [
  {
    id: "8001",
    slug: "synthetic-closed-quarterly-gdp",
    title: "[SYNTHETIC] Examplia Q3 GDP above 2%?",
    tag: "Economy",
    negRisk: false,
    closed: true,
    endDate: "2026-11-30T23:59:00Z",
    markets: [{ id: "80011", question: "Will Examplia Q3 GDP growth be above 2%?", bid: 0, ask: 0, vol: 0, liq: 0, closed: true, finalYes: true }],
  },
];

function gammaMarket(m: MarketSpec, ev: EventSpec) {
  const closedPrices = m.finalYes === undefined ? null : m.finalYes ? ["1", "0"] : ["0", "1"];
  const mid = ((m.bid + m.ask) / 2).toFixed(3);
  return {
    id: m.id,
    question: m.question,
    conditionId: cond(m.id),
    slug: `${ev.slug}-${m.id}`,
    description: m.description ?? `${STD_RULES}`,
    resolutionSource: "",
    endDate: ev.endDate,
    outcomes: JSON.stringify(["Yes", "No"]),
    outcomePrices: JSON.stringify(closedPrices ?? [mid, (1 - Number(mid)).toFixed(3)]),
    clobTokenIds: JSON.stringify([tok(`${m.id}:yes`), tok(`${m.id}:no`)]),
    bestBid: m.bid,
    bestAsk: m.ask,
    spread: Number((m.ask - m.bid).toFixed(3)),
    lastTradePrice: Number(mid),
    volume24hr: m.vol,
    volumeNum: m.vol * 12,
    liquidityNum: m.liq,
    active: !m.closed,
    closed: Boolean(m.closed),
    archived: false,
    acceptingOrders: !m.closed,
    enableOrderBook: true,
    negRisk: ev.negRisk,
    groupItemTitle: m.group ?? "",
    umaResolutionStatus: m.uma ?? (m.closed ? "resolved" : null),
    umaResolutionStatuses: JSON.stringify(m.uma === "disputed" ? ["proposed", "disputed"] : m.uma ? [m.uma] : []),
    orderPriceMinTickSize: 0.01,
    orderMinSize: 5,
    // Profile-like noise fields that must be ignored downstream:
    image: "https://example.invalid/img.png",
  };
}

function gammaEvent(ev: EventSpec) {
  return {
    id: ev.id,
    ticker: ev.slug,
    slug: ev.slug,
    title: ev.title,
    description: `${ev.title} (synthetic fixture).`,
    endDate: ev.endDate,
    active: !ev.closed,
    closed: Boolean(ev.closed),
    archived: false,
    negRisk: ev.negRisk,
    volume24hr: ev.markets.reduce((s, m) => s + m.vol, 0),
    liquidity: ev.markets.reduce((s, m) => s + m.liq, 0),
    tags: [{ id: "1", label: ev.tag, slug: ev.tag.toLowerCase() }],
    markets: ev.markets.map((m) => gammaMarket(m, ev)),
  };
}

function book(m: MarketSpec) {
  const depth = m.bookDepth ?? 1;
  const bids = [0, 1, 2, 3, 4]
    .map((i) => ({ price: Math.max(0.001, m.bid - i * 0.01).toFixed(3), size: String(Math.round((2000 + i * 1500) * depth)) }))
    .reverse(); // CLOB lists bids worst->best; our normalizer must re-sort
  const asks = [0, 1, 2, 3, 4]
    .map((i) => ({ price: Math.min(0.999, m.ask + i * 0.01).toFixed(3), size: String(Math.round((1800 + i * 1400) * depth)) }))
    .reverse();
  return {
    market: cond(m.id),
    asset_id: tok(`${m.id}:yes`),
    timestamp: String((m.bookTs ?? nowSec) * 1000),
    hash: createHash("sha1").update(m.id).digest("hex"),
    bids,
    asks,
    min_order_size: "5",
    tick_size: "0.01",
    neg_risk: false,
  };
}

function trades(m: MarketSpec, ev: EventSpec) {
  const yes = tok(`${m.id}:yes`);
  const no = tok(`${m.id}:no`);
  const out: Record<string, unknown>[] = [];
  // Background flow: small, two-sided, spread over 24h.
  for (let i = 0; i < 40; i++) {
    const buy = i % 2 === 0;
    out.push({
      proxyWallet: wallet(`bg${i % 15}`),
      side: buy ? "BUY" : "SELL",
      asset: i % 3 === 0 ? no : yes,
      conditionId: cond(m.id),
      size: 40 + ((i * 37) % 160),
      price: m.bid,
      timestamp: nowSec - 86400 + i * 2000,
      title: m.question,
      slug: `${ev.slug}-${m.id}`,
      outcome: i % 3 === 0 ? "No" : "Yes",
      outcomeIndex: i % 3 === 0 ? 1 : 0,
      transactionHash: `0x${createHash("sha256").update(`${m.id}tx${i}`).digest("hex")}`,
      // Profile fields the Data API returns; EdgeBoard must strip them.
      name: "should-never-be-stored",
      pseudonym: "Should-Never-Be-Stored",
      profileImage: "https://example.invalid/p.png",
    });
  }
  if (m.id === "90071") {
    // A burst: 8 large YES buys from 4 wallets in 20 minutes.
    for (let i = 0; i < 8; i++) {
      out.push({
        proxyWallet: wallet(`burst${i % 4}`),
        side: "BUY",
        asset: yes,
        conditionId: cond(m.id),
        size: 9000 + i * 750,
        price: 0.44 + i * 0.001,
        timestamp: nowSec - 1500 + i * 150,
        outcome: "Yes",
        outcomeIndex: 0,
        transactionHash: `0x${createHash("sha256").update(`${m.id}burst${i}`).digest("hex")}`,
        name: "should-never-be-stored",
      });
    }
  }
  return out.sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
}

/** Synthetic RSS feed for the demo/tests. Served at the BBC world feed URL only inside the cassette. */
export const SYNTHETIC_FEED_URL = "https://feeds.bbci.co.uk/news/world/rss.xml";
export function syntheticFeedXml(): string {
  const item = (title: string, path: string, minutesAgo: number, desc: string) =>
    `<item><title>${title}</title><link>https://news.invalid/${path}</link><pubDate>${new Date(Date.parse(SYNTHETIC_NOW) - minutesAgo * 60_000).toUTCString()}</pubDate><description>${desc}</description></item>`;
  return `<?xml version="1.0"?><rss><channel><title>[SYNTHETIC] Example Wire</title>
${item("[SYNTHETIC] Central Bank of Examplia governor says January rate cut is likely", "cbe-cut", 40, "In a synthetic speech, Governor Dana Holt said the Central Bank of Examplia is likely to cut rates at its January meeting.")}
${item("[SYNTHETIC] Harbor Hawks confirm starting lineup for league final", "hawks-lineup", 300, "The Harbor Hawks named their starting lineup for the league final.")}
${item("[SYNTHETIC] Rover Zeta launch window under review", "rover-zeta", 600, "Engineers are reviewing the Rover Zeta launch window after a test.")}
${item("[SYNTHETIC] Unrelated: festival attendance hits record", "festival", 120, "A cultural festival reported record attendance.")}
</channel></rss>`;
}

/**
 * Deterministic hourly YES-price path for /prices-history: 7 days, a bounded
 * random walk that ends at the market's current mid and stays flat for the
 * last 3 hours (so it never manufactures a "price already moved" story).
 */
export function syntheticHistory(m: MarketSpec): { t: number; p: number }[] {
  const end = Number(((m.bid + m.ask) / 2).toFixed(3));
  let seed = [...m.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32) - 0.5;
  const pts: number[] = [end, end, end];
  let p = end;
  while (pts.length < 168) {
    p = Math.min(0.97, Math.max(0.03, p + rnd() * 0.02));
    pts.push(Number(p.toFixed(3)));
  }
  const nowS = Math.floor(Date.parse(SYNTHETIC_NOW) / 1000);
  return pts.reverse().map((v, i) => ({ t: nowS - (168 - i) * 3600, p: v }));
}

const res = (body: unknown) => ({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Build the cassette the default clients will request during `ingest --once` and outcome checks. */
export function buildSyntheticCassette(): CassetteEntry[] {
  const entries: CassetteEntry[] = [];
  const add = (method: "GET" | "POST", url: string, body: unknown) =>
    entries.push({ request: { method, url }, response: res(body), recordedAt: SYNTHETIC_NOW, origin: "synthetic" });

  add(
    "GET",
    `${GAMMA_BASE}/events?limit=100&offset=0&active=true&closed=false&archived=false&order=volume24hr&ascending=false`,
    SYNTHETIC_EVENTS.map(gammaEvent),
  );
  add(
    "GET",
    `${GAMMA_BASE}/events?limit=100&offset=0&closed=true&archived=false&order=volume24hr&ascending=false`,
    SYNTHETIC_CLOSED_EVENTS.map(gammaEvent),
  );
  entries.push({
    request: { method: "GET", url: SYNTHETIC_FEED_URL },
    response: { status: 200, headers: { "content-type": "application/rss+xml" }, body: syntheticFeedXml() },
    recordedAt: SYNTHETIC_NOW,
    origin: "synthetic",
  });
  for (const ev of SYNTHETIC_EVENTS) {
    for (const m of ev.markets) {
      add("GET", `${CLOB_BASE}/book?token_id=${tok(`${m.id}:yes`)}`, book(m));
      add("GET", `${CLOB_BASE}/prices-history?market=${tok(`${m.id}:yes`)}&interval=1w&fidelity=60`, { history: syntheticHistory(m) });
      add("GET", `${DATA_BASE}/trades?market=${cond(m.id)}&limit=200&offset=0&takerOnly=true`, trades(m, ev));
    }
  }
  return entries;
}

export const syntheticIds = { tok, cond, wallet };
