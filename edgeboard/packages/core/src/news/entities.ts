import { STOPWORDS } from "./text.js";

const LEADING_STOP = new Set(["The", "A", "An", "Will", "Would", "Could", "Should", "Is", "Are", "In", "On", "At", "By", "For", "After", "Before", "How", "Why", "What", "When", "Who", "As", "If", "But", "And"]);
const MONTHS = /^(January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/;

/**
 * Heuristic named-entity extraction: runs of capitalised words (allowing
 * "of"/"the"/"&" inside), acronyms, tickers and $-amounts. Lowercased for matching.
 * Deliberately simple and deterministic; entities only gate candidate matches,
 * the LLM does the actual reading.
 */
export function extractEntities(text: string): string[] {
  const out = new Set<string>();
  const tokens = text.replace(/[“”"’]/g, " ").split(/\s+/);
  let run: string[] = [];
  const flush = () => {
    while (run.length && (LEADING_STOP.has(run[0]!) || /^(of|the|and|&)$/i.test(run[0]!))) run.shift();
    while (run.length && /^(of|the|and|&)$/i.test(run[run.length - 1]!)) run.pop();
    const phrase = run.join(" ");
    if (phrase && !MONTHS.test(phrase) && !(run.length === 1 && STOPWORDS.has(phrase.toLowerCase()))) out.add(phrase.toLowerCase());
    run = [];
  };
  for (const raw of tokens) {
    const t = raw.replace(/^[^\w$]+|[^\w%]+$/g, "");
    if (!t) {
      flush();
      continue;
    }
    if (/^\$[\d,.]+[kmb]?$/i.test(t) || /^[A-Z]{2,6}$/.test(t)) {
      flush();
      if (!LEADING_STOP.has(t)) out.add(t.toLowerCase());
      continue;
    }
    if (/^[A-Z][\w'-]*$/.test(t) || (run.length && /^(of|the|and|&)$/i.test(t))) run.push(t);
    else flush();
    if (/[.,;:!?]$/.test(raw)) flush();
  }
  flush();
  return [...out].filter((e) => e.length > 1);
}
