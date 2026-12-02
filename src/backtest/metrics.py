"""Performance metrics (definitions approved by the client, Phase 4 decision #10).

* Daily returns r_t from the equity curve (close to close; the first point is the
  decision day at initial capital). The final point includes the cost of selling.
* Risk-free: ^IRX (percent, annualised) of the PREVIOUS session / 100 / 252.
* Sharpe  = mean(r - rf) / std(r - rf) * sqrt(252)            (std ddof=1)
* Sortino = mean(r - rf) / sqrt(mean(min(r - rf, 0)^2)) * sqrt(252)
* CAGR    = (final / initial) ^ (252 / sessions) - 1
* Volatility = std(r) * sqrt(252)
* Max drawdown = min(equity / running peak - 1); duration = longest stretch in
  sessions from a peak until equity regains it (an unrecovered one counts to the end).
* Trade stats per CLOSED round trip, after all costs (an open position at the end
  is closed at the final close minus selling costs): win rate, profit factor
  (gross profit / gross loss), average win / loss (return per trade).
* Turnover = traded notional / average equity / years.
* Exposure = share of sessions holding a position at the close.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from src.backtest.backtester import BacktestResult

ANN = 252


def rf_daily(rf: pd.Series | None, index: pd.DatetimeIndex, fallback: float) -> pd.Series:
    """Daily risk-free return aligned to ``index`` using the previous session's ^IRX."""
    if rf is None:
        return pd.Series(fallback / ANN, index=index)
    r = rf.reindex(index.union(rf.index)).sort_index().ffill().reindex(index).shift(1)
    return (r / 100.0 / ANN).fillna(fallback / ANN)


def drawdown(equity: pd.Series) -> pd.Series:
    """Equity / running peak - 1."""
    return equity / equity.cummax() - 1.0


def max_drawdown_duration(equity: pd.Series) -> int:
    """Longest number of sessions spent below a previous peak."""
    peak = equity.cummax()
    under = (equity < peak).to_numpy()
    longest = cur = 0
    for u in under:
        cur = cur + 1 if u else 0
        longest = max(longest, cur)
    return int(longest)


def compute_metrics(res: BacktestResult, rf: pd.Series | None, fallback: float = 0.0) -> dict[str, Any]:
    """All headline metrics for one backtest."""
    eq = res.equity
    r = eq.pct_change().iloc[1:]
    n = len(r)
    years = n / ANN
    ex = r - rf_daily(rf, eq.index, fallback).iloc[1:]
    sd = ex.std(ddof=1)
    down = math.sqrt(float((ex.clip(upper=0.0) ** 2).mean())) if n else float("nan")
    total = eq.iloc[-1] / eq.iloc[0] - 1.0
    tr = res.trades
    wins, losses = tr[tr["pnl"] > 0], tr[tr["pnl"] <= 0]
    gross_loss = -losses["pnl"].sum()
    return {
        "total_return": total,
        "cagr": (eq.iloc[-1] / eq.iloc[0]) ** (1.0 / years) - 1.0 if years > 0 and eq.iloc[-1] > 0 else float("nan"),
        "volatility": r.std(ddof=1) * math.sqrt(ANN),
        "sharpe": ex.mean() / sd * math.sqrt(ANN) if sd and sd > 0 else float("nan"),
        "sortino": ex.mean() / down * math.sqrt(ANN) if down and down > 0 else float("nan"),
        "max_drawdown": float(drawdown(eq).min()),
        "max_dd_duration": max_drawdown_duration(eq),
        "n_trades": int(len(tr)),
        "win_rate": float(len(wins) / len(tr)) if len(tr) else float("nan"),
        "profit_factor": float(wins["pnl"].sum() / gross_loss) if gross_loss > 0 else (
            float("inf") if len(wins) else float("nan")),
        "avg_win": float(wins["return"].mean()) if len(wins) else float("nan"),
        "avg_loss": float(losses["return"].mean()) if len(losses) else float("nan"),
        "turnover": res.traded_notional / float(eq.mean()) / years if years > 0 else float("nan"),
        "exposure": float(res.in_market.mean()) if n else float("nan"),
        "sessions": n,
        "final_equity": float(eq.iloc[-1]),
    }


def regime_metrics(res: BacktestResult, labels: pd.Series, rf: pd.Series | None,
                   fallback: float = 0.0) -> pd.DataFrame:
    """Metrics of daily returns grouped by regime label (label as of the PREVIOUS close)."""
    eq = res.equity
    r = eq.pct_change().iloc[1:]
    ex = r - rf_daily(rf, eq.index, fallback).iloc[1:]
    lab = labels.reindex(r.index)
    inm = res.in_market.reindex(r.index)
    rows = []
    for name, grp in r.groupby(lab):
        e = ex.loc[grp.index]
        sd = e.std(ddof=1)
        rows.append({"regime": name, "days": len(grp),
                     "ann_return": float(np.prod(1 + grp) ** (ANN / len(grp)) - 1) if len(grp) else np.nan,
                     "ann_vol": float(grp.std(ddof=1) * math.sqrt(ANN)) if len(grp) > 1 else np.nan,
                     "sharpe": float(e.mean() / sd * math.sqrt(ANN)) if len(grp) > 1 and sd > 0 else np.nan,
                     "in_market": float(inm.loc[grp.index].mean())})
    return pd.DataFrame(rows).set_index("regime") if rows else pd.DataFrame()
