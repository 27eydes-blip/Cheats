/**
 * Read-only HTTP plumbing for Polymarket's public APIs:
 * token-bucket rate limiting per host, TTL cache, retries with exponential
 * backoff (honouring Retry-After on 429), and a pluggable transport so tests
 * replay recorded fixtures instead of hitting the network.
 */

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface HttpRequest {
  method: "GET" | "POST";
  url: string;
  body?: string;
}

export type Transport = (req: HttpRequest) => Promise<HttpResponse>;

export const fetchTransport: Transport = async (req) => {
  const res = await fetch(req.url, {
    method: req.method,
    headers: {
      accept: "application/json",
      "user-agent": "edgeboard-readonly/0.1",
      ...(req.body ? { "content-type": "application/json" } : {}),
    },
    ...(req.body ? { body: req.body } : {}),
  });
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v;
  });
  return { status: res.status, headers, body: await res.text() };
};

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly url: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Simple token bucket: `capacity` requests per `windowMs`. */
export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(
    private readonly capacity: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = defaultSleep,
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  private refill(): void {
    const t = this.now();
    const elapsed = t - this.last;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + (elapsed * this.capacity) / this.windowMs);
      this.last = t;
    }
  }

  /** Milliseconds until a token would be available (0 if one is available now). */
  waitTime(): number {
    this.refill();
    if (this.tokens >= 1) return 0;
    return Math.ceil(((1 - this.tokens) * this.windowMs) / this.capacity);
  }

  async take(): Promise<void> {
    for (;;) {
      const w = this.waitTime();
      if (w === 0) {
        this.tokens -= 1;
        return;
      }
      await this.sleep(w);
    }
  }

  /** Called on 429: empty the bucket so concurrent callers also slow down. */
  drain(): void {
    this.refill();
    this.tokens = Math.min(this.tokens, 0);
  }
}

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface HttpClientOptions {
  transport?: Transport;
  /** requests per window, per host. Conservative defaults; override via env. */
  limits?: Record<string, { capacity: number; windowMs: number }>;
  maxRetries?: number;
  baseBackoffMs?: number;
  cacheTtlMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onEvent?: (e: { type: "retry" | "rate_limited" | "cache_hit"; url: string; status?: number; waitMs?: number }) => void;
}

/**
 * Defaults sit well under Polymarket's published per-10s limits (which are
 * documented per endpoint and change over time): we would rather ingest a
 * little slower than get throttled. See DECISIONS.md.
 */
export const DEFAULT_LIMITS: Record<string, { capacity: number; windowMs: number }> = {
  "gamma-api.polymarket.com": { capacity: 40, windowMs: 10_000 },
  "clob.polymarket.com": { capacity: 80, windowMs: 10_000 },
  "data-api.polymarket.com": { capacity: 40, windowMs: 10_000 },
};

export class HttpClient {
  private readonly transport: Transport;
  private readonly buckets = new Map<string, TokenBucket>();
  private readonly cache = new Map<string, { at: number; value: unknown }>();
  private readonly opts: Required<Omit<HttpClientOptions, "transport" | "onEvent">> & Pick<HttpClientOptions, "onEvent">;
  public requestCount = 0;

  constructor(opts: HttpClientOptions = {}) {
    this.transport = opts.transport ?? fetchTransport;
    this.opts = {
      limits: { ...DEFAULT_LIMITS, ...(opts.limits ?? {}) },
      maxRetries: opts.maxRetries ?? 4,
      baseBackoffMs: opts.baseBackoffMs ?? 500,
      cacheTtlMs: opts.cacheTtlMs ?? 0,
      now: opts.now ?? Date.now,
      sleep: opts.sleep ?? defaultSleep,
      onEvent: opts.onEvent,
    };
  }

  private bucketFor(url: string): TokenBucket {
    const host = new URL(url).host;
    let b = this.buckets.get(host);
    if (!b) {
      const lim = this.opts.limits[host] ?? { capacity: 20, windowMs: 10_000 };
      b = new TokenBucket(lim.capacity, lim.windowMs, this.opts.now, this.opts.sleep);
      this.buckets.set(host, b);
    }
    return b;
  }

  async getJson(url: string, cacheTtlMs = this.opts.cacheTtlMs): Promise<unknown> {
    return this.requestJson({ method: "GET", url }, cacheTtlMs);
  }

  async postJson(url: string, body: unknown): Promise<unknown> {
    return this.requestJson({ method: "POST", url, body: JSON.stringify(body) }, 0);
  }

  /** Raw text (RSS/Atom feeds). Same rate limiting, retries and cache. */
  async getText(url: string, cacheTtlMs = this.opts.cacheTtlMs): Promise<string> {
    return (await this.requestJson({ method: "GET", url }, cacheTtlMs, true)) as string;
  }

  private async requestJson(req: HttpRequest, cacheTtlMs: number, asText = false): Promise<unknown> {
    const key = `${asText ? "T" : "J"} ${req.method} ${req.url} ${req.body ?? ""}`;
    if (cacheTtlMs > 0) {
      const hit = this.cache.get(key);
      if (hit && this.opts.now() - hit.at < cacheTtlMs) {
        this.opts.onEvent?.({ type: "cache_hit", url: req.url });
        return hit.value;
      }
    }
    const bucket = this.bucketFor(req.url);
    let attempt = 0;
    for (;;) {
      await bucket.take();
      this.requestCount++;
      let res: HttpResponse | null = null;
      let netErr: unknown = null;
      try {
        res = await this.transport(req);
      } catch (e) {
        netErr = e;
      }
      if (res && res.status >= 200 && res.status < 300) {
        let value: unknown;
        try {
          value = asText ? res.body : JSON.parse(res.body);
        } catch {
          throw new HttpError(res.status, req.url, `Invalid JSON from ${req.url}`);
        }
        if (cacheTtlMs > 0) this.cache.set(key, { at: this.opts.now(), value });
        return value;
      }
      const status = res?.status ?? 0;
      const retryable = netErr !== null || status === 429 || status >= 500;
      if (!retryable || attempt >= this.opts.maxRetries) {
        const msg = netErr instanceof Error ? netErr.message : `HTTP ${status}`;
        throw new HttpError(status, req.url, `${msg} for ${req.method} ${req.url}`);
      }
      let waitMs = this.opts.baseBackoffMs * 2 ** attempt;
      if (status === 429) {
        bucket.drain();
        const ra = Number(res?.headers["retry-after"]);
        if (Number.isFinite(ra) && ra > 0) waitMs = Math.max(waitMs, ra * 1000);
        this.opts.onEvent?.({ type: "rate_limited", url: req.url, status, waitMs });
      } else {
        this.opts.onEvent?.({ type: "retry", url: req.url, status, waitMs });
      }
      // jitter: +/-20%, deterministic enough for tests that inject sleep
      waitMs = Math.round(waitMs * (0.8 + 0.4 * pseudoRandom(attempt)));
      await this.opts.sleep(waitMs);
      attempt++;
    }
  }
}

function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}
