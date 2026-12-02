"""Premium static charts (PNG) - quant-terminal look. Presentation only.

Same inputs and file names as ``src.backtest.charts.all_charts`` (which stays
frozen and untouched); this renderer is swapped in by ``reporting.capture``.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.dates as mdates  # noqa: E402
import matplotlib.patheffects as pe  # noqa: E402
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402
from matplotlib.ticker import FuncFormatter, NullFormatter, PercentFormatter  # noqa: E402

from src.reporting import theme as T  # noqa: E402

plt.rcParams.update({"font.family": [T.MONO, "DejaVu Sans Mono", "monospace"], "font.size": 8.5})
GOLD_SCALE = LinearSegmentedColormap.from_list("black_gold", ["#000000", "#1e1a12", "#4a3d24", "#8a7148", T.GOLD, T.GOLD_BRIGHT])


def _glow(color: str, width: float) -> list:
    return [pe.Stroke(linewidth=width + 6, foreground=color, alpha=0.07),
            pe.Stroke(linewidth=width + 3, foreground=color, alpha=0.14), pe.Normal()]


def _fig(w: float, h: float, nrows: int = 1, ncols: int = 1, **kw: Any):
    fig, axes = plt.subplots(nrows, ncols, figsize=(w, h), facecolor=T.BG, **kw)
    for ax in np.atleast_1d(axes).ravel():
        ax.set_facecolor(T.PANEL)
        for s in ax.spines.values():
            s.set_color(T.PANEL_EDGE)
            s.set_linewidth(0.8)
        ax.tick_params(colors=T.SILVER_DIM, labelsize=7.5, length=0, pad=6)
        ax.grid(True, color=T.GRID, linewidth=0.7)
        ax.set_axisbelow(True)
    return fig, axes


def _header(fig: plt.Figure, section: str, sub: str) -> None:
    h = fig.get_figheight()
    fig.text(0.012, 1 - 0.22 / h, T.spaced(T.TITLE), color=T.GOLD, fontsize=9, fontweight="bold", va="top")
    fig.text(0.012, 1 - 0.46 / h, T.spaced(section), color=T.SILVER, fontsize=12, fontweight="bold", va="top")
    fig.text(0.012, 1 - 0.78 / h, sub, color=T.SILVER_DIM, fontsize=7.5, va="top")
    fig.text(0.988, 1 - 0.22 / h, T.spaced(T.TAGLINE.rstrip(".")), color=T.SILVER_FAINT, fontsize=7, ha="right", va="top")
    fig.add_artist(plt.Line2D([0.012, 0.988], [1 - 1.0 / h] * 2, color=T.GOLD, linewidth=0.6, alpha=0.5,
                              transform=fig.transFigure))


def _top(fig: plt.Figure) -> float:
    return 1 - 1.2 / fig.get_figheight()


def _footer(fig: plt.Figure) -> None:
    fig.text(0.012, 0.012, T.DISCLAIMER, color=T.SILVER_FAINT, fontsize=6, va="bottom")


def _money_log(ax: plt.Axes, unit: str = "$") -> None:
    ax.set_yscale("log")
    ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{unit}{v / 1000:,.0f}K"))
    ax.yaxis.set_minor_formatter(NullFormatter())


def _dates(ax: plt.Axes, maxticks: int = 7) -> None:
    loc = mdates.AutoDateLocator(minticks=3, maxticks=maxticks)
    ax.xaxis.set_major_locator(loc)
    ax.xaxis.set_major_formatter(mdates.ConciseDateFormatter(loc))


def _end_labels(ax: plt.Axes, items: list[tuple[str, float, pd.Timestamp, str]]) -> None:
    lo, hi = np.log10(ax.get_ylim())
    gap = (hi - lo) * 0.05
    items = sorted(items, key=lambda x: x[1])
    ys = [np.log10(v) for _, v, _, _ in items]
    for i in range(1, len(ys)):
        ys[i] = max(ys[i], ys[i - 1] + gap)
    for (text, _, x, color), y in zip(items, ys):
        ax.annotate(f"  {text}", (x, 10 ** y), color=color, fontsize=7.5, va="center", annotation_clip=False,
                    fontweight="bold")


def _save(fig: plt.Figure, path: Path) -> Path:
    _footer(fig)
    fig.savefig(path, dpi=160, facecolor=T.BG)
    plt.close(fig)
    return path


def _style_line(key: str) -> dict[str, Any]:
    s = T.SERIES[key]
    ls = {"solid": "-", "dash": (0, (5, 3)), "dot": (0, (1.2, 2.2))}[s["dash"]]
    return {"color": s["color"], "linestyle": ls}


def equity_overview(results: dict, bench: dict, split: str, out: Path) -> Path:
    fig, ax = _fig(12, 6.4)
    for (name, breaker), r in results.items():
        if breaker and name != "combined":
            ax.plot(r.equity.index, r.equity, color=T.SILVER_FAINT, linewidth=0.6, alpha=0.45, zorder=1)
    labels = []
    for key in ("buy_and_hold_GOOG", "buy_and_hold_SPY", "buy_and_hold_QQQ"):
        eq = bench[key].equity
        ax.plot(eq.index, eq, linewidth=1.5, label=T.SERIES[key]["label"], zorder=2, **_style_line(key))
        labels.append((f"{T.SERIES[key]['label'].upper()}  ${eq.iloc[-1] / 1000:,.0f}K", eq.iloc[-1], eq.index[-1],
                       T.SERIES[key]["color"]))
    eq = results[("combined", True)].equity
    ax.plot(eq.index, eq, color=T.GOLD, linewidth=2.4, label="Combined system", zorder=4,
            path_effects=_glow(T.GOLD, 2.4))
    labels.append((f"COMBINED  ${eq.iloc[-1] / 1000:,.0f}K", eq.iloc[-1], eq.index[-1], T.GOLD))
    ax.plot([], [], color=T.SILVER_FAINT, linewidth=0.8, label="Individual strategies")
    _money_log(ax)
    _dates(ax)
    _end_labels(ax, labels)
    leg = ax.legend(loc="upper left", fontsize=7.5, frameon=True, labelcolor=T.SILVER)
    leg.get_frame().set(facecolor=T.BG, edgecolor=T.PANEL_EDGE, alpha=0.85)
    _header(fig, f"Equity vs benchmarks - {split}", "$100K START · AFTER COSTS · DRAWDOWN BREAKER ON · LOG SCALE")
    fig.subplots_adjust(top=_top(fig), right=0.8, left=0.07, bottom=0.08)
    return _save(fig, out / f"equity_{split}.png")


def strategy_grid(results: dict, bench: dict, split: str, out: Path) -> Path:
    names = [n for (n, b) in results if b]
    cols = 4
    rows = int(np.ceil(len(names) / cols))
    fig, axes = _fig(13, 2.5 * rows + 1.6, rows, cols, sharex=True)
    axes = np.atleast_2d(axes)
    bh = bench["buy_and_hold_GOOG"].equity
    for ax, name in zip(axes.ravel(), names):
        eq = results[(name, True)].equity
        ax.plot(bh.index, bh, linewidth=1.0, **_style_line("buy_and_hold_GOOG"))
        is_c = name == "combined"
        ax.plot(eq.index, eq, color=T.GOLD if is_c else T.SILVER, linewidth=1.6,
                path_effects=_glow(T.GOLD, 1.6) if is_c else None)
        _money_log(ax, unit="")
        _dates(ax, maxticks=4)
        tr, btr = eq.iloc[-1] / eq.iloc[0] - 1, bh.iloc[-1] / bh.iloc[0] - 1
        verdict = "▲ BEATS B&H" if tr > btr else "▼ TRAILS B&H"
        ax.set_title(f"{name.upper()}\n{tr:+.0%}  ·  B&H {btr:+.0%}  ·  {verdict}", color=T.GOLD if is_c else T.SILVER,
                     fontsize=7.5, loc="left", linespacing=1.5)
    for ax in axes.ravel()[len(names):]:
        ax.set_visible(False)
    fig.legend(handles=[plt.Line2D([], [], color=T.SILVER, linewidth=1.6, label="Strategy"),
                        plt.Line2D([], [], color=T.GOLD, linewidth=1.6, label="Combined system"),
                        plt.Line2D([], [], linewidth=1.0, label="Buy & hold GOOG", **_style_line("buy_and_hold_GOOG"))],
               loc="upper right", bbox_to_anchor=(0.99, 1 - 0.5 / fig.get_figheight()), frameon=False,
               labelcolor=T.SILVER, fontsize=7.5, ncol=3)
    _header(fig, f"Every system vs buy-and-hold - {split}", "AFTER COSTS · BREAKER ON · LOG SCALE")
    fig.subplots_adjust(top=_top(fig) - 0.03, hspace=0.75, wspace=0.25, bottom=0.07)
    return _save(fig, out / f"strategies_{split}.png")


def drawdown_chart(results: dict, bench: dict, split: str, out: Path) -> Path:
    fig, ax = _fig(12, 4.4)
    eq = results[("combined", True)].equity
    dd = eq / eq.cummax() - 1
    bdd = bench["buy_and_hold_GOOG"].equity / bench["buy_and_hold_GOOG"].equity.cummax() - 1
    ax.plot(bdd.index, bdd, linewidth=1.2, label=f"Buy & hold GOOG (max {bdd.min():.1%})",
            **_style_line("buy_and_hold_GOOG"))
    ax.fill_between(dd.index, dd, 0, color=T.GOLD, alpha=0.12)
    ax.plot(dd.index, dd, color=T.GOLD, linewidth=1.8, label=f"Combined system (max {dd.min():.1%})",
            path_effects=_glow(T.GOLD, 1.8))
    trips = [e["date"] for e in results[("combined", True)].risk_events if e["event"] == "drawdown_breaker_tripped"]
    for d in trips:
        ax.axvline(d, color=T.SILVER, linewidth=0.8, linestyle=(0, (2, 2)))
        ax.annotate(f"BREAKER {pd.Timestamp(d):%Y-%m-%d}", (d, 0), xytext=(4, -10), textcoords="offset points",
                    color=T.SILVER, fontsize=7)
    ax.yaxis.set_major_formatter(PercentFormatter(1.0, decimals=0))
    _dates(ax)
    leg = ax.legend(loc="lower left", fontsize=7.5, frameon=True, labelcolor=T.SILVER)
    leg.get_frame().set(facecolor=T.BG, edgecolor=T.PANEL_EDGE)
    _header(fig, f"Underwater - {split}", "EQUITY RELATIVE TO ITS RUNNING PEAK · AFTER COSTS"
            + ("" if trips else " · BREAKER DID NOT TRIP FOR THE COMBINED SYSTEM"))
    fig.subplots_adjust(top=_top(fig), left=0.07, right=0.98, bottom=0.12)
    return _save(fig, out / f"drawdown_{split}.png")


def monthly_heatmap(results: dict, split: str, out: Path, name: str = "combined") -> Path:
    eq = results[(name, True)].equity
    me = eq.resample("ME").last()
    m = me.pct_change()
    m.iloc[0] = me.iloc[0] / eq.iloc[0] - 1
    tab = pd.DataFrame({"y": m.index.year, "m": m.index.month, "r": m.values}).pivot(index="y", columns="m", values="r")
    lim = float(np.nanmax(np.abs(tab.values))) or 0.01
    fig, ax = _fig(11, 0.36 * len(tab) + 2.2)
    ax.grid(False)
    im = ax.imshow(tab.values, cmap=GOLD_SCALE, vmin=-lim, vmax=lim, aspect="auto")
    ax.set_xticks(range(12), [T.spaced(x) for x in ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug",
                                                     "Sep", "Oct", "Nov", "Dec")], fontsize=6.5)
    ax.set_yticks(range(len(tab)), tab.index)
    for (i, j), v in np.ndenumerate(tab.values):
        if np.isfinite(v):
            ax.text(j, i, f"{v:+.1%}", ha="center", va="center", fontsize=6.3,
                    color="#0A0A0A" if v > lim * 0.35 else T.SILVER)
    cb = fig.colorbar(im, ax=ax, fraction=0.025, pad=0.01, format=PercentFormatter(1.0, decimals=0))
    cb.ax.tick_params(colors=T.SILVER_DIM, labelsize=7)
    cb.outline.set_edgecolor(T.PANEL_EDGE)
    _header(fig, f"Monthly returns - {name} - {split}", "BLACK = WORST MONTH · GOLD = BEST · VALUES PRINTED IN EACH CELL")
    fig.subplots_adjust(top=_top(fig), left=0.06, right=0.97, bottom=0.08)
    return _save(fig, out / f"monthly_{name}_{split}.png")


def trade_markers(results: dict, goog: pd.DataFrame, split: str, out: Path, name: str = "combined") -> Path:
    r = results[(name, True)]
    px = goog["close"].reindex(r.equity.index)
    fig, ax = _fig(12, 5)
    ax.plot(px.index, px, color=T.SILVER_DIM, linewidth=1, label="GOOG adjusted close")
    f = r.fills
    if len(f):
        buys = f[f["side"] == "BUY"]
        sig_exit = f[(f["side"] == "SELL") & (f["source"] == "signal")]
        risk_exit = f[(f["side"] == "SELL") & (f["source"] != "signal")]
        ax.scatter(buys["date"], px.reindex(buys["date"]), marker="^", s=55, color=T.GOLD, edgecolor=T.BG,
                   linewidth=1.5, zorder=3, label=f"Entry ({len(buys)})")
        ax.scatter(sig_exit["date"], px.reindex(sig_exit["date"]), marker="v", s=55,
                   color=T.SERIES["buy_and_hold_GOOG"]["color"], edgecolor=T.BG, linewidth=1.5, zorder=3,
                   label=f"Policy exit ({len(sig_exit)})")
        ax.scatter(risk_exit["date"], px.reindex(risk_exit["date"]), marker="X", s=60,
                   color=T.SERIES["buy_and_hold_QQQ"]["color"], edgecolor=T.BG, linewidth=1.2, zorder=4,
                   label=f"Risk exit: stop / breaker ({len(risk_exit)})")
    ax.set_yscale("log")
    ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"${v:,.0f}"))
    ax.yaxis.set_minor_formatter(NullFormatter())
    _dates(ax)
    leg = ax.legend(loc="upper left", frameon=True, labelcolor=T.SILVER, fontsize=7.5)
    leg.get_frame().set(facecolor=T.BG, edgecolor=T.PANEL_EDGE)
    _header(fig, f"Trades on price - {name} - {split}", "MARKERS AT THE FILL DATE (NEXT OPEN AFTER THE SIGNAL)")
    fig.subplots_adjust(top=_top(fig), left=0.07, right=0.98, bottom=0.1)
    return _save(fig, out / f"trades_{name}_{split}.png")


def all_charts(split_out: dict[str, Any], split: str, out: Path) -> list[Path]:
    """Same contract and file names as the frozen ``src.backtest.charts.all_charts``."""
    out.mkdir(parents=True, exist_ok=True)
    res, bench = split_out["results"], split_out["benchmarks"]
    return [equity_overview(res, bench, split, out), strategy_grid(res, bench, split, out),
            drawdown_chart(res, bench, split, out), monthly_heatmap(res, split, out),
            trade_markers(res, split_out["inputs"].goog, split, out)]
