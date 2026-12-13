import Link from "next/link";
import type { MarketRecord, Signal } from "@edgeboard/core/types";
import { GapBadge } from "./GapBadge";
import { TYPE_LABEL, WARNING_TYPES, ago, pct } from "@/lib/format";

export function SignalRow({ signal: s, market: m, now }: { signal: Signal; market: MarketRecord | null; now: number }) {
  const warn = WARNING_TYPES.has(s.type);
  return (
    <article className="panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`chip ${warn ? "text-warn border-warn/40" : "text-accent border-accent/40"}`}>{TYPE_LABEL[s.type] ?? s.type}</span>
        <GapBadge gap={s.gap} direction={s.direction} />
        <span className="chip num">conf {pct(s.confidence, 0)}</span>
        {s.status !== "open" && <span className="chip">{s.status}</span>}
        <span className="ml-auto text-xs text-dim num">{ago(s.createdAt, now)}</span>
      </div>
      <h3 className="mt-2 font-medium">
        <Link href={`/market/${s.marketId}`} className="hover:underline">
          {m?.question ?? s.marketId}
        </Link>
      </h3>
      <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted num">
        <span>market {pct(s.marketProb)}</span>
        {s.modelProb !== null && <span>our estimate {pct(s.modelProb)}</span>}
        {m && <span>bid/ask {pct(m.bestBid)} / {pct(m.bestAsk)}</span>}
        {m && <span>liq ${Math.round(m.liquidity).toLocaleString("en-US")}</span>}
        {m?.category && <span>{m.category}</span>}
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-ink/90">{s.rationale}</p>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-muted">Evidence ({s.evidence.length}) · verify in 30 seconds</summary>
        <ul className="mt-1 space-y-0.5 text-xs">
          {s.evidence.map((e, i) => (
            <li key={i}>
              <span className="text-dim">[{e.kind}]</span>{" "}
              <a href={e.url} target="_blank" rel="noopener noreferrer nofollow" className="link">
                {e.label}
              </a>
              {e.value !== undefined && <span className="num text-muted"> · {String(e.value)}</span>}
            </li>
          ))}
        </ul>
      </details>
    </article>
  );
}
