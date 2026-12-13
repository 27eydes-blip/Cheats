import type { MarketRecord, SignalDraft } from "../types.js";
import { finalize, marketEvidence, rulesEvidence } from "./common.js";
import { joinList } from "./bookFragility.js";

export interface RuleFlag {
  id: string;
  severity: 1 | 2 | 3;
  /** Plain-English explanation shown to users. */
  explain: string;
  /** The exact rule text that triggered the flag. */
  quote: string;
}

const PATTERNS: { id: string; re: RegExp; severity: 1 | 2 | 3; explain: string }[] = [
  { id: "fifty_fifty", re: /\b50[-\s/]?50\b|fifty[- ]fifty/i, severity: 3, explain: "the market can resolve 50-50, paying 50¢ to both sides" },
  { id: "discretion", re: /\b(at the|sole|its|their) discretion\b/i, severity: 3, explain: "part of the outcome is left to the resolver's judgement" },
  { id: "credible_reporting", re: /credible reporting|consensus of credible|reputable (news|media|sources)/i, severity: 2, explain: "it resolves on \"credible reporting\" rather than one named official source" },
  { id: "may_or_may_not", re: /\bmay or may not\b/i, severity: 2, explain: "the rules say some cases \"may or may not\" count" },
  { id: "vague_qualifier", re: /\b(substantially|significantly|materially|essentially|effectively)\b/i, severity: 1, explain: "it uses a vague qualifier that two people could read differently" },
  { id: "not_limited", re: /including but not limited to/i, severity: 1, explain: "an open-ended list (\"including but not limited to\") leaves room for argument" },
  { id: "postpone", re: /\b(postpone|postponed|delay|delayed|cancel|cancelled|canceled|scrubbed|rescheduled)\b/i, severity: 1, explain: "the rules mention postponement or cancellation, so check what happens in that case" },
];

const TZ_RE = /\b(ET|EST|EDT|UTC|GMT|PT|PST|PDT|CT|CST|CDT)\b/;
const TIME_RE = /\b\d{1,2}(:\d{2})?\s*(am|pm)\b|\b\d{1,2}:\d{2}\b/i;

export function scanRules(rules: string): RuleFlag[] {
  const flags: RuleFlag[] = [];
  if (!rules.trim()) return [{ id: "no_rules", severity: 3, explain: "no resolution rules were published", quote: "" }];
  const sentences = rules.split(/(?<=[.!?])\s+/);
  for (const p of PATTERNS) {
    const s = sentences.find((x) => p.re.test(x));
    if (s) flags.push({ id: p.id, severity: p.severity, explain: p.explain, quote: s.trim().slice(0, 240) });
  }
  if (TIME_RE.test(rules) && !TZ_RE.test(rules)) {
    flags.push({ id: "no_timezone", severity: 1, explain: "a deadline time is given without a time zone", quote: (TIME_RE.exec(rules)?.[0] ?? "").trim() });
  }
  if (!/https?:\/\/|source|official|announce/i.test(rules)) {
    flags.push({ id: "no_source", severity: 2, explain: "no resolution source is named", quote: "" });
  }
  return flags;
}

export interface ResolutionRiskInput {
  market: MarketRecord;
  /** Raw UMA status history, oldest first, if available. */
  umaHistory?: string[];
  /** Resolved or closed markets with a past dispute, for similarity search. */
  disputedHistory: MarketRecord[];
}

function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/\d+/g, "#")
      .split(/[^a-z#]+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}
const STOP = new Set(["will", "the", "and", "for", "with", "this", "that", "from", "by", "before", "after", "win", "market"]);

export function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function detectResolutionRisk(input: ResolutionRiskInput, minScore = 3): SignalDraft[] {
  const m = input.market;
  if (m.status === "resolved") return [];
  const flags = scanRules(m.resolutionRules || m.description);
  const uma = (m.umaStatus ?? "").toLowerCase();
  const history = (input.umaHistory ?? []).map((s) => s.toLowerCase());
  const notes: string[] = [];
  let score = flags.reduce((s, f) => s + f.severity, 0);

  if (uma === "disputed" || history.includes("disputed")) {
    notes.push("the proposed resolution has been disputed, so the outcome goes to an UMA token-holder vote, which can take several days and may differ from the proposal");
    score += 5;
  } else if (uma === "proposed") {
    notes.push("a resolution has been proposed and is in its challenge window; it isn't final until that window closes");
    score += 3;
  }

  const myTokens = tokens(m.question);
  const similar = input.disputedHistory
    .filter((h) => h.id !== m.id)
    .map((h) => ({ h, sim: jaccard(myTokens, tokens(h.question)) }))
    .filter((x) => x.sim >= 0.5)
    .sort((a, b) => b.sim - a.sim)
    .slice(0, 3);
  if (similar.length) {
    notes.push(`${similar.length} similar past market${similar.length > 1 ? "s were" : " was"} disputed at resolution`);
    score += 1;
  }
  if (score < minScore) return [];

  const ruleBits = flags.map((f) => f.explain);
  const sentences: string[] = [];
  if (notes.length) sentences.push(`Resolution status: ${joinList(notes)}.`);
  if (ruleBits.length) sentences.push(`Rule wording: ${joinList(ruleBits)}.`);
  return [
    finalize({
      type: "RESOLUTION_RISK",
      marketId: m.id,
      eventId: m.eventId,
      marketProb: m.yesPrice,
      modelProb: null,
      gap: null,
      direction: "none",
      confidence: Math.min(1, 0.3 + score * 0.07),
      rationale: `"${m.question}" carries resolution risk. ${sentences.join(" ")} The price may reflect the event itself, the rules, or both.`,
      evidence: [
        rulesEvidence(m, "Full resolution rules (API)"),
        marketEvidence(m, "Market page (rules and UMA status)", m.umaStatus ?? "none"),
        ...flags.filter((f) => f.quote).map((f) => rulesEvidence(m, `Quoted rule: ${f.id.replace(/_/g, " ")}`, f.quote)),
        ...similar.map((s) => ({ kind: "historical" as const, label: `Similar disputed market: ${s.h.question}`, url: marketEvidence(s.h, "").url, ref: s.h.id })),
      ],
      dedupeKey: `RESOLUTION_RISK:${m.id}:${uma || "none"}`,
      meta: { flags: flags.map((f) => f.id), uma: m.umaStatus, score, similarDisputed: similar.map((s) => s.h.id) },
    }),
  ];
}
