import type { MarketRecord, SignalDraft, TradeRecord, WalletStats } from "../types.js";
import { yesDirection } from "../polymarket/normalize.js";
import { DATA_BASE } from "../polymarket/clients.js";
import { finalize, marketEvidence, usd, type DetectorContext } from "./common.js";
import { joinList } from "./bookFragility.js";

export interface FlowConfig {
  recentMinutes: number;
  baselineHours: number;
  largeTradeUsd: number;
  largeTradeMultiple: number;
  clusterMinutes: number;
  clusterMinTrades: number;
  clusterMinWallets: number;
  clusterMinUsd: number;
  spikeMultiple: number;
  spikeMinUsd: number;
  strongWinRate: number;
  strongMinMarkets: number;
  strongMinUsd: number;
}
export const FLOW_DEFAULTS: FlowConfig = {
  recentMinutes: 60,
  baselineHours: 24,
  largeTradeUsd: 5000,
  largeTradeMultiple: 10,
  clusterMinutes: 30,
  clusterMinTrades: 5,
  clusterMinWallets: 3,
  clusterMinUsd: 10_000,
  spikeMultiple: 5,
  spikeMinUsd: 5000,
  strongWinRate: 0.65,
  strongMinMarkets: 20,
  strongMinUsd: 5000,
};

export interface FlowInput {
  market: MarketRecord;
  trades: TradeRecord[];
  walletStats: Map<string, WalletStats>;
  /** Whether any stored news item matched this market in the last few hours. */
  recentNewsCount: number;
}

const notional = (t: TradeRecord) => t.size * t.price;
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

/**
 * FLOW_ANOMALY describes unusual trading behaviour. It never speculates
 * about who traded or why.
 */
export function detectFlowAnomaly(input: FlowInput, ctx: Pick<DetectorContext, "now">, cfg: FlowConfig = FLOW_DEFAULTS): SignalDraft[] {
  const m = input.market;
  if (m.status !== "active") return [];
  const now = ctx.now.getTime();
  const recentFrom = now - cfg.recentMinutes * 60_000;
  const baseFrom = recentFrom - cfg.baselineHours * 3_600_000;
  const recent = input.trades.filter((t) => Date.parse(t.ts) >= recentFrom && Date.parse(t.ts) <= now);
  const baseline = input.trades.filter((t) => Date.parse(t.ts) >= baseFrom && Date.parse(t.ts) < recentFrom);
  if (!recent.length) return [];

  const patterns: string[] = [];
  const recentUsd = recent.reduce((s, t) => s + notional(t), 0);
  const netYes = recent.reduce((s, t) => s + yesDirection(t) * notional(t), 0);
  const oneSided = recentUsd > 0 ? Math.abs(netYes) / recentUsd : 0;
  const dirWord = netYes >= 0 ? "YES" : "NO";

  // 1. Large single trades vs this market's own baseline.
  const baseMedian = median(baseline.map(notional));
  const largeThreshold = Math.max(cfg.largeTradeUsd, baseMedian * cfg.largeTradeMultiple);
  const large = recent.filter((t) => notional(t) >= largeThreshold);
  if (large.length) {
    const biggest = Math.max(...large.map(notional));
    patterns.push(`${large.length} trade${large.length > 1 ? "s" : ""} of at least ${usd(largeThreshold)} (largest ${usd(biggest)})`);
  }

  // 2. Clusters: many same-direction trades from several wallets in a short window.
  const sorted = [...recent].sort((a, b) => a.ts.localeCompare(b.ts));
  let bestCluster: { n: number; wallets: number; usd: number; dir: number } | null = null;
  for (let i = 0; i < sorted.length; i++) {
    const start = Date.parse(sorted[i]!.ts);
    const dir = yesDirection(sorted[i]!);
    const win = sorted.filter((t) => Date.parse(t.ts) >= start && Date.parse(t.ts) <= start + cfg.clusterMinutes * 60_000 && yesDirection(t) === dir);
    const wallets = new Set(win.map((t) => t.walletHash)).size;
    const u = win.reduce((s, t) => s + notional(t), 0);
    if (win.length >= cfg.clusterMinTrades && wallets >= cfg.clusterMinWallets && u >= cfg.clusterMinUsd && (!bestCluster || u > bestCluster.usd)) {
      bestCluster = { n: win.length, wallets, usd: u, dir };
    }
  }
  if (bestCluster) {
    patterns.push(`${bestCluster.n} ${bestCluster.dir > 0 ? "YES" : "NO"}-side trades from ${bestCluster.wallets} wallets within ${cfg.clusterMinutes} minutes (${usd(bestCluster.usd)})`);
  }

  // 3. Volume spike with no matched news.
  const baseHourly = baseline.reduce((s, t) => s + notional(t), 0) / cfg.baselineHours;
  const recentHourly = recentUsd / (cfg.recentMinutes / 60);
  const spike = recentHourly >= cfg.spikeMinUsd && recentHourly >= cfg.spikeMultiple * Math.max(baseHourly, 1);
  if (spike) {
    patterns.push(
      `volume of ${usd(recentHourly)}/hour against a ${cfg.baselineHours}h average of ${usd(baseHourly)}/hour` +
        (input.recentNewsCount === 0 ? ", with no matching story in our news sources" : ""),
    );
  }

  // 4. One-sided flow from wallets with a strong public track record.
  const strongWallets = new Set(
    [...new Set(recent.map((t) => t.walletHash))].filter((w) => {
      const s = input.walletStats.get(w);
      return s !== undefined && s.winRate >= cfg.strongWinRate && s.marketsTraded >= cfg.strongMinMarkets;
    }),
  );
  if (strongWallets.size >= 2) {
    const strongTrades = recent.filter((t) => strongWallets.has(t.walletHash));
    const sUsd = strongTrades.reduce((s, t) => s + notional(t), 0);
    const sNet = strongTrades.reduce((s, t) => s + yesDirection(t) * notional(t), 0);
    if (sUsd >= cfg.strongMinUsd && Math.abs(sNet) / sUsd >= 0.8) {
      const avgWin = [...strongWallets].reduce((s, w) => s + (input.walletStats.get(w)?.winRate ?? 0), 0) / strongWallets.size;
      patterns.push(
        `${strongWallets.size} wallets whose resolved positions won ${Math.round(avgWin * 100)}% of the time on average put ${usd(sUsd)} on the ${sNet >= 0 ? "YES" : "NO"} side`,
      );
    }
  }

  if (!patterns.length) return [];
  const mid = m.bestBid !== null && m.bestAsk !== null ? (m.bestBid + m.bestAsk) / 2 : m.yesPrice;
  return [
    finalize({
      type: "FLOW_ANOMALY",
      marketId: m.id,
      eventId: m.eventId,
      marketProb: mid,
      modelProb: null,
      gap: null,
      direction: oneSided >= 0.6 ? (netYes >= 0 ? "up" : "down") : "none",
      confidence: Math.min(0.9, 0.35 + 0.15 * patterns.length),
      rationale:
        `Unusual trading in "${m.question}" over the last ${cfg.recentMinutes} minutes: ${joinList(patterns)}. ` +
        `${Math.round(oneSided * 100)}% of that flow was net ${dirWord}. ` +
        "This describes trading behaviour only. Large or clustered trades have many ordinary explanations, and flow like this is often wrong about the outcome.",
      evidence: [
        { kind: "wallet_behavior", label: "Public trade feed for this market", url: `${DATA_BASE}/trades?market=${m.conditionId}&limit=100`, ref: m.id },
        marketEvidence(m, "Market page (price chart)", mid ?? "n/a"),
      ],
      dedupeKey: `FLOW_ANOMALY:${m.id}:${netYes >= 0 ? "yes" : "no"}`,
      meta: { recentUsd, netYes, oneSided, patterns, recentTrades: recent.length, strongWallets: strongWallets.size },
    }),
  ];
}
