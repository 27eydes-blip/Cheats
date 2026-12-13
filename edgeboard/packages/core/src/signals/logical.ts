import type { EventRecord, MarketRecord, SignalDraft } from "../types.js";
import { bookEvidence, cents, finalize, pct, topOfBook, type DetectorContext } from "./common.js";

/**
 * A relation "child ⊆ parent": whenever child resolves YES, parent must too,
 * so P(child) <= P(parent). We only flag *executable* contradictions:
 * someone bids more for the child than the parent is offered at.
 */
export interface Relation {
  childId: string;
  parentId: string;
  kind: "threshold_ladder" | "date_ladder" | "nomination_general" | "curated";
  explanation: string;
  /** Known edge cases that could make the relation not hold. */
  caveat: string | null;
}

export interface LogicalConfig {
  minGap: number;
  curated: { childId: string; parentId: string; explanation: string }[];
}
export const LOGICAL_DEFAULTS: LogicalConfig = { minGap: 0.02, curated: [] };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "above $110,000" -> {dir:"above", value:110000, template:"... above # ..."} */
export function parseThreshold(q: string): { dir: "above" | "below"; value: number; template: string } | null {
  const re = /\b(above|over|more than|greater than|at least|exceed|below|under|less than|fewer than)\s+\$?([\d,]+(?:\.\d+)?)\s*([kmb]|million|billion|thousand)?\b/i;
  const m = re.exec(q);
  if (!m) return null;
  const word = m[1]!.toLowerCase();
  let value = Number(m[2]!.replace(/,/g, ""));
  const unit = (m[3] ?? "").toLowerCase();
  if (unit === "k" || unit === "thousand") value *= 1e3;
  if (unit === "m" || unit === "million") value *= 1e6;
  if (unit === "b" || unit === "billion") value *= 1e9;
  if (!Number.isFinite(value)) return null;
  const dir = /below|under|less|fewer/.test(word) ? "below" : "above";
  const template = q.replace(m[0], `${dir} #`).toLowerCase().trim();
  return { dir, value, template };
}

/** "by March 31" / "by June 30, 2027" / "by end of 2026" -> {deadline, template} */
export function parseDeadline(q: string, fallbackYear: number): { deadline: number; template: string } | null {
  const md = new RegExp(`\\b(?:by|before)\\s+(${MONTHS.join("|")})(?:\\s+(\\d{1,2}))?(?:,?\\s+(\\d{4}))?`, "i").exec(q);
  if (md) {
    const month = MONTHS.indexOf(md[1]!.toLowerCase());
    const year = md[3] ? Number(md[3]) : fallbackYear;
    const day = md[2] ? Number(md[2]) : new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return { deadline: Date.UTC(year, month, day), template: q.replace(md[0], "by #").toLowerCase().trim() };
  }
  const ey = /\b(?:by|before)\s+(?:the\s+)?end\s+of\s+(\d{4})/i.exec(q);
  if (ey) return { deadline: Date.UTC(Number(ey[1]), 11, 31), template: q.replace(ey[0], "by #").toLowerCase().trim() };
  return null;
}

const NOMINATION_RE = /^will (.+?) win the (\d{4}) (.+?)(?:presidential )?nomination\??$/i;
const GENERAL_RE = /^will (.+?) win the (\d{4}) (?:us |u\.s\. )?(?:presidential|general) election\??$/i;

/** Build every relation we can infer from market questions, plus curated ones. */
export function inferRelations(events: EventRecord[], markets: MarketRecord[], cfg: LogicalConfig = LOGICAL_DEFAULTS): Relation[] {
  const rels: Relation[] = [];
  const active = markets.filter((m) => m.status === "active");
  const byEvent = new Map<string, MarketRecord[]>();
  for (const m of active) byEvent.set(m.eventId, [...(byEvent.get(m.eventId) ?? []), m]);
  const evById = new Map(events.map((e) => [e.id, e]));

  for (const [eventId, ms] of byEvent) {
    // Threshold ladders: same template, different numbers.
    const th = new Map<string, { m: MarketRecord; dir: "above" | "below"; value: number }[]>();
    for (const m of ms) {
      const p = parseThreshold(m.question);
      if (p) th.set(`${p.dir}|${p.template}`, [...(th.get(`${p.dir}|${p.template}`) ?? []), { m, dir: p.dir, value: p.value }]);
    }
    for (const group of th.values()) {
      const sorted = [...group].sort((a, b) => a.value - b.value);
      for (let i = 0; i + 1 < sorted.length; i++) {
        const lo = sorted[i]!;
        const hi = sorted[i + 1]!;
        if (lo.value === hi.value) continue;
        // above: P(>hi) <= P(>lo) so child=hi; below: P(<lo) <= P(<hi) so child=lo
        const [child, parent] = lo.dir === "above" ? [hi, lo] : [lo, hi];
        rels.push({
          childId: child.m.id,
          parentId: parent.m.id,
          kind: "threshold_ladder",
          explanation: `"${child.m.question}" can only resolve YES if "${parent.m.question}" also does, so it can't be more likely.`,
          caveat: null,
        });
      }
    }
    // Date ladders: "by March" implies "by June".
    const fallbackYear = new Date(evById.get(eventId)?.endDate ?? Date.now()).getUTCFullYear();
    const dl = new Map<string, { m: MarketRecord; deadline: number }[]>();
    for (const m of ms) {
      const p = parseDeadline(m.question, fallbackYear);
      if (p) dl.set(p.template, [...(dl.get(p.template) ?? []), { m, deadline: p.deadline }]);
    }
    for (const group of dl.values()) {
      const sorted = [...group].sort((a, b) => a.deadline - b.deadline);
      for (let i = 0; i + 1 < sorted.length; i++) {
        const early = sorted[i]!;
        const late = sorted[i + 1]!;
        if (early.deadline === late.deadline) continue;
        rels.push({
          childId: early.m.id,
          parentId: late.m.id,
          kind: "date_ladder",
          explanation: `If "${early.m.question}" resolves YES, the later deadline in "${late.m.question}" is met too, so the earlier one can't be more likely.`,
          caveat: "Check that both markets use the same definition of the event; differing rules can break this.",
        });
      }
    }
  }

  // Nomination (parent) vs general election (child) for the same person and year, across events.
  const noms = new Map<string, MarketRecord>();
  for (const m of active) {
    const r = NOMINATION_RE.exec(m.question.trim());
    if (r) noms.set(`${r[1]!.toLowerCase()}|${r[2]}`, m);
  }
  for (const m of active) {
    const r = GENERAL_RE.exec(m.question.trim());
    if (!r) continue;
    const parent = noms.get(`${r[1]!.toLowerCase()}|${r[2]}`);
    if (!parent) continue;
    rels.push({
      childId: m.id,
      parentId: parent.id,
      kind: "nomination_general",
      explanation: `Winning the ${r[2]} general election as a party candidate requires winning that party's nomination first, so "${m.question}" shouldn't trade above "${parent.question}".`,
      caveat: "Edge case: a candidate could win without that nomination (independent run, another party's ticket, or the nominee being replaced). Read both markets' rules.",
    });
  }

  for (const c of cfg.curated) rels.push({ ...c, kind: "curated", caveat: null });
  return rels;
}

export function detectLogicalInconsistencies(events: EventRecord[], ctx: DetectorContext, cfg: LogicalConfig = LOGICAL_DEFAULTS): SignalDraft[] {
  const byId = new Map(ctx.markets.map((m) => [m.id, m]));
  const out: SignalDraft[] = [];
  for (const rel of inferRelations(events, ctx.markets, cfg)) {
    const child = byId.get(rel.childId);
    const parent = byId.get(rel.parentId);
    if (!child || !parent) continue;
    const c = topOfBook(child, ctx.books.get(child.id));
    const p = topOfBook(parent, ctx.books.get(parent.id));
    if (c.bid === null || p.ask === null) continue;
    const violation = c.bid - p.ask;
    if (violation < cfg.minGap) continue;
    out.push(
      finalize({
        type: "LOGICAL_INCONSISTENCY",
        marketId: child.id,
        eventId: child.eventId,
        marketProb: c.bid,
        modelProb: p.ask,
        gap: -violation,
        direction: "down",
        confidence: rel.caveat ? 0.55 : 0.75,
        rationale:
          `"${child.question}" is bid at ${cents(c.bid)}, above the ${cents(p.ask)} ask on "${parent.question}". ` +
          `${rel.explanation} The executable prices contradict each other by ${pct(violation)}.` +
          (rel.caveat ? ` ${rel.caveat}` : ""),
        evidence: [
          bookEvidence(child, `Best bid: ${child.question}`, c.bid),
          bookEvidence(parent, `Best ask: ${parent.question}`, p.ask),
          { kind: "rule_text", label: "Rules of the higher-priced market", url: `https://gamma-api.polymarket.com/markets/${child.id}`, ref: child.id },
          { kind: "rule_text", label: "Rules of the related market", url: `https://gamma-api.polymarket.com/markets/${parent.id}`, ref: parent.id },
        ],
        dedupeKey: `LOGICAL_INCONSISTENCY:${child.id}:${parent.id}`,
        meta: { relation: rel.kind, parentId: parent.id, childBid: c.bid, parentAsk: p.ask },
      }),
    );
  }
  return out;
}
