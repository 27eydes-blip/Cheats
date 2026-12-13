import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w-]{1,80}$/.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const book = await (await getStore()).latestBook(id);
  return NextResponse.json(book, { headers: { "cache-control": "no-store" } });
}
