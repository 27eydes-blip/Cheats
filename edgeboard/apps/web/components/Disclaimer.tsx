import { DISCLAIMER_SHORT } from "@edgeboard/core/disclaimer";

export function Disclaimer({ className = "" }: { className?: string }) {
  return <p className={`text-xs text-muted ${className}`}>{DISCLAIMER_SHORT}</p>;
}
