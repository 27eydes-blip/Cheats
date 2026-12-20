"""The monthly report's "Here's what to fix" list, written for an office manager, not an IT person.

Every item comes from something Sentinel recorded. Items are ranked:

  1 "Fix today"       something may be wrong right now, or protection is not working;
  2 "Fix this month"  protection had gaps, or something is unproven;
  3 "When you can"    good practice.

Each item says what is wrong, why it matters, and what to do, in plain words. The exact command or
dashboard page for the IT contact is kept apart in ``for_it``, so the main text stays non-technical.
"""

from __future__ import annotations

import json
import time
from dataclasses import asdict, dataclass
from typing import Any

from sentinel.config import Config
from sentinel.db import Database
from sentinel.logutil import swallowed
from sentinel.monthly import bounds

FIX_TODAY, THIS_MONTH, WHEN_YOU_CAN = 1, 2, 3
RANK_LABEL = {FIX_TODAY: "Fix today", THIS_MONTH: "Fix this month", WHEN_YOU_CAN: "When you can"}


@dataclass
class FixItem:
    rank: int
    title: str
    why: str
    do: str
    for_it: str = ""
    key: str = ""

    @property
    def label(self) -> str:
        return RANK_LABEL[self.rank]

    def as_dict(self) -> dict[str, Any]:
        return {**asdict(self), "label": self.label}


def _plural(n: int, one: str, many: str | None = None) -> str:
    return f"{n} {one if n == 1 else (many or one + 's')}"


def build(cfg: Config, db: Database, d: Any, now: float | None = None) -> list[FixItem]:
    """The ranked list for one report (``d`` is security_report.ReportData)."""
    now = time.time() if now is None else now
    a, b = bounds(d.month)
    m = d.metrics
    items: list[FixItem] = []

    def add(rank: int, key: str, title: str, why: str, do: str, for_it: str = "") -> None:
        items.append(FixItem(rank, title, why, do, for_it, key))

    # ---- fix today -----------------------------------------------------------------------------
    from sentinel.response.isolation import is_isolated

    iso = is_isolated(cfg)
    if iso:
        add(FIX_TODAY, "isolated", "This computer is cut off from the network",
            "Sentinel did this on purpose because it saw signs of ransomware. While it is cut off, it cannot "
            "spread to other computers, but it also cannot send warnings or reach the internet.",
            "Call your IT contact now. Leave the computer on and do not plug it back into the network yourself.",
            "Investigate, then: sentinel response restore-network (as administrator). Isolated since "
            f"{iso.get('at')}.")
    inc = db.query("SELECT * FROM response_incidents WHERE at>=? AND at<? AND corroborated=1 ORDER BY id", (a, b))
    acted = [r for r in inc if r["status"] in ("acted", "alert only", "cooldown")]
    if acted:
        add(FIX_TODAY, "ransomware", f"Sentinel saw signs of ransomware ({_plural(len(acted), 'time')})",
            "Decoy files and many other files were changed at the same moment. That is how ransomware behaves.",
            "Call your IT contact today. Ask them to check this computer and to confirm your backups are intact.",
            "sentinel response status (incidents " + ", ".join(f"#{r['id']}" for r in acted[:5]) + ")")
    if m.get("canary"):
        names = sorted({str(r[2]).replace("\\", "/").rsplit("/", 1)[-1] for r in d.canary})[:3]
        add(FIX_TODAY, "decoy", f"Something touched a decoy file ({_plural(m['canary'], 'time')})",
            "Decoy files are fake documents that nobody in the office has a reason to open. When one is opened or "
            "changed, it can mean someone is snooping, or that ransomware has started.",
            "Ask your staff whether anyone opened " + (", ".join(f'"{n}"' for n in names) or "a decoy file")
            + ". If nobody did, call your IT contact today.",
            "Dashboard, Canaries page; the alert names the program and user when the system allows it.")
    if m.get("flagged_open"):
        add(FIX_TODAY, "flagged", f"{_plural(m['flagged_open'], 'dangerous-looking file')} still on this computer",
            "Sentinel found files that look harmful, but they were not locked away.",
            "Ask your IT contact to review them this week and either lock them away or mark them safe.",
            "Dashboard, Scans page: quarantine or allowlist each one.")
    try:
        from sentinel.alerts.health import delivery_problems

        if delivery_problems(cfg, db, now)["loud"] or m.get("alerts_failed"):
            add(FIX_TODAY, "alerts_failing", "Warnings are not reaching you",
                "Sentinel tried to send warnings by email or text message and they did not get through. If "
                "something happens, nobody will be told.",
                "Ask your IT contact to fix the email or text settings and send a test message.",
                "sentinel doctor; sentinel alerts test-send, then sentinel alerts confirm CODE")
    except Exception:  # noqa: BLE001
        swallowed("fix list: alert delivery")
    from sentinel import keystore

    if keystore.blocked_state(db):
        add(FIX_TODAY, "key", "Sentinel cannot lock dangerous files away right now",
            "The key it uses to lock away (quarantine) harmful files is missing.",
            "Ask your IT contact to restore the quarantine key.", "docs/SHIELD_OPERATIONS.md, 'Quarantine key'")
    try:
        from sentinel import audit

        if not audit.verify(db).ok:
            add(FIX_TODAY, "audit", "Sentinel's record book shows signs of tampering",
                "Sentinel keeps a tamper-evident log of everything it does. A check found entries that were "
                "changed or removed.",
                "Call your IT contact today: someone may have tried to cover their tracks.",
                "sentinel audit verify")
    except Exception:  # noqa: BLE001
        swallowed("fix list: audit")

    if not m.get("scans") and all(u["percent"] is None for u in d.uptime):
        add(FIX_TODAY, "nothing_running", "Sentinel was not protecting this computer",
            "No scan ran and no watcher was running this month.",
            "Ask your IT contact to set Sentinel to start automatically with the computer.",
            "sentinel service install; sentinel schedule add ...")
    # ---- fix this month ------------------------------------------------------------------------
    target = cfg.reports.uptime_target
    canaries = bool(db.query_one("SELECT COUNT(*) n FROM canaries WHERE active=1")["n"])
    for u in d.uptime:
        if u["percent"] is not None and u["percent"] < target and (u["name"] != "canary-watcher" or canaries):
            add(THIS_MONTH, f"uptime:{u['name']}", f"Protection was off part of the time ({u['label'].lower()})",
                f"It was running {u['percent']:.1f}% of the month (the goal is {target:g}%). While it is off, nothing "
                "is being watched.",
                "Keep the computer on (or asleep, not shut down) and ask your IT contact to make Sentinel start "
                "automatically.", "sentinel service install" + (" --scheduler" if u["name"] == "scheduler" else ""))
    if canaries and d.uptime and d.uptime[0]["percent"] is None:
        add(THIS_MONTH, "canary_never", "The decoy-file watcher never ran this month",
            "Decoy files only help if something is watching them.",
            "Ask your IT contact to start the decoy watcher as a service.", "sentinel service install")
    if m.get("runs_bad"):
        add(THIS_MONTH, "runs", f"{_plural(m['runs_bad'], 'scheduled scan')} failed or were missed",
            "Scans that do not run cannot find anything.",
            "Leave the computer on overnight, or ask your IT contact to move the scan to office hours.",
            "Dashboard, Schedules page")
    try:
        from sentinel.alerts.health import real_channels, test_send_status

        if not real_channels(cfg):
            add(THIS_MONTH, "alerts_off", "Warnings only go to a file on this computer",
                "Email and text-message warnings are not set up, so you only find out about problems by opening "
                "the dashboard.",
                "Ask your IT contact to set up email or text-message warnings.", "sentinel setup, step 5")
        else:
            unproven = [ch for ch, st in test_send_status(cfg, db).items() if st["state"] != "confirmed"]
            if unproven:
                add(THIS_MONTH, "alerts_unproven", "Nobody has confirmed that warnings actually arrive",
                    "Sentinel is set to send warnings by " + " and ".join(unproven) + ", but no test message has "
                    "been confirmed as received.",
                    "Ask your IT contact to send a test warning, and tell them when it arrives on your phone or email.",
                    "docs/sentinel/FIRST-REAL-SEND.md")
    except Exception:  # noqa: BLE001
        swallowed("fix list: real sends")
    would = [r for r in inc if r["status"] == "dry run"]
    if would:
        add(THIS_MONTH, "dry_run_hits", f"Automatic response would have acted {_plural(len(would), 'time')}",
            "It is in test mode, so it only wrote down what it would have done.",
            "Ask your IT contact to look at what it would have done before switching test mode off.",
            "sentinel response status")
    for w in d.websites:
        if w["cert_valid"] is False or (w["cert_days"] is not None and w["cert_days"] <= 14):
            add(THIS_MONTH, f"cert:{w['domain']}", f"Your website's security certificate needs renewing ({w['domain']})",
                "When it runs out, visitors see a security warning instead of your site.",
                "Ask whoever hosts your website to renew it (or check automatic renewal).")
        if w["uptime"] is not None and w["uptime"] < target:
            add(THIS_MONTH, f"site:{w['domain']}", f"Your website was down at times ({w['domain']})",
                f"It answered {w['uptime']}% of the checks.", "Ask your website host about the outages.")
        if w["email_grade"] == "poor":
            add(THIS_MONTH, f"email:{w['domain']}", f"Anyone can send email pretending to be you ({w['domain']})",
                "Your email domain has no protection against forged messages (no SPF or DMARC).",
                "Ask your email provider to turn on SPF, DKIM and DMARC for your domain.")

    # ---- when you can --------------------------------------------------------------------------
    if m.get("quarantined"):
        add(WHEN_YOU_CAN, "quarantine", f"Look over {_plural(m['quarantined'], 'locked-away file')}",
            "They are encrypted and harmless where they are.",
            "Nothing urgent. If staff are missing a file they need, ask your IT contact whether it is one of these.",
            "Dashboard, Quarantine page")
    if not cfg.response.enabled:
        add(WHEN_YOU_CAN, "response_off", "Consider turning on automatic response (in test mode first)",
            "Today Sentinel only warns you. It can also step in when it sees ransomware, for example by stopping "
            "the program or cutting the computer off the network.",
            "Ask your IT contact about turning it on in test mode for a few weeks.", "docs/sentinel/RESPONSE.md")
    for w in d.websites:
        if w["email_grade"] == "partial":
            add(WHEN_YOU_CAN, f"email2:{w['domain']}", f"Strengthen email protection for {w['domain']}",
                "Forged email pretending to be you is reported, but not blocked.",
                "Ask your email provider to make the DMARC policy enforcing (quarantine or reject).")
        if w["https_redirect"] is False:
            add(WHEN_YOU_CAN, f"https:{w['domain']}", f"Make {w['domain']} always use a secure connection",
                "Visitors who type the address without https are not moved to the secure version.",
                "Ask your website host to redirect http to https.")
    if m.get("alerts_suppressed"):
        add(WHEN_YOU_CAN, "suppressed", "Some warnings were bundled into the daily summary",
            "So many came in at once that Sentinel held some back instead of flooding you.",
            "Ask your IT contact to look at what caused so many warnings.")
    if not cfg.audit.anchor_to:
        add(WHEN_YOU_CAN, "anchor", "Keep an off-site copy of Sentinel's record book",
            "A weekly email of a short fingerprint lets you prove later that its records were not changed.",
            "Ask your IT contact to set an address for it.", "[audit] anchor_to; sentinel audit anchor --send")
    add(WHEN_YOU_CAN, "backups", "Check that your office files are backed up",
        "Sentinel cannot see your backups. A recent, working backup kept away from this computer is what gets "
        "you back to work after ransomware.",
        "Ask your IT contact when your files were last backed up and whether a restore has been tested.")

    items.sort(key=lambda x: x.rank)  # stable: within a rank, the order above is the order of importance
    return items


def as_dicts(items: list[FixItem]) -> list[dict[str, Any]]:
    return [i.as_dict() for i in items]


def dumps(items: list[FixItem]) -> str:
    return json.dumps(as_dicts(items))
