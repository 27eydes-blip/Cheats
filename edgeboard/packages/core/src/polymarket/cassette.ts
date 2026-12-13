import type { HttpRequest, HttpResponse, Transport } from "./http.js";

/**
 * HTTP cassettes: recorded request/response pairs used by tests and by the
 * offline demo seed. A cassette is a JSON array of entries.
 */
export interface CassetteEntry {
  request: HttpRequest;
  response: HttpResponse;
  recordedAt: string;
  /** "recorded" = captured from the live API; "synthetic" = hand-built in the documented shape. */
  origin: "recorded" | "synthetic";
}

export function requestKey(req: HttpRequest): string {
  const u = new URL(req.url);
  const params = [...u.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
  const q = new URLSearchParams(params).toString();
  return `${req.method} ${u.host}${u.pathname}${q ? `?${q}` : ""} ${req.body ?? ""}`;
}

export class CassetteMissError extends Error {
  constructor(public readonly key: string) {
    super(`No cassette entry for ${key}`);
    this.name = "CassetteMissError";
  }
}

/**
 * Replays a cassette. Unknown requests either throw (strict, for tests) or
 * return 404 (lenient, so a partial demo cassette still runs).
 */
export function cassetteTransport(entries: CassetteEntry[], opts: { strict?: boolean } = {}): Transport & { misses: string[] } {
  const map = new Map<string, HttpResponse[]>();
  for (const e of entries) {
    const k = requestKey(e.request);
    const list = map.get(k) ?? [];
    list.push(e.response);
    map.set(k, list);
  }
  const cursor = new Map<string, number>();
  const misses: string[] = [];
  const t = (async (req: HttpRequest): Promise<HttpResponse> => {
    const k = requestKey(req);
    const list = map.get(k);
    if (!list || list.length === 0) {
      misses.push(k);
      if (opts.strict) throw new CassetteMissError(k);
      return { status: 404, headers: {}, body: "[]" };
    }
    // Sequential replay: repeated identical requests get successive responses, last one sticks.
    const i = cursor.get(k) ?? 0;
    cursor.set(k, Math.min(i + 1, list.length - 1));
    return list[i]!;
  }) as Transport & { misses: string[] };
  t.misses = misses;
  return t;
}

/** Wrap a live transport and collect every exchange into `sink`. */
export function recordingTransport(inner: Transport, sink: CassetteEntry[], now: () => string = () => new Date().toISOString()): Transport {
  return async (req) => {
    const response = await inner(req);
    sink.push({ request: req, response, recordedAt: now(), origin: "recorded" });
    return response;
  };
}
