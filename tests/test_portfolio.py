"""Phase 10 portfolio simulator: hand-calculated examples (cash, holdings, costs, equity),
delisting, rebalance timing, corporate actions, sizing and caps, portfolio risk rules, reports.
SYNTHETIC data only; no strategy is run on real data and no performance is looked at.

Hand arithmetic uses the configured costs written out as literals (independent of CostModel):
  buy fill = open x 1.0006 (1 bp spread + 5 bp slippage), commission 0.0001 x notional;
  sell fill = open x 0.9994, commission 0.0001 x notional.
"""

from __future__ import annotations

import copy

import numpy as np
import pandas as pd
import pytest

from src.config import load_config
from src.data.calendar import trading_sessions
from src.portfolio import report, sizing
from src.portfolio.config import PortfolioConfigError, load_portfolio_config
from src.portfolio.engine import CorporateAction, run_portfolio
from src.portfolio.risk import BUY, SELL, Order, PortfolioRiskEngine
from src.backtest.costs import CostModel

CFG = load_config()
IMP, COM = 0.0006, 0.0001
BUY_PS = lambda p: p * (1 + IMP) * (1 + COM)   # noqa: E731  cash per share bought
SELL_PS = lambda p: p * (1 - IMP) * (1 - COM)  # noqa: E731  cash per share sold


def pcfg(**over):
    base = {"cash_buffer_pct": 0.02, "rebalance": {"frequency": "monthly", "on_start": True},
            "selection": {"method": "top_n", "top_n": 2, "exit_on_drop": True},
            "sizing": {"method": "equal_weight", "max_position_pct": 0.5},
            "risk": {"max_position_pct": 0.5, "max_group_pct": 1.0, "max_total_exposure_pct": 1.0,
                     "max_daily_loss_pct": 0.50, "max_drawdown_pct": 0.90}}
    for k, v in over.items():
        base[k] = {**base[k], **v} if isinstance(v, dict) and k in base else v
    return load_portfolio_config(overrides=base)


def flat(dates, px_open, px_close=None):
    px_close = px_open if px_close is None else px_close
    o = pd.Series(px_open, index=dates, dtype=float) if np.isscalar(px_open) else pd.Series(px_open, index=dates)
    c = pd.Series(px_close, index=dates, dtype=float) if np.isscalar(px_close) else pd.Series(px_close, index=dates)
    return pd.DataFrame({"open": o, "high": np.maximum(o, c), "low": np.minimum(o, c), "close": c, "volume": 1e6})


D = trading_sessions(pd.Timestamp("2021-03-08"), pd.Timestamp("2021-03-15"))   # 6 sessions, no month end


# ---------------------------------------------------------------- 1. cash, holdings, costs, equity
def test_hand_calculated_two_asset_portfolio():
    """Decision day 03-08 (close), fills 03-09 (open), prices move at the 03-09 close."""
    a = flat(D, 100.0, [100, 110, 110, 110, 110, 110])
    b = flat(D, 50.0, [50, 40, 40, 40, 40, 40])
    c = flat(D, 20.0)
    scores = pd.DataFrame({"A": 3.0, "B": 2.0, "C": 1.0}, index=D)
    res = run_portfolio({"A": a, "B": b, "C": c}, scores, D[1], D[-1], CFG, pcfg())

    # sizing at the 03-08 close: investable 100,000 x 0.98 = 98,000; 49,000 each
    qa = int(49_000 // BUY_PS(100))        # 489
    qb = int(49_000 // BUY_PS(50))         # 979
    assert (qa, qb) == (489, 979)
    assert res.orders[["decided", "ticker", "side", "qty"]].values.tolist() == [
        [D[0], "A", BUY, 489], [D[0], "B", BUY, 979]]
    # fills at the 03-09 open
    f = res.fills.set_index("ticker")
    assert f.loc["A", "date"] == D[1] and f.loc["A", "fill"] == pytest.approx(100.06)
    assert f.loc["B", "fill"] == pytest.approx(50.03)
    assert f.loc["A", "commission"] == pytest.approx(489 * 100.06 * 0.0001)
    cash = 100_000 - 489 * 100.06 * 1.0001 - 979 * 50.03 * 1.0001
    assert cash == pytest.approx(2081.499129, abs=1e-6)
    assert res.cash.loc[D[1]] == pytest.approx(cash, abs=1e-9)
    assert res.shares.loc[D[1]].to_dict() == {"A": 489, "B": 979, "C": 0}
    # equity: decision day = capital; then mark to market at the close
    assert res.equity.loc[D[0]] == 100_000
    assert res.equity.loc[D[1]] == pytest.approx(cash + 489 * 110 + 979 * 40, abs=1e-9)
    # last day: valued net of the cost of selling
    assert res.equity.iloc[-1] == pytest.approx(cash + 489 * SELL_PS(110) + 979 * SELL_PS(40), abs=1e-9)
    # no rebalance inside the window (no month end): only the start decision
    assert res.rebalances == [D[0]]


def test_interest_on_cash_uses_previous_session_rate():
    a = flat(D, 100.0)
    scores = pd.DataFrame({"A": np.nan}, index=D)              # nothing eligible: all cash
    rf = pd.Series(5.0, index=D)
    res = run_portfolio({"A": a}, scores, D[1], D[-1], CFG, pcfg(), rf=rf)
    assert res.equity.iloc[-1] == pytest.approx(100_000 * (1 + 0.05 / 252) ** 5)
    assert report.interest(res) == pytest.approx(res.equity.iloc[-1] - 100_000)


# ---------------------------------------------------------------- 2. delisting
def test_delisting_liquidates_at_last_close_with_a_note():
    a = flat(D[:3], 100.0, [100, 100, 80])                         # last trading day 03-10, close 80
    b = flat(D, 50.0)
    scores = pd.DataFrame({"A": 3.0, "B": 2.0}, index=D)
    res = run_portfolio({"A": a, "B": b}, scores, D[1], D[-1], CFG, pcfg(),
                        actions=[CorporateAction(D[2], "A", "delisting")])
    qa = 489
    assert res.shares.loc[D[2], "A"] == qa and res.shares.loc[D[3], "A"] == 0
    liq = res.fills[res.fills["reason"] == "delisting"]
    assert len(liq) == 1 and liq.iloc[0]["date"] == D[3] and liq.iloc[0]["ref_price"] == 80
    assert liq.iloc[0]["fill"] == pytest.approx(80 * 0.9994)
    n = res.notes[res.notes["kind"] == "delisting_liquidation"]
    assert len(n) == 1 and "last available close 80" in n.iloc[0]["message"]
    cash_before = res.cash.loc[D[2]]
    assert res.cash.loc[D[3]] == pytest.approx(cash_before + qa * SELL_PS(80), abs=1e-9)


def test_missing_bar_without_delisting_record_is_never_silent():
    a = flat(D[:3], 100.0)                                         # data simply stops, no corporate action
    b = flat(D, 50.0)
    res = run_portfolio({"A": a, "B": b}, pd.DataFrame({"A": 3.0, "B": 2.0}, index=D), D[1], D[-1], CFG, pcfg())
    stale = res.notes[(res.notes["kind"] == "stale_price") & (res.notes["ticker"] == "A")]
    assert stale["date"].tolist() == list(D[3:])                    # every day it is missing
    assert res.shares.loc[D[-1], "A"] == 489                        # still held, valued at the last close


def test_order_for_a_ticker_delisted_before_the_fill_is_cancelled_with_a_note():
    a = flat(D[:1], 100.0)                                         # last trading day = decision day
    b = flat(D, 50.0)
    res = run_portfolio({"A": a, "B": b}, pd.DataFrame({"A": 3.0, "B": 2.0}, index=D), D[1], D[-1], CFG, pcfg(),
                        actions=[CorporateAction(D[0], "A", "delisting")])
    assert "A" not in set(res.fills["ticker"])
    assert ((res.notes["kind"] == "order_cancelled") & (res.notes["ticker"] == "A")).sum() == 1


# ---------------------------------------------------------------- 3. rebalance timing
M = trading_sessions(pd.Timestamp("2021-03-24"), pd.Timestamp("2021-04-09"))


def test_rebalance_decided_at_month_end_close_fills_next_open_only():
    """Scores flip on 03-29 (not a rebalance date) and again on 03-31 (month end)."""
    a, b = flat(M, 100.0), flat(M, 100.0)
    s = pd.DataFrame({"A": 2.0, "B": 1.0}, index=M)
    s.loc["2021-03-29":"2021-03-30", ["A", "B"]] = [1.0, 2.0]       # B leads briefly: ignored, no rebalance
    s.loc["2021-03-31":, ["A", "B"]] = [1.0, 2.0]                   # B leads at the month end: switch
    res = run_portfolio({"A": a, "B": b}, s, M[1], M[-1], CFG, pcfg(selection={"top_n": 1}))
    assert res.rebalances == [M[0], pd.Timestamp("2021-03-31")]
    o = res.orders
    assert o["decided"].tolist() == [M[0], pd.Timestamp("2021-03-31"), pd.Timestamp("2021-03-31")]
    sw = res.fills[res.fills["date"] > M[1]]
    assert sw["date"].unique().tolist() == [pd.Timestamp("2021-04-01")]  # next open, not the same close
    assert sw["side"].tolist() == [SELL, BUY] and sw["ticker"].tolist() == ["A", "B"]
    assert (res.shares.loc[:"2021-03-31", "A"].iloc[1:] > 0).all() and res.shares.loc["2021-04-01", "B"] > 0


def test_weekly_daily_and_every_n_schedules():
    from src.portfolio.schedule import rebalance_dates
    assert list(rebalance_dates(M, {"frequency": "weekly"})) == list(pd.to_datetime(
        ["2021-03-26", "2021-04-01", "2021-04-09"]))                 # Good Friday 04-02: Thursday ends the week
    assert list(rebalance_dates(M, {"frequency": "daily"})) == list(M)
    assert list(rebalance_dates(M, {"frequency": "every_n_sessions", "every_n_sessions": 5})) == list(M[::5])


def test_month_end_comes_from_the_exchange_calendar_not_the_data():
    from src.portfolio.schedule import rebalance_dates
    cut = M[M <= pd.Timestamp("2021-03-29")]                        # data ends mid-month
    assert list(rebalance_dates(cut, {"frequency": "monthly"})) == []


# ---------------------------------------------------------------- 4. corporate actions
def test_unadjusted_split_and_dividend_are_applied_explicitly():
    px = [100, 100, 50, 50, 50, 50]                               # 2:1 split, ex-date 03-10
    a = flat(D, px)
    acts = [CorporateAction(D[2], "A", "split", 2.0), CorporateAction(D[3], "A", "cash_dividend", 0.25)]
    res = run_portfolio({"A": a}, pd.DataFrame({"A": 1.0}, index=D), D[1], D[-1], CFG,
                        pcfg(prices_adjusted=False, selection={"top_n": 1}, sizing={"max_position_pct": 0.5}), actions=acts)
    q = int(49_000 // BUY_PS(100))
    assert res.shares.loc[D[1], "A"] == q and res.shares.loc[D[2], "A"] == 2 * q
    assert res.equity.loc[D[2]] == pytest.approx(res.equity.loc[D[1]], abs=1e-9)   # no jump from the split
    assert res.cash.loc[D[3]] - res.cash.loc[D[2]] == pytest.approx(2 * q * 0.25)
    kinds = res.notes["kind"].tolist()
    assert "split_applied" in kinds and "dividend_applied" in kinds


def test_split_with_fraction_pays_cash_in_lieu():
    a = flat(D, [90, 90, 60, 60, 60, 60])                          # 3:2 split
    res = run_portfolio({"A": a}, pd.DataFrame({"A": 1.0}, index=D), D[1], D[-1], CFG,
                        pcfg(prices_adjusted=False, selection={"top_n": 1}),
                        actions=[CorporateAction(D[2], "A", "split", 1.5)])
    q = res.shares.loc[D[1], "A"]
    assert res.shares.loc[D[2], "A"] == int(q * 1.5)
    lieu = res.cash_flows[res.cash_flows["kind"] == "cash_in_lieu"]["amount"].sum()
    assert lieu == pytest.approx((q * 1.5 - int(q * 1.5)) * 60)


def test_adjusted_prices_log_actions_without_changing_holdings():
    a = flat(D, 100.0)
    acts = [CorporateAction(D[2], "A", "split", 2.0), CorporateAction(D[3], "A", "cash_dividend", 0.25)]
    res = run_portfolio({"A": a}, pd.DataFrame({"A": 1.0}, index=D), D[1], D[-1], CFG, pcfg(selection={"top_n": 1}),
                        actions=acts)
    assert res.shares["A"].iloc[1:].nunique() == 1 and res.cash.iloc[1:].nunique() == 1
    assert set(res.notes["kind"]) == {"split_logged", "cash_dividend_logged"}


def test_unknown_corporate_action_is_refused():
    with pytest.raises(ValueError, match="unknown corporate action"):
        run_portfolio({"A": flat(D, 1.0)}, pd.DataFrame({"A": 1.0}, index=D), D[1], D[-1], CFG, pcfg(),
                      actions=[CorporateAction(D[2], "A", "spinoff", 1.0)])


# ---------------------------------------------------------------- 5. selection and sizing
def test_selection_top_n_top_quantile_and_ties():
    s = pd.Series({"A": 1.0, "B": 3.0, "C": 3.0, "D": np.nan, "E": 0.5})
    assert sizing.select(s, {"method": "top_n", "top_n": 2}) == ["B", "C"]          # tie broken by name
    assert sizing.select(s, {"method": "top_quantile", "top_quantile": 0.5}) == ["B", "C"]   # ceil(0.5 x 4)
    assert sizing.select(s, {"method": "top_quantile", "top_quantile": 0.3}) == ["B", "C"]   # ceil(1.2) = 2
    assert sizing.select(s, {"method": "top_n", "top_n": 10}) == ["B", "C", "A", "E"]


def test_cap_redistributes_then_leaves_cash():
    w = sizing.cap_weights({"a": 0.6, "b": 0.3, "c": 0.1}, 0.4)
    assert w == pytest.approx({"a": 0.4, "b": 0.4, "c": 0.2})
    w = sizing.cap_weights({"a": 0.5, "b": 0.5}, 0.3)
    assert w == pytest.approx({"a": 0.3, "b": 0.3})                 # 40% stays in cash


def test_group_cap_scales_the_group_only():
    w = sizing.cap_groups({"a": 0.3, "b": 0.3, "c": 0.4}, {"a": "tech", "b": "tech", "c": "energy"}, 0.4)
    assert w == pytest.approx({"a": 0.2, "b": 0.2, "c": 0.4})


def test_volatility_scaled_weights_are_inverse_volatility():
    idx = trading_sessions(pd.Timestamp("2020-01-02"), pd.Timestamp("2020-06-30"))
    rng = np.random.default_rng(3)
    lo = pd.DataFrame({"close": 100 * np.exp(np.cumsum(rng.normal(0, 0.01, len(idx))))}, index=idx)
    hi = pd.DataFrame({"close": 100 * np.exp(np.cumsum(rng.normal(0, 0.02, len(idx))))}, index=idx)
    p = pcfg(sizing={"method": "volatility_scaled", "vol_lookback": 60, "max_position_pct": 1.0},
             risk={"max_position_pct": 1.0})
    w, _ = sizing.target_weights(["L", "H"], {"L": lo, "H": hi}, {}, p)
    vl, vh = sizing.volatility(lo["close"], 60), sizing.volatility(hi["close"], 60)
    assert w["L"] / w["H"] == pytest.approx(vh / vl) and sum(w.values()) == pytest.approx(1.0)
    w, notes = sizing.target_weights(["L"], {"L": lo.iloc[:30]}, {}, p)
    assert w == {"L": 0.0} and notes                                 # too short: cash, with a note


def test_exit_on_drop_false_keeps_the_holding():
    a, b = flat(M, 100.0), flat(M, 100.0)
    s = pd.DataFrame({"A": 2.0, "B": 1.0}, index=M)
    s.loc["2021-03-31":, ["A", "B"]] = [1.0, 2.0]
    res = run_portfolio({"A": a, "B": b}, s, M[1], M[-1], CFG,
                        pcfg(selection={"top_n": 1, "exit_on_drop": False}))
    assert res.shares.loc["2021-04-01", "A"] == res.shares.loc["2021-03-31", "A"] > 0
    assert res.shares.loc["2021-04-01", "B"] > 0
    assert (res.notes["kind"] == "kept").sum() == 1


def test_invalid_config_is_refused():
    for bad in ({"cash_buffer_pct": 1.5}, {"rebalance": {"frequency": "hourly"}},
                {"selection": {"method": "best"}}, {"sizing": {"max_position_pct": 0.9}}):
        with pytest.raises(PortfolioConfigError):
            pcfg(**bad)


# ---------------------------------------------------------------- 6. portfolio risk engine
RISK = {"max_position_pct": 0.3, "max_group_pct": 0.5, "max_total_exposure_pct": 0.8,
        "max_daily_loss_pct": 0.03, "max_drawdown_pct": 0.25}
T0 = pd.Timestamp("2021-03-10")


def eng(**over):
    return PortfolioRiskEngine({**RISK, **over}, CostModel.from_config(CFG), {"A": "g1", "B": "g1", "C": "g2"})


def test_position_cap_cuts_the_buy_and_logs_it():
    e = eng()
    out = e.review(T0, [Order(T0, "A", BUY, 400, "r")], {}, {"A": 100.0}, 100_000, 100_000)
    assert out[0].qty == 300                                         # 30% of 100,000 at 100
    r = e.rejections[0]
    assert r["rule"] == "position_cap" and r["kept_qty"] == 300 and r["qty"] == 400


def test_group_cap_and_total_exposure():
    e = eng()
    out = e.review(T0, [Order(T0, "B", BUY, 300, "r")], {"A": 300}, {"A": 100.0, "B": 100.0}, 70_000, 100_000)
    assert out[0].qty == 200 and e.rejections[-1]["rule"] == "group_cap"           # g1: 50% - 30%
    e = eng()
    out = e.review(T0, [Order(T0, "C", BUY, 300, "r")], {"A": 300, "B": 200}, {"A": 100.0, "B": 100.0, "C": 100.0},
                   50_000, 100_000)
    assert out[0].qty == 300 and not e.rejections
    out = e.review(T0, [Order(T0, "C", BUY, 300, "r")], {"A": 300, "B": 200, "D": 100},
                   {"A": 100.0, "B": 100.0, "C": 100.0, "D": 100.0}, 40_000, 100_000)
    assert out[0].qty == 200 and e.rejections[-1]["rule"] == "total_exposure"     # 80% - 60%


def test_insufficient_cash_and_sells_first():
    e = eng(max_position_pct=1.0, max_group_pct=1.0, max_total_exposure_pct=1.0)
    orders = [Order(T0, "C", BUY, 100, "r"), Order(T0, "A", SELL, 50, "r")]
    out = e.review(T0, orders, {"A": 50}, {"A": 100.0, "C": 100.0}, 1_000.0, 6_000.0)
    cash_after = 1_000 + 50 * SELL_PS(100)
    assert [o.side for o in out] == [SELL, BUY] and out[1].qty == int(cash_after // BUY_PS(100))
    assert e.rejections[-1]["rule"] == "insufficient_cash"


def test_daily_loss_halt_blocks_buys_that_day_only():
    e = eng()
    e.mark(T0 - pd.Timedelta(days=1), 100_000)
    e.mark(T0, 96_900)                                               # -3.1%
    out = e.review(T0, [Order(T0, "A", BUY, 10, "r"), Order(T0, "B", SELL, 5, "r")], {"B": 5},
                   {"A": 100.0, "B": 100.0}, 50_000, 96_900)
    assert [o.side for o in out] == [SELL] and e.rejections[-1]["rule"] == "daily_loss_halt"
    nxt = T0 + pd.Timedelta(days=1)
    e.mark(nxt, 96_900)
    assert e.review(nxt, [Order(nxt, "A", BUY, 10, "r")], {}, {"A": 100.0}, 50_000, 96_900)[0].qty == 10


def test_drawdown_breaker_liquidates_and_stays_tripped():
    idx = trading_sessions(pd.Timestamp("2021-03-01"), pd.Timestamp("2021-03-31"))
    crash = np.r_[np.full(5, 100.0), np.full(len(idx) - 5, 60.0)]
    a = flat(idx, crash)
    res = run_portfolio({"A": a}, pd.DataFrame({"A": 1.0}, index=idx), idx[1], idx[-1], CFG,
                        pcfg(selection={"top_n": 1}, sizing={"max_position_pct": 0.9},
                             risk={"max_position_pct": 0.9, "max_drawdown_pct": 0.25, "max_daily_loss_pct": 0.9},
                             rebalance={"frequency": "daily"}))
    trip = res.events[res.events["event"] == "drawdown_breaker_tripped"]
    assert len(trip) == 1 and trip.iloc[0]["date"] == idx[5]
    sell = res.fills[res.fills["reason"] == "risk:drawdown_breaker"]
    assert sell["date"].tolist() == [idx[6]]
    assert (res.shares.loc[idx[6]:, "A"] == 0).all()                  # never re-bought
    assert set(res.rejections["rule"]) == set()                       # no buy is even proposed after the trip


# ---------------------------------------------------------------- 7. reports
def _random_world(seed=0, n=5):
    idx = trading_sessions(pd.Timestamp("2019-01-02"), pd.Timestamp("2020-12-31"))
    rng = np.random.default_rng(seed)
    bars = {}
    for k in range(n):
        c = 50 * np.exp(np.cumsum(rng.normal(0.0002, 0.015, len(idx))))
        o = c * np.exp(rng.normal(0, 0.004, len(idx)))
        bars[f"T{k}"] = flat(idx, o, c)
    scores = pd.DataFrame(rng.normal(size=(len(idx), n)), index=idx, columns=list(bars))
    return idx, bars, scores


def test_contributions_plus_interest_reconcile_to_equity_exactly():
    idx, bars, scores = _random_world()
    bars["T4"] = bars["T4"].loc[:"2020-06-30"]
    acts = [CorporateAction(pd.Timestamp("2020-06-30"), "T4", "delisting")]
    rf = pd.Series(1.5, index=idx)
    res = run_portfolio(bars, scores, idx[20], idx[-1], CFG, pcfg(selection={"top_n": 3}, sizing={"max_position_pct": 0.4},
                                                                  risk={"max_position_pct": 0.4}),
                        actions=acts, rf=rf, groups={"T0": "x", "T1": "x"})
    total = report.contribution(res)["contribution"].sum() + report.interest(res)
    assert total == pytest.approx(res.equity.iloc[-1] - res.initial_capital, abs=1e-6)


def test_exposure_turnover_holding_periods():
    idx, bars, scores = _random_world(1)
    res = run_portfolio(bars, scores, idx[20], idx[-1], CFG, pcfg(selection={"top_n": 2}))
    ex = report.exposure(res)
    assert ex.iloc[0] == 0 and 0.9 < ex.iloc[2] <= 0.98 + 1e-9        # buffer 2%
    to = report.turnover(res)
    assert len(to["per_rebalance"]) == len(res.rebalances) and (to["per_rebalance"]["one_way_turnover"] >= 0).all()
    hp = report.holding_periods(res)
    assert (hp["sessions"] > 0).all() and set(hp["status"]) <= {"open", "closed"}
    # each closed episode starts with a BUY fill and ends with a SELL fill on those dates
    for r in hp[hp["status"] == "closed"].itertuples():
        f = res.fills[res.fills["ticker"] == r.ticker]
        assert ((f["date"] == r.opened) & (f["side"] == BUY)).any() and ((f["date"] == r.closed) & (f["side"] == SELL)).any()
    s = report.summary(res)
    assert s["positions_max"] <= 2 and s["rebalances"] == len(res.rebalances)


def test_positions_never_exceed_caps_at_decision_prices():
    idx, bars, scores = _random_world(2, n=8)
    groups = {f"T{k}": ("g1" if k < 4 else "g2") for k in range(8)}
    p = pcfg(selection={"top_n": 6}, sizing={"max_position_pct": 0.15}, risk={"max_position_pct": 0.2, "max_group_pct": 0.35})
    res = run_portfolio(bars, scores, idx[20], idx[-1], CFG, p, groups=groups)
    for d in res.rebalances:
        nxt = res.equity.index[res.equity.index.get_loc(d) + 1]
        held = res.shares.loc[nxt]
        px = {t: bars[t]["close"].loc[d] for t in held.index}
        eq = res.equity.loc[d]
        assert all(held[t] * px[t] <= 0.2 * eq + 1e-6 for t in held.index)
        for g in ("g1", "g2"):
            assert sum(held[t] * px[t] for t in held.index if groups[t] == g) <= 0.35 * eq + 1e-6
