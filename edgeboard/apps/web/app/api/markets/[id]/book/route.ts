import { NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!rateLimit(`book:${clientIp(req.headers)}`, 120, 60_000).ok) return NextResponse.json({ error: "rate limited" }, { status: 429, headers: { "retry-after": "60" } });
  const { id } = await params;
  if (!/^[\w-]{1,80}$/.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const book = await (await getStore()).latestBook(id);
  return NextResponse.json(book, { headers: { "cache-control": "no-store" } });
}
