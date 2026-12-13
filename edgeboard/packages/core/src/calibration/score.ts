import type { MarketRecord, Signal, SignalType, TradeRecord, WalletStats } from "../types.js";
import { brier } from "./stats.js";


/** Types whose model_prob is a genuine probability estimate, scored with Brier. */
export const BRIER_TYPES: SignalType[] = ["NEWS_LAG", "LONGSHOT_BIAS_NEAR_EXPIRY"];
/** Warnings: recorded, counted, never scored for accuracy. */
export const WARNING_TYPES: SignalType[] = ["BOOK_FRAGILITY", "RESOLUTION_RISK"];

export interface SignalScore {
  outcome: number | null;
  brier: number | null;
  marketBrier: number | null;
  realizedGap: number | null;
  hit: boolean | null;
}

const yesOutcome = (m: MarketRecord): number | null => (m.resolvedOutcomeIndex === null ? null : m.resolvedOutcomeIndex === 0 ? 1 : 0);

/**
 * Score a signal once its market (or, for NEG_RISK_SUM, every leg of its
 * event) has resolved. Returns null when not resolvable yet.
 *
 * realized gap: what the gap turned out to be, signed so positive means the
 * market moved our way. For "up": outcome - market price; for "down":
 * market price - outcome. For NEG_RISK_SUM: payout of the set minus its cost.
 */
export function scoreSignal(s: Signal, market: MarketRecord, eventLegs: MarketRecord[] = []): SignalScore | null {
  if (s.type === "NEG_RISK_SUM") {
    if (!eventLegs.length || eventLegs.some((m) => m.status !== "resolved")) return null;
    const payout = eventLegs.filter((m) => yesOutcome(m) === 1).length;
    const cost = s.marketProb ?? 0;
    const realized = s.direction === "up" ? payout - cost : cost - payout;
    return { outcome: payout, brier: null, marketBrier: null, realizedGap: round(realized), hit: realized > 0 };
  }
  const o = yesOutcome(market);
  if (o === null) return null;
  if (WARNING_TYPES.includes(s.type) || s.direction === "none") return { outcome: o, brier: null, marketBrier: null, realizedGap: null, hit: null };
  const mp = s.marketProb ?? 0.5;
  const realized = s.direction === "up" ? o - mp : mp - o;
  const isBrier = BRIER_TYPES.includes(s.type) && s.modelProb !== null;
  return {
    outcome: o,
    brier: isBrier ? round(brier(s.modelProb!, o)) : null,
    marketBrier: isBrier ? round(brier(mp, o)) : null,
    realizedGap: round(realized),
    hit: realized > 0,
  };
}

const round = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * Behavioural wallet stats from our own stored public trades on resolved
 * markets: net shares per outcome, cost, payout. Keyed by wallet hash only.
 */
export function computeWalletStats(trades: TradeRecord[], resolved: Map<string, MarketRecord>, firstSeen: Map<string, string> = new Map()): WalletStats[] {
  const per = new Map<string, Map<string, { shares: number[]; cost: number }>>();
  const seen = new Map<string, string>();
  for (const t of trades) {
    if (!seen.has(t.walletHash) || t.ts < seen.get(t.walletHash)!) seen.set(t.walletHash, t.ts);
    const m = resolved.get(t.marketId);
    if (!m || m.resolvedOutcomeIndex === null) continue;
    const w = per.get(t.walletHash) ?? new Map();
    const pos = w.get(t.marketId) ?? { shares: m.outcomes.map(() => 0), cost: 0 };
    const sign = t.side === "BUY" ? 1 : -1;
    if (pos.shares[t.outcomeIndex] === undefined) continue;
    pos.shares[t.outcomeIndex] += sign * t.size;
    pos.cost += sign * t.size * t.price;
    w.set(t.marketId, pos);
    per.set(t.walletHash, w);
  }
  const out: WalletStats[] = [];
  for (const [wallet, positions] of per) {
    let pnl = 0;
    let wins = 0;
    for (const [marketId, pos] of positions) {
      const m = resolved.get(marketId)!;
      const payout = pos.shares[m.resolvedOutcomeIndex!] ?? 0;
      const p = payout - pos.cost;
      pnl += p;
      if (p > 0) wins++;
    }
    out.push({
      wallet,
      realizedPnl: Math.round(pnl * 100) / 100,
      winRate: positions.size ? wins / positions.size : 0,
      marketsTraded: positions.size,
      firstSeen: firstSeen.get(wallet) ?? seen.get(wallet) ?? new Date(0).toISOString(),
      notes: null,
    });
  }
  return out;
}

