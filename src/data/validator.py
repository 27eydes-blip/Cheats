"""Data quality checks. The validator REPORTS; it never modifies or deletes data.

Severities:
    ERROR   - data must not be used until resolved (downstream phases refuse it).
    WARNING - likely data problem; review.
    FLAG    - needs manual review (e.g. extreme moves); data kept untouched.
    INFO    - noteworthy fact (corporate actions, known events).
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from src.data.calendar import trading_sessions

SEVERITIES = ("ERROR", "WARNING", "FLAG", "INFO")


@dataclass
class Issue:
    """One validation finding."""

    check: str
    severity: str
    detail: str
    date: str | None = None


@dataclass
class ValidationReport:
    """All findings for one ticker."""

    ticker: str
    asset_type: str
    rows: int
    first_date: str | None
    last_date: str | None
    issues: list[Issue] = field(default_factory=list)

    @property
    def passed(self) -> bool:
        """True when there are no ERROR-severity issues."""
        return not any(i.severity == "ERROR" for i in self.issues)

    def counts(self) -> dict[str, int]:
        """Number of issues per severity."""
        return {s: sum(1 for i in self.issues if i.severity == s) for s in SEVERITIES}

    def by_check(self, check: str) -> list[Issue]:
        """Issues raised by a given check."""
        return [i for i in self.issues if i.check == check]

    def to_dict(self) -> dict[str, Any]:
        """JSON-serialisable summary."""
        return {"ticker": self.ticker, "asset_type": self.asset_type, "rows": self.rows,
                "first_date": self.first_date, "last_date": self.last_date,
                "passed": self.passed, "counts": self.counts(),
                "issues": [asdict(i) for i in self.issues]}


def _d(ts: pd.Timestamp) -> str:
    return str(pd.Timestamp(ts).date())


def validate(df: pd.DataFrame, ticker: str, asset_type: str, vcfg: dict[str, Any],
             calendar: str = "XNYS", latest_completed: pd.Timestamp | None = None) -> ValidationReport:
    """Run every applicable check on a processed table.

    Args:
        df: Processed frame (see ``cleaner.clean``).
        ticker: Symbol.
        asset_type: ``"equity"`` or ``"rate"``.
        vcfg: The ``validation`` section of the config.
        calendar: Exchange calendar name.
        latest_completed: Latest completed session, for the staleness check.
    """
    rep = ValidationReport(ticker=ticker, asset_type=asset_type, rows=len(df),
                           first_date=_d(df.index.min()) if len(df) else None,
                           last_date=_d(df.index.max()) if len(df) else None)
    if df.empty:
        rep.issues.append(Issue("empty", "ERROR", "no rows"))
        return rep

    check_duplicates(df, rep)
    check_missing_values(df, rep)
    check_calendar(df, rep, calendar, asset_type)
    if latest_completed is not None:
        check_staleness(df, rep, calendar, latest_completed, int(vcfg["max_staleness_sessions"]))
    if asset_type == "rate":
        check_rate_values(df, rep)
    else:
        check_nonpositive_prices(df, rep)
        check_zero_volume(df, rep)
        check_ohlc_consistency(df, rep, float(vcfg["ohlc_tolerance"]))
        check_extreme_moves(df, rep, float(vcfg["extreme_move_threshold"]))
        check_low_volume(df, rep, float(vcfg["low_volume_ratio"]), int(vcfg["low_volume_lookback"]))
        check_adj_factor(df, rep, float(vcfg["adj_factor_tolerance"]))
        check_yahoo_adj_close(df, rep, float(vcfg["adj_close_crosscheck_tolerance"]))
        check_split_continuity(df, rep, int(vcfg["split_window_sessions"]),
                               float(vcfg["extreme_move_threshold"]))
        report_dividends(df, rep)
    check_known_events(df, rep, vcfg.get("known_events", {}).get(ticker, []))
    return rep


def check_duplicates(df: pd.DataFrame, rep: ValidationReport) -> None:
    """Duplicate session dates (ERROR)."""
    for d in df.index[df.index.duplicated()].unique():
        rep.issues.append(Issue("duplicate_dates", "ERROR", "date appears more than once", _d(d)))


def check_missing_values(df: pd.DataFrame, rep: ValidationReport) -> None:
    """NaNs in core columns (ERROR)."""
    core = [c for c in ("open", "high", "low", "close", "volume") if c in df.columns]
    nan_rows = df[core].isna().any(axis=1)
    for d in df.index[nan_rows]:
        cols = [c for c in core if pd.isna(df.at[d, c])]
        rep.issues.append(Issue("missing_values", "ERROR", f"NaN in {cols}", _d(d)))


def check_calendar(df: pd.DataFrame, rep: ValidationReport, calendar: str, asset_type: str) -> None:
    """Missing exchange sessions, and rows on non-session dates.

    For equities, a missing session is a WARNING. Rate series follow the bond
    market calendar (closed on some NYSE sessions), so gaps are INFO.
    """
    sessions = trading_sessions(df.index.min(), df.index.max(), calendar)
    missing = sessions.difference(df.index)
    sev = "INFO" if asset_type == "rate" else "WARNING"
    for d in missing:
        rep.issues.append(Issue("missing_session", sev, f"{calendar} session with no row", _d(d)))
    extra = df.index.difference(sessions)
    for d in extra:
        rep.issues.append(Issue("non_session_date", "WARNING",
                                f"row on a date that is not a {calendar} session", _d(d)))


def check_staleness(df: pd.DataFrame, rep: ValidationReport, calendar: str,
                    latest_completed: pd.Timestamp, max_sessions: int) -> None:
    """Latest row older than ``max_sessions`` completed sessions (WARNING)."""
    last = df.index.max()
    lc = pd.Timestamp(latest_completed)
    if last >= lc:
        rep.issues.append(Issue("staleness", "INFO", f"up to date through {_d(last)}"))
        return
    behind = len(trading_sessions(last, lc, calendar)) - 1
    sev = "WARNING" if behind > max_sessions else "INFO"
    rep.issues.append(Issue("staleness", sev,
                            f"last row {_d(last)} is {behind} session(s) behind {_d(lc)}"))


def check_nonpositive_prices(df: pd.DataFrame, rep: ValidationReport) -> None:
    """Zero or negative prices in any price column (ERROR)."""
    cols = [c for c in ("open", "high", "low", "close", "raw_open", "raw_high", "raw_low", "raw_close")
            if c in df.columns]
    bad = (df[cols] <= 0).any(axis=1)
    for d in df.index[bad]:
        cols_bad = [c for c in cols if df.at[d, c] <= 0]
        rep.issues.append(Issue("nonpositive_price", "ERROR", f"<= 0 in {cols_bad}", _d(d)))


def check_zero_volume(df: pd.DataFrame, rep: ValidationReport) -> None:
    """Zero volume on a trading day (WARNING)."""
    if "volume" not in df.columns:
        return
    for d in df.index[df["volume"] <= 0]:
        rep.issues.append(Issue("zero_volume", "WARNING", "volume is zero", _d(d)))


def check_ohlc_consistency(df: pd.DataFrame, rep: ValidationReport, tol: float) -> None:
    """High below Low/Open/Close, or Low above Open/Close (WARNING)."""
    h, l, o, c = df["high"], df["low"], df["open"], df["close"]
    upper = np.maximum(o, c)
    lower = np.minimum(o, c)
    bad = (h < l * (1 - tol)) | (h < upper * (1 - tol)) | (l > lower * (1 + tol))
    for d in df.index[bad]:
        r = df.loc[d]
        rep.issues.append(Issue("ohlc_inconsistent", "WARNING",
                                f"O={r['open']:.4f} H={r['high']:.4f} L={r['low']:.4f} C={r['close']:.4f}",
                                _d(d)))


def check_extreme_moves(df: pd.DataFrame, rep: ValidationReport, threshold: float) -> None:
    """|adjusted close-to-close return| > threshold: FLAG for manual review, never deleted."""
    ret = df["close"].pct_change()
    if ret.notna().any():
        top = ret.abs().idxmax()
        rep.issues.append(Issue("largest_move", "INFO",
                                f"largest |adjusted daily return| = {ret[top]:+.2%} "
                                f"(threshold {threshold:.0%})", _d(top)))
    for d in ret.index[ret.abs() > threshold]:
        rep.issues.append(Issue("extreme_move", "FLAG",
                                f"adjusted close-to-close return {ret[d]:+.2%} (> {threshold:.0%}); "
                                "kept, manual review required", _d(d)))


def check_low_volume(df: pd.DataFrame, rep: ValidationReport, ratio: float, lookback: int) -> None:
    """Volume below ``ratio`` x trailing median (prior ``lookback`` sessions): FLAG."""
    if "volume" not in df.columns or ratio <= 0:
        return
    med = df["volume"].shift(1).rolling(lookback, min_periods=max(5, lookback // 5)).median()
    bad = (df["volume"] > 0) & (df["volume"] < ratio * med)
    for d in df.index[bad]:
        rep.issues.append(Issue("abnormally_low_volume", "FLAG",
                                f"volume {df.at[d, 'volume']:,.0f} vs trailing median {med[d]:,.0f}",
                                _d(d)))


def check_adj_factor(df: pd.DataFrame, rep: ValidationReport, tol: float) -> None:
    """Dividend adjustment factor sanity (WARNING).

    ``adj_factor`` must lie in (0, 1 + tol] and must not DECREASE through time
    by more than ``tol`` (relative): back-adjustment only scales earlier prices
    down. Decreases below ``tol`` are source rounding noise and are ignored.
    """
    if "adj_factor" not in df.columns:
        return
    f = df["adj_factor"]
    for d in f.index[(f <= 0) | (f > 1 + tol)]:
        rep.issues.append(Issue("adj_factor_range", "WARNING", f"adj_factor {f[d]:.6f} outside (0, 1]", _d(d)))
    rel_drop = -(f.diff() / f.shift(1))
    for d in rel_drop.index[rel_drop > tol]:
        rep.issues.append(Issue("adj_factor_decrease", "WARNING",
                                f"adj_factor fell {rel_drop[d]:.2e} (relative) vs previous session", _d(d)))


def check_yahoo_adj_close(df: pd.DataFrame, rep: ValidationReport, tol: float) -> None:
    """Our dividend-adjusted close vs Yahoo's ``Adj Close`` (WARNING beyond ``tol``).

    Always adds one INFO line with the maximum relative difference observed.
    """
    if "adj_close_yahoo" not in df.columns:
        return
    rel = (df["close"] / df["adj_close_yahoo"] - 1.0).abs()
    bad = rel[rel > tol]
    for d in bad.index[:50]:
        rep.issues.append(Issue("adj_close_crosscheck", "WARNING",
                                f"our adjusted close differs from Yahoo Adj Close by {rel[d]:.2e}", _d(d)))
    if len(bad) > 50:
        rep.issues.append(Issue("adj_close_crosscheck", "WARNING", f"... {len(bad) - 50} more dates"))
    rep.issues.append(Issue("adj_close_crosscheck", "INFO",
                            f"max relative difference vs Yahoo Adj Close = {rel.max():.2e} "
                            f"(tolerance {tol:.0e})"))


def check_split_continuity(df: pd.DataFrame, rep: ValidationReport, window: int,
                           threshold: float) -> None:
    """Prove each split is correctly adjusted (revised 2026-12-02, client-approved).

    An unadjusted ratio-r split produces a one-day "cliff" of ``1/r - 1`` (-33% for
    3:2, -50% for 2:1, -95% for 20:1). For each split:

    * ERROR (adjustment failure) only if the split day - or the session either side,
      which catches a mis-dated adjustment - shows a split-sized cliff: an adjusted
      return with the cliff's sign, larger than ``threshold`` in size, and within
      ``threshold`` of the cliff itself.
    * FLAG (manual review) if any other |adjusted return| within ``window`` sessions
      exceeds ``threshold``: a large REAL move near a split (e.g. INTC, October 1987
      crash) is kept and flagged, not mistaken for an adjustment error.
    * INFO if the cliff itself is no larger than ``threshold`` (e.g. GOOG's 1.00275
      adjustment): too small to verify by price continuity; reported for the record.

    Previous rule (until 2026-12-02): ERROR whenever any |adjusted return| within
    ``window`` sessions exceeded ``threshold``. It falsely failed INTC's 1987-10-29
    split, ten days after the 1987 crash.
    """
    if "splits" not in df.columns:
        return
    ret = df["close"].pct_change()
    pos = {d: i for i, d in enumerate(df.index)}
    for d in df.index[df["splits"].fillna(0) > 0]:
        ratio = float(df.at[d, "splits"])
        i = pos[d]
        cliff = 1.0 / ratio - 1.0
        prev_close = df["raw_close"].iloc[i - 1] if i > 0 else np.nan
        naive = (df["raw_close"].iloc[i] / ratio) / prev_close - 1 if i > 0 else np.nan
        base = (f"split ratio {ratio:g}: unadjusted cliff would be {cliff:+.2%} "
                f"(raw series would show {naive:+.2%} on this date)")
        if abs(cliff) <= threshold:
            rep.issues.append(Issue("split_continuity", "INFO",
                                    base + f"; cliff not larger than {threshold:.0%}, too small to verify "
                                    "by price continuity", _d(d)))
            continue
        failed = []
        for j in (i - 1, i, i + 1):
            if 1 <= j < len(ret):
                r = float(ret.iloc[j])
                if np.sign(r) == np.sign(cliff) and abs(r) > threshold and abs(r - cliff) <= threshold:
                    failed.append((df.index[j], r))
        if failed:
            where = ", ".join(f"{_d(x)} {r:+.2%}" for x, r in failed)
            mis = any(x != d for x, _ in failed)
            rep.issues.append(Issue("split_continuity", "ERROR",
                                    base + f"; split-sized move in the ADJUSTED series: {where}"
                                    + (" (adjacent day: adjustment possibly MIS-DATED)" if mis else "")
                                    + " -> ADJUSTMENT FAILURE", _d(d)))
            continue
        win = ret.iloc[max(1, i - window): i + window + 1]
        big = win[win.abs() > threshold]
        if len(big):
            rep.issues.append(Issue("split_continuity", "FLAG",
                                    base + "; no split-sized cliff, adjustment OK, but large move(s) within "
                                    f"+/-{window} sessions: " + ", ".join(f"{_d(x)} {r:+.2%}" for x, r in big.items())
                                    + " -> real market move? manual review", _d(d)))
        else:
            rep.issues.append(Issue("split_continuity", "INFO",
                                    base + f"; max |adjusted return| within +/-{window} sessions = "
                                    f"{float(win.abs().max()):.2%} -> adjustment OK", _d(d)))


def report_dividends(df: pd.DataFrame, rep: ValidationReport) -> None:
    """Summarise cash dividends (INFO)."""
    if "dividends" not in df.columns:
        return
    div = df["dividends"].fillna(0)
    n = int((div > 0).sum())
    if n:
        first = _d(div[div > 0].index.min())
        rep.issues.append(Issue("dividends", "INFO",
                                f"{n} cash dividend(s), first on {first}; reflected in adjusted prices"))


def check_rate_values(df: pd.DataFrame, rep: ValidationReport) -> None:
    """Rate series: negative values are INFO (possible), absurd values are WARNING."""
    c = df["close"]
    for d in c.index[c < 0]:
        rep.issues.append(Issue("negative_rate", "INFO", f"rate {c[d]:.3f}%", _d(d)))
    for d in c.index[c > 25]:
        rep.issues.append(Issue("implausible_rate", "WARNING", f"rate {c[d]:.3f}%", _d(d)))


def check_known_events(df: pd.DataFrame, rep: ValidationReport, events: list[dict[str, Any]]) -> None:
    """Configured known events (e.g. GOOG 2014 share-class change)."""
    for ev in events:
        d = pd.Timestamp(ev["date"])
        present = d in df.index
        rep.issues.append(Issue("known_event", ev.get("severity", "INFO"),
                                " ".join(str(ev["note"]).split())
                                + ("" if present else " [date not in data]"), _d(d)))
