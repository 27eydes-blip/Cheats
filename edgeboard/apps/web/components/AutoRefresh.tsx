"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Re-render the server component on an interval (pauses while the tab is hidden). */
export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  const [on, setOn] = useState(true);
  const [last, setLast] = useState(() => new Date());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") {
        router.refresh();
        setLast(new Date());
      }
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [on, seconds, router]);
  return (
    <label className="flex items-center gap-2 text-xs text-muted">
      <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
      auto-refresh {seconds}s <span className="num text-dim">· {last.toLocaleTimeString()}</span>
    </label>
  );
}
