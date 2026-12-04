"""ONYX MERIDIAN - command-line entry point.

Usage:
    python main.py data        # Phase 1: download, clean, validate, log, report
    python main.py signals     # Phase 2: signal statistics on the DEVELOPMENT split only
    python main.py policy      # Phase 3: decision-policy and data-rule counts, DEVELOPMENT split only
    python main.py stress      # Phase 3: run every synthetic risk stress scenario
    python main.py freeze --reason "..."   # Phase 4: record config + code hashes
    python main.py backtest    # Phase 4: development + validation backtests (locked set NOT touched)
    python main.py multiticker # Phase 5: same frozen system on 23 tickers, development + validation only
    python main.py dashboard   # rebuild the dashboard from saved results (no backtests re-run)
    python main.py report      # Phase 8: final standalone HTML report (+ freeze #3 percentile changes)
    python main.py ai-review   # Phase 6: Claude's plain-English review of SAVED results (needs ai.enabled + key)
    python main.py validation-status         # Phase 7: which systems passed validation (from saved results)
    python main.py paper run [--refresh]     # Phase 7: process new sessions (default research_only)
    python main.py paper status | approve ID | reject ID | kill | release   (--reason "...")
    streamlit run src/dashboard/app.py       # Phase 7 control page: kill switch + approval queue

Research and simulation tool only. No live trading. No broker connection.
"""

from __future__ import annotations

import argparse
import sys
from typing import Any

from src.config import DISCLAIMER, load_config


def cmd_data(args: argparse.Namespace) -> int:
    """Phase 1 data pipeline."""
    from src.data.pipeline import regenerate_quality_report, run_phase1

    cfg = load_config(args.config)
    if getattr(args, "report_only", False):
        tickers = list(cfg["universe"]) if args.universe else None
        name = "data_quality_universe.md" if args.universe else "data_quality.md"
        result = regenerate_quality_report(cfg, tickers, name)
        print(result["text"])
        print(f"Report rebuilt from stored files (no download): {result['report_path']}")
        return 0
    if args.universe:
        result = run_phase1(cfg, tickers=list(cfg["universe"]), report_name="data_quality_universe.md")
    else:
        result = run_phase1(cfg)
    print(result["text"])
    print(f"Report saved to {result['report_path']}")
    failed = [t for t, r in result["reports"].items() if not r.passed]
    if failed:
        print(f"VALIDATION ERRORS in: {failed}", file=sys.stderr)
        return 1
    return 0


def cmd_signals(args: argparse.Namespace) -> int:
    """Phase 2: run every strategy on the development split and print signal counts.

    Only the development slice is passed to the strategies; validation and locked
    test rows are never loaded into them. No performance numbers are produced.
    """
    from src.data.pipeline import load_processed
    from src.data.splits import development_slice, split_bounds
    from src.strategies.registry import build_all
    from src.strategies.base import WARMUP_REASON

    cfg = load_config(args.config)
    ticker = cfg["data"]["primary_ticker"]
    full = load_processed(cfg, ticker)
    bounds = split_bounds(full.index, cfg)
    dev = development_slice(full, cfg)
    del full
    d0, d1 = bounds["development"]
    print(f"{ticker} DEVELOPMENT split only: {d0.date()} -> {d1.date()} ({len(dev):,} sessions)")
    print("Validation and locked test data were not passed to any strategy.\n")
    hdr = (f"{'strategy':<24}{'warm-up':>8}{'long days':>10}{'% long':>8}{'% long*':>8}"
           f"{'bearish':>9}{'flat':>7}{'sig chg':>9}{'pos chg':>9}")
    print(hdr)
    print("-" * len(hdr))
    for strat in build_all(cfg):
        out = strat.generate(dev)
        warm = int((out["reason"] == WARMUP_REASON).sum())
        long_days = int((out["signal"] == 1).sum())
        bear = int((out["signal"] == -1).sum())
        flat = len(out) - long_days - bear
        sig_chg = int((out["signal"].diff().fillna(0) != 0).sum())
        pos_chg = int((out["target_position"].diff().fillna(0) != 0).sum())
        tag = " (daily approx, excl.)" if strat.exclude_from_headline else (
            " (variant)" if strat.variant_of else "")
        print(f"{(strat.name + tag):<24.24}{warm:>8}{long_days:>10}{long_days / len(out):>8.1%}"
              f"{long_days / max(1, len(out) - warm):>8.1%}{bear:>9}{flat:>7}{sig_chg:>9}{pos_chg:>9}")
    print("\n% long = long days / all development days; % long* = excluding warm-up days.")
    print("sig chg = days the signal value changed; pos chg = days target_position changed "
          "(entries + exits, long/flat).")
    print("No performance figures are computed in Phase 2.")
    return 0


def cmd_policy(args: argparse.Namespace) -> int:
    """Phase 3: decision-policy counts and risk DATA-rule checks on the development split.

    Equity-based rules (stop-loss, daily loss, drawdown) need a portfolio and are
    exercised by the backtester in Phase 4; no performance numbers here.
    """
    from src.data.pipeline import load_processed
    from src.data.splits import development_slice, split_bounds
    from src.engine.decision_policy import DecisionPolicy
    from src.engine.signal_engine import run_signal_engine, to_wide
    from src.risk.risk_engine import RiskEngine
    from src.strategies.registry import build_all

    cfg = load_config(args.config)
    ticker = cfg["data"]["primary_ticker"]
    full = load_processed(cfg, ticker)
    d0, d1 = split_bounds(full.index, cfg)["development"]
    dev = development_slice(full, cfg)
    del full
    print(f"{ticker} DEVELOPMENT split only: {d0.date()} -> {d1.date()} ({len(dev):,} sessions)\n")
    signals = run_signal_engine(dev, build_all(cfg))
    pol = DecisionPolicy(cfg)
    cond = pol.evaluate(signals)
    path = pol.target_path(cond)
    live = cond["all_live"]
    holding = path.astype(bool)
    print(f"Voters ({len(pol.rules.voters)}): {', '.join(pol.rules.voters)}")
    print(f"Rules (locked config): enter if long votes >= {pol.rules.min_long_votes}, avg long strength >= "
          f"{pol.rules.min_avg_strength}, exit votes <= {pol.rules.max_exit_votes}; "
          f"exit if exit votes >= {pol.rules.min_exit_votes}\n")
    rows = [
        ("sessions before all 9 voters are live", int((~live).sum())),
        ("sessions with all voters live", int(live.sum())),
        ("entry condition met", int(cond["entry_condition"].sum())),
        ("no-trade: conflict (votes ok, > max exit votes)", int(cond["conflict"].sum())),
        ("exit condition met", int(cond["exit_condition"].sum())),
        ("policy-only path: sessions long (no risk engine)", int(holding.sum())),
        ("policy-only path: entries", int((path.diff() == 1).sum())),
        ("policy-only path: exits", int((path.diff() == -1).sum())),
        ("hold zone: long, no entry/exit condition", int((holding & ~cond["entry_condition"]
                                                        & ~cond["exit_condition"]).sum())),
        ("hold zone with ZERO long votes", int((holding & (cond["long_votes"] == 0)).sum())),
    ]
    for label, n in rows:
        print(f"  {label:<52}{n:>7}")

    eng = RiskEngine(cfg)
    wide = to_wide(signals, "signal")
    voters = list(pol.rules.voters)
    counts: dict[str, list[str]] = {}
    entry_days = cond.index[cond["entry_condition"]]
    for d in entry_days:
        for rule, _, _ in eng.check_data(ticker, dev, d, voters, wide.loc[d, voters].to_dict()):
            counts.setdefault(rule, []).append(str(d.date()))
    print(f"\nRisk DATA rules on the {len(entry_days)} entry-condition sessions "
          "(what would be rejected regardless of portfolio):")
    if not counts:
        print("  none triggered")
    for rule, dates in counts.items():
        print(f"  {rule:<14}{len(dates):>4}  e.g. {', '.join(dates[:6])}")
    print("\nNo performance figures are computed in Phase 3.")
    return 0


def cmd_stress(args: argparse.Namespace) -> int:
    """Phase 3: run every synthetic risk stress scenario and print what each rule did."""
    from src.risk.stress_scenarios import run_all

    for r in run_all(load_config(args.config)):
        print(f"=== {r.name}  [{r.rule}] ===")
        print(f"    scenario: {r.description}")
        for line in r.log:
            print(f"    {line}")
        print()
    print("Synthetic data, no costs: these show rule behaviour only, not performance.")
    return 0


def cmd_freeze(args: argparse.Namespace) -> int:
    """Record a config + code freeze (written reason required)."""
    from src.backtest.freeze import freeze, verify_freeze

    load_config(args.config)  # validate first
    rec = freeze(args.reason)
    print(f"Frozen at {rec['frozen_at_utc']} (git {rec['git_commit'][:10]})")
    print(f"  config hash: {rec['config_hash']}")
    print(f"  code hash:   {rec['code_hash']} over {len(rec['code_files'])} files")
    print(f"  reason:      {rec['reason']}")
    assert verify_freeze()["ok"]
    return 0


def cmd_backtest(args: argparse.Namespace) -> int:
    """Phase 4 on development + validation only. Refuses to run unless frozen.

    Runs the FROZEN pipeline through ``reporting.capture`` (pass-through hooks only)
    so the premium charts and the interactive dashboard are produced as well.
    """
    from src.config import PROJECT_ROOT
    from src.reporting.capture import run_and_capture

    cfg = load_config(args.config)
    res = run_and_capture(cfg, args.seeds, args.procs, PROJECT_ROOT / "reports" / "phase4",
                          audit_path=PROJECT_ROOT / cfg["logging"]["audit_db"],
                          registry_path=PROJECT_ROOT / "metadata" / "run_registry.json")
    print(f"Report: {res['run']['out_dir'] / 'phase4_results.md'}")
    print(f"Dashboard: {res['dashboard']}")
    from datetime import datetime, timezone

    from src.data.splits import split_bounds
    from src.logging_utils.audit_log import AuditLog, new_run_id
    from src.logging_utils.backtest_audit import log_window
    from src.multiticker.phase5 import phase4_dev_start

    audit = AuditLog(PROJECT_ROOT / cfg["logging"]["audit_db"],
                     run_id=new_run_id("phase4_signals"))
    b = split_bounds(None, cfg)
    for key, period, start in (("dev", "development", phase4_dev_start(cfg)),
                               ("val", "validation", b["validation"][0])):
        inp = res["run"][key]["inputs"]
        n = log_window(audit, ticker=cfg["data"]["primary_ticker"], signals=inp.signals, cond=inp.cond,
                       start=start, end=b[period][1], period=period)
        print(f"Audit log: {period} {n['signals']:,} signals, {n['decisions']:,} policy evaluations")
    audit.close()
    return 0


def cmd_multiticker(args: argparse.Namespace) -> int:
    """Phase 5. Refuses to run unless every frozen file matches the latest freeze."""
    from src.config import PROJECT_ROOT
    from src.multiticker.phase5 import goog_random_from_phase4, phase4_dev_start, run
    from src.multiticker.runner import require_frozen

    cfg = load_config(args.config)
    require_frozen()
    p4 = PROJECT_ROOT / "reports" / "phase4" / "phase4_results.json"
    res = run(cfg, PROJECT_ROOT / "reports" / "phase5", seeds=args.seeds, procs=args.procs,
              dev_start=phase4_dev_start(cfg), goog_phase4_random=goog_random_from_phase4(p4) if p4.exists() else None,
              audit_path=PROJECT_ROOT / cfg["logging"]["audit_db"],
              registry_path=PROJECT_ROOT / "metadata" / "run_registry.json")
    print(f"Report: {PROJECT_ROOT / 'reports' / 'phase5' / 'phase5_results.md'}")
    return 0


def cmd_dashboard(args: argparse.Namespace) -> int:
    """Rebuild the dashboard (and the Phase 4 interpretation note) from saved results."""
    from src.config import PROJECT_ROOT
    from src.reporting.rebuild import rebuild

    cfg = load_config(args.config)
    print(f"Dashboard: {rebuild(PROJECT_ROOT / 'reports', PROJECT_ROOT / cfg['logging']['audit_db'])}")
    return 0


def cmd_report(args: argparse.Namespace) -> int:
    """Phase 8: rebuild the dashboard, compare percentiles across freeze #3, write the final HTML report."""
    import json

    from src.config import PROJECT_ROOT
    from src.operations import load_operations
    from src.reporting import final_report, percentile_changes
    from src.reporting.rebuild import rebuild

    cfg = load_config(args.config)
    ops = load_operations(cfg)
    rep = PROJECT_ROOT / "reports"
    (rep / "final").mkdir(parents=True, exist_ok=True)
    arch = rep / "archive_pre_freeze3"
    if (arch / "phase4" / "dashboard_data.json").exists() and (arch / "phase5" / "phase5_results.json").exists():
        cmp = percentile_changes.compare(arch / "phase4" / "dashboard_data.json", rep / "phase4" / "dashboard_data.json",
                                         arch / "phase5" / "phase5_results.json", rep / "phase5" / "phase5_results.json")
        (rep / "final" / "freeze3_percentile_changes.json").write_text(json.dumps(cmp, indent=1) + "\n")
        (rep / "final" / "freeze3_percentile_changes.md").write_text(percentile_changes.markdown(cmp))
        s = cmp["summary"]
        print(f"Freeze #3 percentile changes: {s['changed']} of {s['percentiles_total_return']} changed; main results "
              f"identical: {not cmp['main_result_differences']}")
    print(f"Dashboard: {rebuild(rep, PROJECT_ROOT / cfg['logging']['audit_db'])}")
    inputs = final_report.load_inputs(PROJECT_ROOT, cfg, ops)
    out = final_report.write(rep / "final" / "onyx_meridian_report.html", **inputs)
    print(f"Final report: {out} ({out.stat().st_size // 1024:,} KB)")
    return 0


def cmd_ai_review(args: argparse.Namespace) -> int:
    """Phase 6: AI review of the saved Phase 4 + 5 results (falls back gracefully when off)."""
    import json

    from src.ai.analyst import Analyst
    from src.ai.context import backtest_facts
    from src.config import PROJECT_ROOT
    from src.logging_utils.audit_log import AuditLog, new_run_id
    from src.operations import load_operations

    cfg = load_operations(load_config(args.config))
    rep = PROJECT_ROOT / "reports"
    p4, p5 = rep / "phase4" / "dashboard_data.json", rep / "phase5" / "phase5_results.json"
    facts = backtest_facts(json.loads(p4.read_text()) if p4.exists() else None,
                           json.loads(p5.read_text()) if p5.exists() else None)
    audit = AuditLog(PROJECT_ROOT / cfg["logging"]["audit_db"], run_id=new_run_id("ai_review"))
    res = Analyst(cfg, audit=audit).backtest_review(facts)
    audit.close()
    out = rep / "phase6"
    out.mkdir(parents=True, exist_ok=True)
    payload = {"status": res.status, "detail": res.detail, "model_requested": cfg["ai"]["model"],
               "model_served": res.model_served, "audit_call_id": res.call_id, "facts": facts,
               "review": res.data.model_dump() if res.ok else None}
    (out / "ai_backtest_review.json").write_text(json.dumps(payload, indent=1, default=str) + "\n")
    print(f"AI review: {res.status} ({res.detail}); model served: {res.model_served}")
    print(res.data.plain_english_review if res.ok else res.display())
    print(f"Deterministic verdict - systems that beat buy-and-hold: {facts['beat_buy_and_hold'] or 'none'}")
    return 0


def cmd_validation_status(args: argparse.Namespace) -> int:
    """Phase 7: write metadata/validation_status.json from the saved Phase 4 + 5 results."""
    import json

    from src.config import PROJECT_ROOT
    from src.operations import load_operations
    from src.paper.validation_status import build_status

    cfg = load_operations(load_config(args.config))
    rep = PROJECT_ROOT / "reports"
    st = build_status(rep / "phase4" / "dashboard_data.json", rep / "phase5" / "phase5_results.json")
    out = PROJECT_ROOT / cfg["paper"]["validation_status"]
    out.write_text(json.dumps(st, indent=2) + "\n")
    print(st["criterion"])
    for s, r in st["systems"].items():
        e = r["evidence"]
        print(f"  {s:26s} {r['status'].upper():7s} validation (breaker OFF) {e['validation_total_return_breaker_off']:+.1%} "
              f"vs B&H GOOG {e['buy_and_hold_GOOG']:+.1%}; Phase 5 beat {e['phase5_tickers_beaten']}/{e['phase5_tickers']}")
    print(f"Written to {out}")
    return 0


def _paper(args: argparse.Namespace):
    from src.config import PROJECT_ROOT
    from src.logging_utils.audit_log import AuditLog, new_run_id
    from src.operations import load_operations
    from src.paper.store import PaperStore

    cfg = load_operations(load_config(args.config))
    audit = AuditLog(PROJECT_ROOT / cfg["logging"]["audit_db"], run_id=new_run_id(f"paper_{args.paper_cmd}"))
    store = PaperStore(PROJECT_ROOT / cfg["paper"]["account_db"], audit, cfg["backtest"]["initial_capital"])
    return cfg, audit, store


def cmd_paper(args: argparse.Namespace) -> int:
    """Phase 7 paper trading (simulated only; no broker connection exists)."""
    import hashlib
    import json
    import subprocess

    from src.backtest.freeze import config_hash
    from src.config import PROJECT_ROOT
    from src.paper.store import PaperStoreError

    cfg, audit, store = _paper(args)
    actor = "cli"
    try:
        if args.paper_cmd == "kill":
            n = store.set_kill_switch(True, actor, args.reason)
            print(f"Kill switch ON. {n} open policy order(s) cancelled.")
        elif args.paper_cmd == "release":
            store.set_kill_switch(False, actor, args.reason)
            print("Runtime kill switch OFF (config kill switches, if any, stay in force).")
        elif args.paper_cmd in ("approve", "reject"):
            o = store.decide(args.order_id, args.paper_cmd == "approve", actor, args.reason)
            print(f"Order {o['id']}: {o['status']}")
        elif args.paper_cmd == "run":
            from src.ai.analyst import Analyst
            from src.paper.paper_runner import PaperRunner

            if args.refresh:
                from src.data.pipeline import run_phase1
                res = run_phase1(cfg, tickers=[cfg["paper"]["ticker"], "^IRX"], report_name="data_quality_paper.md")
                if any(not r.passed for r in res["reports"].values()):
                    print("Data refresh failed validation; nothing processed.")
                    return 1
            ops_path = PROJECT_ROOT / "config" / "operations.yaml"
            try:
                commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=PROJECT_ROOT, text=True).strip()
            except Exception:
                commit = "unknown"
            audit.log_config_snapshot(config_hash=config_hash(), config={k: v for k, v in cfg.items()
                                                                          if not k.startswith("_")},
                                      operations_hash=hashlib.sha256(ops_path.read_bytes()).hexdigest(),
                                      operations={"ai": cfg["ai"], "paper": cfg["paper"]}, code_version=commit)
            runner = PaperRunner(cfg, store, audit, analyst=Analyst(cfg, audit=audit))
            results = runner.run()
            st = runner.policy_state()
            print(f"Mode: {runner.mode} | system: {runner.system} | orders allowed: {st['orders_allowed']}"
                  + ("" if st["orders_allowed"] else f" ({st['why_not']})"))
            if not results:
                bars, _ = runner.loader(cfg, runner.ticker)
                print(f"No new session to process: latest bar {bars.index[-1].date()}; paper trading starts after "
                      f"the locked test end {runner.locked_end.date()} and never replays a session.")
            for r in results:
                print(f"{r.session_date.date()}  action={r.action:5s} outcome={r.outcome}  equity={r.equity:,.2f}  "
                      f"AI={r.ai_status}  ({r.reason})")
        else:  # status
            acc, k = store.account(), store.kill_switch()
            print(json.dumps({"mode": cfg["paper"]["autonomy_mode"], "kill_switch_runtime": k,
                              "kill_switch_config": cfg["paper"]["kill_switch"], "account": acc | {"risk_state": None},
                              "positions": store.positions(), "pending_approvals": store.pending_approvals()},
                             indent=1, default=str))
    except PaperStoreError as e:
        print(f"Refused: {e}")
        return 2
    finally:
        audit.close()
    return 0


def build_parser() -> argparse.ArgumentParser:
    """CLI definition."""
    p = argparse.ArgumentParser(description="ONYX MERIDIAN - research & paper-trading system")
    p.add_argument("--config", default=None, help="path to settings.yaml")
    sub = p.add_subparsers(dest="command", required=True)
    dp = sub.add_parser("data", help="Phase 1: download, clean, validate data")
    dp.add_argument("--universe", action="store_true", help="Phase 5: the 20-ticker universe instead")
    dp.add_argument("--report-only", action="store_true",
                    help="rebuild the data-quality report from the stored files (no download, no data change)")
    dp.set_defaults(func=cmd_data)
    sub.add_parser("signals", help="Phase 2: signal counts on the development split only"
                   ).set_defaults(func=cmd_signals)
    sub.add_parser("policy", help="Phase 3: policy and data-rule counts, development split only"
                   ).set_defaults(func=cmd_policy)
    sub.add_parser("stress", help="Phase 3: synthetic risk stress scenarios").set_defaults(func=cmd_stress)
    fp = sub.add_parser("freeze", help="Phase 4: record config + code hashes")
    fp.add_argument("--reason", required=True, help="written reason for this freeze")
    fp.set_defaults(func=cmd_freeze)
    bp = sub.add_parser("backtest", help="Phase 4: development + validation backtests")
    bp.add_argument("--seeds", type=int, default=1000, help="random-entry seeds per system and period")
    bp.add_argument("--procs", type=int, default=4, help="worker processes for the random baseline")
    bp.set_defaults(func=cmd_backtest)
    mp_ = sub.add_parser("multiticker", help="Phase 5: multi-ticker robustness (development + validation)")
    mp_.add_argument("--seeds", type=int, default=200, help="random-entry seeds per ticker/system/period/breaker")
    mp_.add_argument("--procs", type=int, default=4)
    mp_.set_defaults(func=cmd_multiticker)
    sub.add_parser("dashboard", help="rebuild the dashboard from saved results").set_defaults(func=cmd_dashboard)
    sub.add_parser("ai-review", help="Phase 6: AI review of saved results").set_defaults(func=cmd_ai_review)
    sub.add_parser("report", help="Phase 8: final standalone HTML report").set_defaults(func=cmd_report)
    sub.add_parser("validation-status", help="Phase 7: pass/fail per system from saved results"
                   ).set_defaults(func=cmd_validation_status)
    pp = sub.add_parser("paper", help="Phase 7: paper trading (simulated only)")
    psub = pp.add_subparsers(dest="paper_cmd", required=True)
    pr = psub.add_parser("run", help="process new sessions")
    pr.add_argument("--refresh", action="store_true", help="download and validate the latest data first")
    psub.add_parser("status", help="account, kill switch, approval queue")
    for name in ("approve", "reject"):
        a = psub.add_parser(name)
        a.add_argument("order_id", type=int)
        a.add_argument("--reason", default="")
    for name in ("kill", "release"):
        psub.add_parser(name).add_argument("--reason", required=True)
    pp.set_defaults(func=cmd_paper)
    from src.auth import cli as auth_cli
    auth_cli.add_user_parser(sub)
    sub.choices["users"].set_defaults(func=auth_cli.cmd_users)
    sub.choices["serve"].set_defaults(func=auth_cli.cmd_serve)
    from src.scheduling import daily
    daily.add_parser(sub)
    return p


def _run_record(args: argparse.Namespace) -> tuple[Any, dict[str, Any]]:
    """Open the audit log and describe this run (config hash, freezes, locked calls, git commit)."""
    import hashlib
    import json
    import subprocess
    from datetime import datetime, timezone

    from src.backtest.freeze import config_hash
    from src.config import PROJECT_ROOT
    from src.logging_utils.audit_log import AuditLog, new_run_id, set_parent_run

    cfg = load_config(args.config)
    root = PROJECT_ROOT / "metadata"
    ops = PROJECT_ROOT / "config" / "operations.yaml"
    locked = root / "locked_test_log.json"
    try:
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=PROJECT_ROOT, text=True).strip()
    except Exception:
        commit = "unknown"
    cmd = args.command + (f" {args.paper_cmd}" if getattr(args, "paper_cmd", None) else "")
    run_id = new_run_id(f"cli_{cmd.replace(' ', '_')}")
    set_parent_run(run_id)   # every audit row written by this command links back to this run (audit fix H2)
    audit = AuditLog(PROJECT_ROOT / cfg["logging"]["audit_db"], run_id=run_id)
    rec = {"command": cmd, "config_hash": config_hash(),
           "operations_hash": hashlib.sha256(ops.read_bytes()).hexdigest() if ops.exists() else None,
           "freezes": len(json.loads((root / "freeze_log.json").read_text())) if (root / "freeze_log.json").exists() else 0,
           "locked_calls": len(json.loads(locked.read_text())) if locked.exists() else 0, "code_version": commit}
    return audit, rec


def main(argv: list[str] | None = None) -> int:
    """Entry point. Every command is recorded in the audit log's ``runs`` table (start + end)."""
    args = build_parser().parse_args(argv)
    print(f"ONYX MERIDIAN - {DISCLAIMER}\n")
    audit, rec = _run_record(args)
    audit.log_run(event="start", status=None, detail={"argv": argv if argv is not None else sys.argv[1:]}, **rec)
    status, code = "error", 1
    try:
        code = int(args.func(args))
        status = "ok" if code == 0 else f"exit {code}"
        return code
    finally:
        audit.log_run(event="end", status=status, detail={"exit_code": code}, **rec)
        from src.logging_utils.audit_log import set_parent_run
        set_parent_run(None)


if __name__ == "__main__":
    raise SystemExit(main())
