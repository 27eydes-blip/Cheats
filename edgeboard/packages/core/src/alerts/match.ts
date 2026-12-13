import { DISCLAIMER_SHORT, assertNeutralWording } from "../disclaimer";
import { PLANS } from "../plans";
import type { UserRecord } from "../store/types";
import type { AlertChannel, MarketRecord, Signal } from "../types";

export const ALERT_DEFAULTS = {
  /** Don't alert on signals older than this (e.g. after an outage). */
  maxSignalAgeMin: 60,
};

/** Local hour (0-23) in the user's IANA time zone; falls back to UTC on a bad zone. */
export function localHour(now: Date, tz: string): number {
  try {
    const h = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(now);
    return Number(h) % 24;
  } catch {
    return now.getUTCHours();
  }
}

/** Quiet hours are [start, end) in local time and may wrap midnight (22 → 7). start === end means off. */
export function inQuietHours(u: Pick<UserRecord, "quietStart" | "quietEnd" | "timezone">, now: Date): boolean {
  if (u.quietStart === null || u.quietEnd === null || u.quietStart === u.quietEnd) return false;
  const h = localHour(now, u.timezone);
  return u.quietStart < u.quietEnd ? h >= u.quietStart && h < u.quietEnd : h >= u.quietStart || h < u.quietEnd;
}

export type SkipReason = "status" | "stale" | "type" | "gap" | "confidence" | "watchlist" | "no-channels";

/** Does this signal match the user's preferences? (Plan channel limits are applied separately.) */
export function matchesPrefs(s: Signal, u: UserRecord, watchlist: Set<string>, now: Date): SkipReason | null {
  if (s.status !== "open") return "status";
  if (now.getTime() - Date.parse(s.createdAt) > ALERT_DEFAULTS.maxSignalAgeMin * 60_000) return "stale";
  if (u.alertTypes.length && !u.alertTypes.includes(s.type)) return "type";
  // Warning types carry no gap; the gap threshold only applies when there is one.
  if (s.gap !== null && Math.abs(s.gap) < u.minGap) return "gap";
  if (s.confidence < u.minConfidence) return "confidence";
  if (u.watchlistOnly && !watchlist.has(s.marketId)) return "watchlist";
  return null;
}

export function channelsFor(u: UserRecord): AlertChannel[] {
  const allowed = new Set(PLANS[u.plan].channels);
  return (Object.keys(u.channels) as AlertChannel[]).filter((c) => allowed.has(c) && Boolean(u.channels[c]));
}

export interface AlertMessage {
  subject: string;
  /** Plain text for email / Telegram / Discord. */
  text: string;
  /** ≤ 300 chars for SMS. */
  short: string;
  url: string;
}

const pc = (x: number | null) => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);
const firstSentence = (t: string) => {
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  return (m?.[1] ?? t).slice(0, 220);
};

/**
 * Every alert carries: market, price, our estimate, gap, one line of why,
 * a link, and the disclaimer. Wording is checked against the banned list.
 */
export function formatAlert(s: Signal, m: MarketRecord | null, appUrl: string): AlertMessage {
  const url = `${appUrl.replace(/\/$/, "")}/market/${encodeURIComponent(s.marketId)}`;
  const q = m?.question ?? s.marketId;
  const why = firstSentence(s.rationale);
  const gap = s.gap === null ? "warning, no gap" : `${s.gap > 0 ? "+" : ""}${(s.gap * 100).toFixed(1)} pts`;
  const label = s.type.replace(/_/g, " ").toLowerCase();
  const subject = `[EdgeBoard] ${label}: ${q}`.slice(0, 150);
  const text = [
    `Market: ${q}`,
    `Market price: ${pc(s.marketProb)} · Our estimate: ${pc(s.modelProb)} · Gap: ${gap} · Confidence ${Math.round(s.confidence * 100)}%`,
    `Why: ${why}`,
    `Evidence: ${url}`,
    "",
    DISCLAIMER_SHORT,
  ].join("\n");
  const shortHead = `EdgeBoard ${label}: ${q.slice(0, 80)} mkt ${pc(s.marketProb)} est ${pc(s.modelProb)} (${gap}). ${url}`;
  const short = `${shortHead} Info only, not advice.`.slice(0, 300);
  assertNeutralWording(`${subject}\n${text}\n${short}`);
  return { subject, text, short, url };
}

export interface AlertTask {
  userId: string;
  signalId: string;
  channel: AlertChannel;
  destination: string;
}

export interface PlanAlertsInput {
  signals: Signal[];
  users: UserRecord[];
  watchlists: Map<string, Set<string>>;
  /** keys `${userId}|${signalId}|${channel}` already sent */
  alreadySent: Set<string>;
  /** sent in the last 24h per user */
  sentToday: Map<string, number>;
  now: Date;
}

export interface PlanAlertsResult {
  tasks: AlertTask[];
  skipped: Record<SkipReason | "quiet" | "cap" | "duplicate", number>;
}

/** Pure dispatcher planning: prefs → plan channels → quiet hours → daily cap → dedupe. Highest-confidence signals first. */
export function planAlerts(input: PlanAlertsInput): PlanAlertsResult {
  const skipped: PlanAlertsResult["skipped"] = { status: 0, stale: 0, type: 0, gap: 0, confidence: 0, watchlist: 0, "no-channels": 0, quiet: 0, cap: 0, duplicate: 0 };
  const tasks: AlertTask[] = [];
  const ordered = [...input.signals].sort((a, b) => b.confidence - a.confidence || b.createdAt.localeCompare(a.createdAt));
  for (const u of input.users) {
    const channels = channelsFor(u);
    if (!channels.length) {
      skipped["no-channels"]++;
      continue;
    }
    if (inQuietHours(u, input.now)) {
      skipped.quiet++;
      continue;
    }
    const cap = PLANS[u.plan].dailyAlertCap;
    let used = input.sentToday.get(u.id) ?? 0;
    const wl = input.watchlists.get(u.id) ?? new Set<string>();
    for (const s of ordered) {
      const why = matchesPrefs(s, u, wl, input.now);
      if (why) {
        skipped[why]++;
        continue;
      }
      // The cap counts signals delivered, not channel messages.
      const fresh = channels.filter((c) => !input.alreadySent.has(`${u.id}|${s.id}|${c}`));
      if (!fresh.length) {
        skipped.duplicate++;
        continue;
      }
      if (used >= cap) {
        skipped.cap++;
        continue;
      }
      used++;
      for (const c of fresh) tasks.push({ userId: u.id, signalId: s.id, channel: c, destination: u.channels[c]! });
    }
  }
  return { tasks, skipped };
}
