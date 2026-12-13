import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { healthReport } from "@/lib/health";
import { log } from "@/lib/log";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Liveness + data freshness for uptime monitors. 503 only when the store is unreachable or has no market data. */
export async function GET() {
  try {
    const r = await healthReport(await getStore());
    return NextResponse.json(
      { status: r.status, at: r.at, signalsPaused: env.signalsPaused, demo: env.demoMode, jobs: r.jobs.map(({ job, state, ageSec }) => ({ job, state, ageSec })), data: r.data.map(({ kind, state, ageSec }) => ({ kind, state, ageSec })) },
      { status: r.status === "down" ? 503 : 200, headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    log("error", "health check failed", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ status: "down" }, { status: 503 });
  }
}
