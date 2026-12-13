/** Gap shown with sign, arrow and words, so direction never relies on color alone. */
export function GapBadge({ gap, direction }: { gap: number | null; direction: string }) {
  if (gap === null) return <span className="chip">warning · no gap</span>;
  const up = gap > 0;
  return (
    <span className={`num inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold ${up ? "bg-up/15 text-up" : "bg-down/15 text-down"}`} title={up ? "Our estimate is above the market price" : "Our estimate is below the market price"}>
      <span aria-hidden>{up ? "▲" : "▼"}</span>
      {up ? "+" : ""}
      {(gap * 100).toFixed(1)} pts
      <span className="sr-only">{direction === "up" ? "estimate above market" : "estimate below market"}</span>
    </span>
  );
}
