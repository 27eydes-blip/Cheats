"""Phase 4 charts (static PNG, matplotlib), on the brand's matte-black surface.

Colour roles (validated with the dataviz palette checker on surface #141414:
lightness band, chroma, CVD and normal-vision separation, contrast all PASS):
  combined system #338ced, buy-and-hold GOOG #e76624, SPY #00a888, QQQ #d28e05
  (fixed order, never cycled). Individual strategies in the overview are grey
  context lines; each is identified in its own small multiple.
Brand gold #C9A96E is used for titles/accents only, never as a data colour
(it fails the chroma floor as a series colour). Text is silver.
Monthly heatmap: diverging red <-> grey <-> blue (loss / zero / gain).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import matplotlib.dates as mdates  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402
from matplotlib.ticker import FuncFormatter, NullFormatter, PercentFormatter  # noqa: E402

SURFACE = "#141414"
TEXT = "#c8c8c8"
MUTED = "#8a8a8a"
GRID = "#2a2a2a"
GOLD = "#C9A96E"
SERIES = {"combined": "#338ced", "buy_and_hold_GOOG": "#e76624", "buy_and_hold_SPY": "#00a888",
          "buy_and_hold_QQQ": "#d28e05"}
CONTEXT = "#4a4a4a"
DIVERGING = LinearSegmentedColormap.from_list("loss_gain", ["#eb6263", "#383838", "#338ced"])
LABELS = {"combined": "Combined system", "buy_and_hold_GOOG": "Buy & hold GOOG",
          "buy_and_hold_SPY": "Buy & hold SPY", "buy_and_hold_QQQ": "Buy & hold QQQ"}


def _style(ax: plt.Axes) -> None:
    ax.set_facecolor(SURFACE)
    for s in ax.spines.values():
        s.set_visible(False)
    ax.tick_params(colors=MUTED, labelsize=8, length=0)
    ax.grid(True, color=GRID, linewidth=0.6)
    ax.set_axisbelow(True)


def _money_log(ax: plt.Axes, unit: str = "$") -> None:
    """Log y-axis with readable $k major labels and no minor labels."""
    ax.set_yscale("log")
    ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{unit}{v / 1000:,.0f}k"))
    ax.yaxis.set_minor_formatter(NullFormatter())


def _dates(ax: plt.Axes, maxticks: int = 7) -> None:
    loc = mdates.AutoDateLocator(minticks=3, maxticks=maxticks)
    ax.xaxis.set_major_locator(loc)
    ax.xaxis.set_major_formatter(mdates.ConciseDateFormatter(loc))


def _end_labels(ax: plt.Axes, items: list[tuple[str, float, pd.Timestamp]]) -> None:
    """Direct labels at line ends, pushed apart (in log space) so they never overlap."""
    if not items:
        return
    lo, hi = np.log10(ax.get_ylim())
    gap = (hi - lo) * 0.045
    items = sorted(items, key=lambda x: x[1])
    ys = [np.log10(v) for _, v, _ in items]
    for i in range(1, len(ys)):
        ys[i] = max(ys[i], ys[i - 1] + gap)
    for (text, _, x), y in zip(items, ys):
        ax.annotate(f" {text}", (x, 10 ** y), color=TEXT, fontsize=7.5, va="center", annotation_clip=False)


def _top(fig: plt.Figure, header_in: float = 0.75) -> float:
    return 1 - header_in / fig.get_figheight()


def _fig(w: float, h: float, nrows: int = 1, ncols: int = 1, **kw: Any):
    fig, axes = plt.subplots(nrows, ncols, figsize=(w, h), facecolor=SURFACE, **kw)
    for ax in np.atleast_1d(axes).ravel():
        _style(ax)
    return fig, axes


def _title(fig: plt.Figure, title: str, sub: str) -> None:
    fig.text(0.01, 0.975, title, color=GOLD, fontsize=13, fontweight="bold", va="top")
    fig.text(0.01, 0.935, sub, color=MUTED, fontsize=8.5, va="top")


def _save(fig: plt.Figure, path: Path) -> Path:
    fig.savefig(path, dpi=150, facecolor=SURFACE, bbox_inches="tight")
    plt.close(fig)
    return path


def equity_overview(results: dict, bench: dict, split: str, out: Path) -> Path:
    """Combined system and three benchmarks (identified), strategies as grey context. Log scale."""
    fig, ax = _fig(11, 5.6)
    for (name, breaker), r in results.items():
        if breaker and name != "combined":
            ax.plot(r.equity.index, r.equity, color=CONTEXT, linewidth=0.8, zorder=1)
    lines = {"combined": results[("combined", True)].equity, **{k: v.equity for k, v in bench.items()}}
    for key, eq in lines.items():
        ax.plot(eq.index, eq, color=SERIES[key], linewidth=2, label=LABELS[key], zorder=3)
    ax.plot([], [], color=CONTEXT, linewidth=0.8, label="Individual strategies (grey)")
    _money_log(ax)
    _dates(ax)
    _end_labels(ax, [(f"{LABELS[k]}  ${eq.iloc[-1] / 1000:,.0f}k", eq.iloc[-1], eq.index[-1])
                     for k, eq in lines.items()])
    ax.legend(loc="upper left", fontsize=8, frameon=False, labelcolor=TEXT)
    _title(fig, f"Equity vs benchmarks - {split}", "Starting $100k, after costs, drawdown breaker on. "
           "Log scale. Not investment advice; backtests are not proof of future performance.")
    fig.subplots_adjust(top=_top(fig), right=0.83)
    return _save(fig, out / f"equity_{split}.png")


def strategy_grid(results: dict, bench: dict, split: str, out: Path) -> Path:
    """Small multiples: each system (breaker on) vs buy-and-hold GOOG."""
    names = [n for (n, b) in results if b]
    cols = 4
    rows = int(np.ceil(len(names) / cols))
    fig, axes = _fig(13, 2.6 * rows + 0.9, rows, cols, sharex=True)
    axes = np.atleast_2d(axes)
    bh = bench["buy_and_hold_GOOG"].equity
    for ax, name in zip(axes.ravel(), names):
        eq = results[(name, True)].equity
        ax.plot(bh.index, bh, color=SERIES["buy_and_hold_GOOG"], linewidth=1.2)
        ax.plot(eq.index, eq, color=SERIES["combined"], linewidth=1.6)
        _money_log(ax, unit="")
        _dates(ax, maxticks=4)
        ax.set_title(f"{name}   {eq.iloc[-1] / eq.iloc[0] - 1:+.0%} vs B&H {bh.iloc[-1] / bh.iloc[0] - 1:+.0%}",
                     color=TEXT, fontsize=8.5, loc="left")
    for ax in axes.ravel()[len(names):]:
        ax.set_visible(False)
    fig.legend(handles=[plt.Line2D([], [], color=SERIES["combined"], linewidth=1.6, label="System"),
                        plt.Line2D([], [], color=SERIES["buy_and_hold_GOOG"], linewidth=1.2,
                                   label="Buy & hold GOOG")],
               loc="upper right", frameon=False, labelcolor=TEXT, fontsize=8)
    _title(fig, f"Every system vs buy-and-hold GOOG - {split}", "After costs, breaker on, log scale.")
    fig.subplots_adjust(top=_top(fig, 0.95), hspace=0.5)
    return _save(fig, out / f"strategies_{split}.png")


def drawdown_chart(results: dict, bench: dict, split: str, out: Path) -> Path:
    """Drawdown of the combined system vs buy-and-hold GOOG."""
    fig, ax = _fig(11, 3.8)
    for key, eq in (("combined", results[("combined", True)].equity),
                    ("buy_and_hold_GOOG", bench["buy_and_hold_GOOG"].equity)):
        dd = eq / eq.cummax() - 1
        ax.plot(dd.index, dd, color=SERIES[key], linewidth=1.6, label=f"{LABELS[key]} (max {dd.min():.0%})")
    ax.yaxis.set_major_formatter(PercentFormatter(1.0))
    _dates(ax)
    ax.legend(loc="lower left", frameon=False, labelcolor=TEXT, fontsize=8)
    _title(fig, f"Drawdown - {split}", "Equity relative to its running peak, after costs.")
    fig.subplots_adjust(top=_top(fig))
    return _save(fig, out / f"drawdown_{split}.png")


def monthly_heatmap(results: dict, split: str, out: Path, name: str = "combined") -> Path:
    """Monthly returns of one system (breaker on): diverging loss/gain."""
    eq = results[(name, True)].equity
    m = eq.resample("ME").last().pct_change()
    m.iloc[0] = eq.resample("ME").last().iloc[0] / eq.iloc[0] - 1
    tab = pd.DataFrame({"y": m.index.year, "m": m.index.month, "r": m.values}).pivot(index="y", columns="m", values="r")
    lim = float(np.nanmax(np.abs(tab.values))) or 0.01
    fig, ax = _fig(10, 0.38 * len(tab) + 1.6)
    ax.grid(False)
    ax.imshow(tab.values, cmap=DIVERGING, vmin=-lim, vmax=lim, aspect="auto")
    ax.set_xticks(range(12), ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])
    ax.set_yticks(range(len(tab)), tab.index)
    for (i, j), v in np.ndenumerate(tab.values):
        if np.isfinite(v):
            ax.text(j, i, f"{v:+.1%}", ha="center", va="center", fontsize=6.5, color="#f0f0f0")
    _title(fig, f"Monthly returns - {name} - {split}", "Red = loss, grey = flat, blue = gain. After costs.")
    fig.subplots_adjust(top=_top(fig))
    return _save(fig, out / f"monthly_{name}_{split}.png")


def trade_markers(results: dict, goog: pd.DataFrame, split: str, out: Path, name: str = "combined") -> Path:
    """GOOG price with the system's fills: entries (up triangles), exits (down triangles),
    risk exits (x)."""
    r = results[(name, True)]
    px = goog["close"].reindex(r.equity.index)
    fig, ax = _fig(11, 4.6)
    ax.plot(px.index, px, color=TEXT, linewidth=1, label="GOOG adjusted close")
    f = r.fills
    if len(f):
        buys = f[f["side"] == "BUY"]
        sig_exit = f[(f["side"] == "SELL") & (f["source"] == "signal")]
        risk_exit = f[(f["side"] == "SELL") & (f["source"] != "signal")]
        ax.scatter(buys["date"], px.reindex(buys["date"]), marker="^", s=46, color=SERIES["combined"],
                   edgecolor=SURFACE, linewidth=1.5, zorder=3, label=f"Entry ({len(buys)})")
        ax.scatter(sig_exit["date"], px.reindex(sig_exit["date"]), marker="v", s=46,
                   color=SERIES["buy_and_hold_GOOG"], edgecolor=SURFACE, linewidth=1.5, zorder=3,
                   label=f"Policy exit ({len(sig_exit)})")
        ax.scatter(risk_exit["date"], px.reindex(risk_exit["date"]), marker="X", s=52,
                   color=SERIES["buy_and_hold_QQQ"], edgecolor=SURFACE, linewidth=1.2, zorder=4,
                   label=f"Risk exit: stop / breaker ({len(risk_exit)})")
    ax.set_yscale("log")
    ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"${v:,.0f}"))
    ax.yaxis.set_minor_formatter(NullFormatter())
    _dates(ax)
    ax.legend(loc="upper left", frameon=False, labelcolor=TEXT, fontsize=8)
    _title(fig, f"Trades on price - {name} - {split}", "Markers at the fill date (next open after the signal).")
    fig.subplots_adjust(top=_top(fig))
    return _save(fig, out / f"trades_{name}_{split}.png")


def all_charts(split_out: dict[str, Any], split: str, out: Path) -> list[Path]:
    """Every Phase 4 chart for one split."""
    out.mkdir(parents=True, exist_ok=True)
    res, bench = split_out["results"], split_out["benchmarks"]
    return [equity_overview(res, bench, split, out), strategy_grid(res, bench, split, out),
            drawdown_chart(res, bench, split, out), monthly_heatmap(res, split, out),
            trade_markers(res, split_out["inputs"].goog, split, out)]
