import type { AlertChannel, Plan, Signal } from "./types";

export interface PlanLimits {
  name: string;
  priceUsdMonthly: number;
  /** Minutes a signal is hidden after creation. */
  delayMinutes: number;
  watchlistLimit: number | null;
  channels: AlertChannel[];
  apiAccess: boolean;
  export: boolean;
  /** Max alerts per user per day, all channels combined. */
  dailyAlertCap: number;
}

export const PLANS: Record<Plan, PlanLimits> = {
  free: { name: "Free", priceUsdMonthly: 0, delayMinutes: 15, watchlistLimit: 3, channels: [], apiAccess: false, export: false, dailyAlertCap: 0 },
  pro: { name: "Pro", priceUsdMonthly: 29, delayMinutes: 0, watchlistLimit: null, channels: ["email", "telegram", "discord"], apiAccess: false, export: false, dailyAlertCap: 50 },
  elite: { name: "Elite", priceUsdMonthly: 99, delayMinutes: 0, watchlistLimit: null, channels: ["email", "telegram", "discord", "sms"], apiAccess: true, export: true, dailyAlertCap: 200 },
};

export function isPlan(x: unknown): x is Plan {
  return x === "free" || x === "pro" || x === "elite";
}

/** Signals a plan may see right now (Free sees only signals older than the delay). */
export function visibleToPlan<T extends Pick<Signal, "createdAt">>(signals: T[], plan: Plan, now: Date): T[] {
  const cutoff = now.getTime() - PLANS[plan].delayMinutes * 60_000;
  return signals.filter((s) => Date.parse(s.createdAt) <= cutoff);
}

export function canAddToWatchlist(plan: Plan, current: number): boolean {
  const lim = PLANS[plan].watchlistLimit;
  return lim === null || current < lim;
}
