"use client";
import { useEffect, useState } from "react";

interface Level { price: number; size: number }
interface Book { ts: string; bids: Level[]; asks: Level[]; depth1pct: number; depth5pct: number }

/** Polls our own API for the latest stored book (fed by REST snapshots or the WebSocket worker). */
export function LiveBook({ marketId, initial }: { marketId: string; initial: Book | null }) {
  const [book, setBook] = useState<Book | null>(initial);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch(`/api/markets/${encodeURIComponent(marketId)}/book`, { cache: "no-store" });
        if (r.ok) {
          setBook((await r.json()) as Book | null);
          setErr(null);
        } else setErr(`HTTP ${r.status}`);
      } catch {
        setErr("offline");
      }
    }, 10_000);
    return () => clearInterval(t);
  }, [marketId]);
  if (!book) return <p className="text-xs text-muted">No order book snapshot stored for this market yet.</p>;
  const maxSize = Math.max(1, ...book.bids.slice(0, 10).map((l) => l.size), ...book.asks.slice(0, 10).map((l) => l.size));
  const row = (l: Level, side: "bid" | "ask") => (
    <tr key={`${side}${l.price}`} className="relative">
      <td className={`num py-0.5 pr-3 ${side === "bid" ? "text-up" : "text-down"}`}>{(l.price * 100).toFixed(1)}¢</td>
      <td className="num py-0.5 text-right">
        <span className="relative z-10">{Math.round(l.size).toLocaleString("en-US")}</span>
        <span className={`absolute inset-y-0.5 right-0 ${side === "bid" ? "bg-up/15" : "bg-down/15"}`} style={{ width: `${(l.size / maxSize) * 100}%` }} aria-hidden />
      </td>
    </tr>
  );
  return (
    <div>
      <div className="mb-2 flex gap-3 text-xs text-muted num">
        <span>depth ±1¢ ${Math.round(book.depth1pct).toLocaleString("en-US")}</span>
        <span>±5¢ ${Math.round(book.depth5pct).toLocaleString("en-US")}</span>
        <span>as of {new Date(book.ts).toLocaleTimeString()}</span>
        {err && <span className="text-warn">refresh failed ({err})</span>}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <table className="w-full text-xs"><caption className="text-left text-muted">Bids (YES)</caption><tbody>{book.bids.slice(0, 10).map((l) => row(l, "bid"))}</tbody></table>
        <table className="w-full text-xs"><caption className="text-left text-muted">Asks (YES)</caption><tbody>{book.asks.slice(0, 10).map((l) => row(l, "ask"))}</tbody></table>
      </div>
    </div>
  );
}
