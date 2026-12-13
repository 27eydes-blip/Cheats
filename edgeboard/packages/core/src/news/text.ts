import { createHash } from "node:crypto";

export const STOPWORDS = new Set(
  "a an and are as at be been but by for from has have he her his i if in into is it its of on or our she so than that the their them they this to was we were will with would who what when where which why how not no yes after before over under about against between during new says said say also more most other some such only own same can just than then there these those very s t".split(" "),
);

export function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/[^a-z0-9$%.]+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

/** Canonical URL for dedupe: lowercase host, no fragment, no tracking params. */
export function canonicalUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|cmpid|ref$|at_)/i.test(k)) u.searchParams.delete(k);
    u.host = u.host.toLowerCase();
    return u.toString().replace(/\/$/, "");
  } catch {
    return url;
  }
}

export const newsId = (url: string): string => createHash("sha256").update(canonicalUrl(url)).digest("hex").slice(0, 24);

export function tokenSet(s: string): Set<string> {
  return new Set(words(s));
}

export function jaccardSets(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}
