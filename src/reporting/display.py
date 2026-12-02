"""Display rules shared by the markdown reports and the HTML dashboard (presentation only).

Nothing here changes a backtest number; it only decides how numbers are shown.

* **One rounding rule everywhere:** Python's own fixed-point formatting, which the
  frozen Phase 4 report already uses: the exact stored value is rounded to the shown
  number of decimals, and an exact tie goes to the even digit (66.5 -> 66, 57.5 -> 58).
  Percentages are formatted as value x 100. The dashboard embeds :data:`JS_FORMAT`, the
  same rule in JavaScript, and a test runs both on the same inputs, ties included.
* **Too few trades:** a random-entry percentile is not meaningful when the strategy
  made fewer than :data:`MIN_TRADES_FOR_PERCENTILE` trades in the window: the random
  baseline then has almost no freedom to place them (in the extreme case of one trade
  spanning the whole window there are only one or two possible placements), so the
  percentile reflects placement mechanics, not timing skill. Such cells are shown as
  ``n/a (too few trades)`` and are left out of percentile medians.
"""

from __future__ import annotations

import copy
import math
from typing import Any

MIN_TRADES_FOR_PERCENTILE = 5
TOO_FEW = "n/a (too few trades)"
PCT_FOOTNOTE = (f"Random-entry percentiles for a system with fewer than {MIN_TRADES_FOR_PERCENTILE} trades in "
                "the window are not meaningful (the random baseline can place so few trades in only a handful "
                f"of ways) and are shown as \"{TOO_FEW}\"; they are excluded from percentile medians.")

# JavaScript twin of Python's f"{x:.{d}f}". Number.toFixed already rounds the exact stored
# value; it differs from Python only on exact ties, where it rounds away from zero and
# Python rounds to even. toFixed(100) shows the exact expansion, so ties are detectable.
JS_FORMAT = r"""
function pyFixed(x, d){
  const neg = x < 0 || Object.is(x, -0), a = Math.abs(x);
  let s = a.toFixed(d);
  if (a < 1e21) {
    const ex = a.toFixed(100), dot = ex.indexOf("."), frac = ex.slice(dot + 1);
    if (frac[d] === "5" && /^0*$/.test(frac.slice(d + 1))) {
      const t = d === 0 ? ex.slice(0, dot) : ex.slice(0, dot + 1 + d);
      if (Number(t[t.length - 1]) % 2 === 0) s = t;          // exact tie -> even digit
    }
  }
  return (neg ? "-" : "") + s;
}
function fmtPct(v, d=0, signed=true){
  if (v == null || !isFinite(v)) return "n/a";
  const x = v * 100, neg = x < 0 || Object.is(x, -0);
  return (signed && !neg ? "+" : "") + pyFixed(x, d) + "%";
}
function fmtPctl(v, d=0){ return v == null || !isFinite(v) ? "n/a" : pyFixed(v, d); }
"""


def finite(v: Any) -> bool:
    """True for a real, finite number."""
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def fmt_pct(v: Any, d: int = 0, signed: bool = True) -> str:
    """Fraction -> percent, e.g. -1.105 -> '-110%' / '-110.5%' (n/a if missing)."""
    if not finite(v):
        return "n/a"
    return f"{v * 100.0:{'+' if signed else ''}.{d}f}%"


def fmt_percentile(v: Any, d: int = 0) -> str:
    """Percentile with ``d`` decimals (n/a if missing)."""
    return f"{v:.{d}f}" if finite(v) else "n/a"


def percentile_ok(n_trades: Any) -> bool:
    """Whether a random-entry percentile is meaningful for this many trades."""
    return finite(n_trades) and n_trades >= MIN_TRADES_FOR_PERCENTILE


def mask_phase5(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Copy of the Phase 5 results with percentiles blanked where there are too few trades.

    The raw saved results are not modified. Masked cells get ``pct_na = "too_few_trades"``
    and keep the raw value in ``pct_total_return_raw`` for audit.
    """
    out = copy.deepcopy(results)
    for r in out:
        for m in r["systems"].values():
            if not percentile_ok(m.get("n_trades")):
                m["pct_total_return_raw"] = m.get("pct_total_return")
                m["pct_total_return"] = None
                m["pct_sharpe"] = None
                m["pct_na"] = "too_few_trades"
    return out


def phase4_too_few(bundle: dict[str, Any]) -> list[tuple[str, str, int]]:
    """(period, system, trades) for every Phase 4 random-entry panel with too few trades."""
    out = []
    for split in ("development", "validation"):
        for name, r in bundle.get(split, {}).get("random", {}).items():
            if r and not percentile_ok(r.get("strategy_trades")):
                out.append((split, name, int(r.get("strategy_trades") or 0)))
    return out


def mask_phase4_random(bundle: dict[str, Any]) -> dict[str, Any]:
    """Mark Phase 4 random-entry panels with too few strategy trades (dashboard bundle)."""
    for split, name, _ in phase4_too_few(bundle):
        bundle[split]["random"][name]["pct_na"] = "too_few_trades"
    return bundle
