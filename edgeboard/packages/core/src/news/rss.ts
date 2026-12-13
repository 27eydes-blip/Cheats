/** Minimal, dependency-free RSS 2.0 / Atom parser for headline metadata. */
export interface FeedEntry {
  title: string;
  url: string;
  publishedAt: string | null;
  summary: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m);
}

export function stripHtml(s: string): string {
  return decodeEntities(decodeEntities(s).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function tag(block: string, names: string[]): string | null {
  for (const n of names) {
    const m = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, "i").exec(block);
    if (m) return m[1]!;
  }
  return null;
}

function atomLink(block: string): string | null {
  const alt = /<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i.exec(block) ?? /<link[^>]*href=["']([^"']+)["']/i.exec(block);
  return alt ? alt[1]! : null;
}

function toIso(s: string | null): string | null {
  if (!s) return null;
  const t = Date.parse(decodeEntities(s).trim());
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function parseFeed(xml: string): FeedEntry[] {
  const out: FeedEntry[] = [];
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  for (const block of items) {
    const title = stripHtml(tag(block, ["title"]) ?? "");
    const rawLink = tag(block, ["link"]);
    const url = (rawLink && /^https?:/.test(decodeEntities(rawLink).trim()) ? decodeEntities(rawLink).trim() : atomLink(block)) ?? tag(block, ["guid"])?.trim() ?? "";
    if (!title || !/^https?:\/\//.test(url)) continue;
    out.push({
      title,
      url,
      publishedAt: toIso(tag(block, ["pubDate", "published", "updated", "dc:date"])),
      summary: stripHtml(tag(block, ["description", "summary", "content"]) ?? "").slice(0, 1000),
    });
  }
  return out;
}
