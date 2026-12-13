import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { DISCLAIMER_SHORT, PLANS, SIGNAL_TYPES } from "@edgeboard/core";
import { hashApiKey } from "@/lib/apiKey";
import { toCsv } from "@/lib/csv";
import { rateLimit } from "@/lib/rateLimit";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

const Query = z.object({
  status: z.enum(["open", "expired", "resolved", "all"]).default("all"),
  type: z.enum(SIGNAL_TYPES).optional(),
  market: z.string().regex(/^[\w-]{1,80}$/).optional(),
  since: z.iso.date().or(z.iso.datetime()).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
  format: z.enum(["json", "csv"]).default("json"),
});

const COLS = ["id", "type", "status", "marketId", "eventId", "direction", "marketProb", "modelProb", "gap", "confidence", "liquidity", "createdAt", "expiresAt", "outcome", "realizedGap", "brier", "rationale"];

/** Elite API: read-only signal feed and CSV export, keyed by a hashed API key. */
export async function GET(req: NextRequest) {
  const key = req.headers.get("authorization")?.match(/^Bearer\s+(eb_[\w-]{20,80})$/)?.[1];
  if (!key) return NextResponse.json({ error: "missing or malformed API key" }, { status: 401 });
  const rl = rateLimit(`api:${key.slice(0, 16)}`, 60, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate limited" }, { status: 429, headers: { "retry-after": String(Math.ceil(rl.resetMs / 1000)) } });
  const store = await getStore();
  const user = await store.findUserByApiKeyHash(hashApiKey(key));
  if (!user || !PLANS[user.plan].apiAccess) return NextResponse.json({ error: "invalid key or plan without API access" }, { status: 403 });
  const q = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!q.success) return NextResponse.json({ error: q.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  const { status, type, market, since, limit, format } = q.data;
  const signals = (await store.listSignals({
    statuses: status === "all" ? undefined : [status],
    types: type ? [type] : undefined,
    marketId: market,
    createdAfter: since ? new Date(since).toISOString() : undefined,
    limit,
  })).filter((s) => s.status !== "suppressed");
  const headers = { "x-ratelimit-remaining": String(rl.remaining), "cache-control": "no-store" };
  if (format === "csv") {
    if (!PLANS[user.plan].export) return NextResponse.json({ error: "export not on plan" }, { status: 403 });
    return new NextResponse(toCsv(signals as unknown as Record<string, unknown>[], COLS), { headers: { ...headers, "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="edgeboard-signals.csv"' } });
  }
  return NextResponse.json({ disclaimer: DISCLAIMER_SHORT, count: signals.length, signals }, { headers });
}
