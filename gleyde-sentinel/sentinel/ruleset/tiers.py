"""Rule tiers, families and calibrated YARA scoring.

Tiers:
* HIGH (high-confidence): named malware families, ransomware, webshells, APT
  implants, well-known offensive tools (Mimikatz, Cobalt Strike, ...). May be
  decisive: one match can quarantine on its own (``high_decisive``).
* SUSPICIOUS: generic, heuristic or anomaly rules (packers, odd API mixes,
  obfuscation, exploits). Add points, but quarantine still needs a second,
  different kind of signal (the Phase 1.5 second-signal gate).
* INFORMATIONAL: dual-use and admin tools, PUA, generic hack tools. Zero points:
  they never move a score and only appear in reports.

Classification order: config override → explicit ``tier`` meta → licence-free
heuristics on the rule name, tags, file name and metadata (see ``classify``).

Families: several rules for the same family (``MAL_Emotet_Jan20_1``,
``Windows_Trojan_Emotet_5528b3b0``, ``Win32_Trojan_Emotet``) are one piece of
evidence. Only the strongest match per family scores; the rest are listed
with 0 points. Each tier's total is capped as well.
"""

from __future__ import annotations

import fnmatch
import re
from dataclasses import dataclass, field
from typing import Any

from sentinel.scanner.checks import CONTENT, DECISIVE, Finding

HIGH = "high"
SUSPICIOUS = "suspicious"
INFO = "informational"
DISABLED = "disabled"
TIERS = (HIGH, SUSPICIOUS, INFO, DISABLED)
INFO_CATEGORY = "info"  # never counts as a signal (0 points)
TIER_LABEL = {HIGH: "HIGH", SUSPICIOUS: "SUSPICIOUS", INFO: "INFO", DISABLED: "DISABLED"}
_RANK = {HIGH: 3, SUSPICIOUS: 2, INFO: 1, DISABLED: 0}

# Well-known offensive tools: a match is strong evidence even though the rule is a "hack tool" rule.
KNOWN_OFFENSIVE_TOOLS = (
    "mimikatz", "cobaltstrike", "cobalt_strike", "cobalt-strike", "beacon", "meterpreter", "metasploit",
    "sliver", "bruteratel", "brute_ratel", "havoc", "covenant", "powershellempire", "empire_", "lazagne",
    "rubeus", "sharphound", "bloodhound", "poshc2", "nighthawk", "mythic", "pupy", "koadic", "silenttrinity",
    "kekeo", "safetykatz", "nanodump", "handlekatz", "pypykatz", "wce_", "pwdump", "gsecdump", "procdump_lsass",
    "juicypotato", "printspoofer", "sharpkatz", "invoke-mimikatz", "adaptixc2",
)
HIGH_WORDS = (
    "ransom", "webshell", "web_shell", "backdoor", "trojan", "stealer", "infostealer", "keylogger", "rootkit",
    "botnet", "worm", "wiper", "spyware", "banker", "cryptominer", "coinminer", "xmrig", "implant", "rat_",
    "_rat", "remcos", "njrat", "asyncrat", "agenttesla", "emotet", "trickbot", "qakbot", "qbot", "icedid",
    "dridex", "lockbit", "conti", "ryuk", "revil", "sodinokibi", "blackcat", "plugx", "shadowpad",
)
HIGH_PREFIXES = ("mal_", "malw_", "apt_", "crime_", "ransom_", "webshell_", "wshell_", "rat_", "bkdr_", "troj_")
SUSPICIOUS_PREFIXES = ("susp_", "gen_", "generic_", "expl_", "exploit_", "packer_", "anomaly_", "obfus", "vuln_",
                       "cve_", "heur_", "sig_")
SUSPICIOUS_WORDS = ("suspicious", "generic", "anomal", "packer", "packed", "obfusc", "heuristic", "exploit",
                    "upx", "encoded", "_gen_", "_gen", "capabilit", "antidebug", "antivm", "anti_vm", "evasion")
TOOL_WORDS = ("hktl", "hacktool", "hack_tool", "pentest", "redteam", "red_team", "offensive", "post_exploit",
              "postexploit")
INFO_WORDS = ("pua", "adware", "riskware", "grayware", "greyware", "dual_use", "dualuse", "admintool",
              "admin_tool", "remoteadmin", "remote_admin", "rmm", "anydesk", "teamviewer", "screenconnect",
              "psexec", "nirsoft", "sysinternals", "nmap", "netcat", "ncat", "putty", "winscp", "ngrok",
              "informational", "info_", "test_file", "eicar")

# Tokens that describe a category or platform, not a family.
_NOT_FAMILY = set("""
mal malw malware apt crime crimeware susp suspicious gen generic hktl hacktool hack tool tools pua expl exploit
webshell webshells wshell windows win win32 win64 linux lnx macos osx mac multi msil bytecode ps ps1 trojan
ransomware ransom backdoor bkdr rat stealer infostealer loader downloader dropper worm rootkit wiper miner
coinminer cryptominer botnet sig sigbase thor loki cn ru the and of a an file files strings string str indicator
indicators sample samples payload variant script scripts js vbs php jsp asp aspx elf pe dll exe x86 x64 amd64
arm arm64 mips memory mem unpacked packed doc docs office pdf rtf lnk hta jar apk android ios net dotnet go golang
rust nim py python b64 base64 encoded obfuscated cve vuln anomaly anomalies heur heuristic hunting hunt detect
detection rule rules high low medium critical info informational test new old just with from for via using
possible potential likely general common unknown misc various other web shell shells unpack
""".split())
_DATEISH = re.compile(r"^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\d{0,4}$|^(19|20)\d{2}\d*$|^q[1-4]$")


def _tokens(name: str) -> list[str]:
    return [t for t in re.split(r"[^0-9a-z]+", re.sub(r"([a-z])([A-Z])", r"\1_\2", name).lower()) if t]


def family_of(rule: str, meta: dict[str, Any] | None = None) -> str:
    meta = meta or {}
    for key in ("malware_family", "family", "malware"):
        v = meta.get(key)
        if isinstance(v, str) and v.strip() and len(v) <= 60:
            return re.sub(r"[^0-9a-z]+", "_", v.strip().lower()).strip("_")
    threat = meta.get("threat_name")  # Elastic: "Windows.Trojan.Emotet"
    if isinstance(threat, str) and threat.count(".") >= 2:
        return re.sub(r"[^0-9a-z]+", "_", threat.split(".")[2].lower()).strip("_")
    for t in _tokens(rule):
        if t in _NOT_FAMILY or t.isdigit() or _DATEISH.match(t) or len(t) < 3:
            continue
        if re.fullmatch(r"[0-9a-f]{6,}", t) or re.fullmatch(r"v\d+", t):
            continue
        return t
    return rule.lower()


@dataclass
class Classification:
    tier: str
    family: str
    why: str


def _numeric(meta: dict[str, Any], *keys: str) -> int | None:
    for k in keys:
        v = meta.get(k)
        try:
            if v is not None and str(v).strip() != "":
                return int(v)
        except (TypeError, ValueError):
            continue
    return None


def classify(entry: dict[str, Any], overrides: dict[str, str] | None = None) -> Classification:
    """Tier for one rule index entry ({id, source, file, rule, tags, meta})."""
    rule = entry["rule"]
    meta = entry.get("meta") or {}
    family = family_of(rule, meta)
    for pattern, tier in (overrides or {}).items():
        if any(fnmatch.fnmatchcase(c, pattern) for c in
               (entry.get("id", ""), f"{entry.get('source', '')}:{rule}", rule)):
            return Classification(tier, family, f"config override '{pattern}'")
    explicit = str(meta.get("tier", "")).lower()
    if explicit in TIERS:
        return Classification(explicit, family, "rule meta 'tier'")
    if str(meta.get("category", "")).lower() == "decisive":
        return Classification(HIGH, family, "rule meta category=decisive")

    name = rule.lower()
    text = " ".join([name, entry.get("file", "").lower(), " ".join(entry.get("tags") or []).lower(),
                     str(meta.get("category", "")).lower(), str(meta.get("malware_type", "")).lower(),
                     str(meta.get("threat_name", "")).lower()])
    hay = f"_{text.replace(' ', '_').replace('/', '_').replace('.', '_')}_"
    tool = any(w in hay for w in TOOL_WORDS)
    known_tool = any(w in hay for w in KNOWN_OFFENSIVE_TOOLS)

    fpath = entry.get("file", "").lower()
    fbase = fpath.rsplit("/", 1)[-1]
    if known_tool:
        tier, why = HIGH, "known offensive tool"
    elif any(name.startswith(p) for p in SUSPICIOUS_PREFIXES):
        tier, why = SUSPICIOUS, "generic/heuristic rule (name prefix)"
    elif any(name.startswith(p) for p in HIGH_PREFIXES):
        tier, why = HIGH, "named malware / APT / webshell (name prefix)"
    elif str(meta.get("category", "")).lower() in ("info", "informational"):
        tier, why = INFO, "rule author marks it informational"
    elif "generic" in _tokens(rule):
        tier, why = SUSPICIOUS, "generic rule (name)"
    elif name.startswith(("pua_", "hktl_", "hacktool_")):
        tier, why = INFO, "hack tool / PUA (name prefix)"
    elif "peid" in fbase or "compiler" in fbase:
        tier, why = INFO, "packer/compiler/file-format identification signature"
    elif tool or any(w in hay for w in INFO_WORDS):
        tier, why = INFO, "hack tool / dual-use / admin tool / PUA"
    elif (any(w in hay for w in HIGH_WORDS) or str(meta.get("category", "")).lower() == "malware"
          or fbase.startswith(HIGH_PREFIXES) or "/malware/" in f"/{fpath}" or "webshell" in fpath):
        tier, why = HIGH, "named malware family / ransomware / webshell"
    elif any(w in hay for w in SUSPICIOUS_WORDS) or "/packers/" in f"/{fpath}":
        tier, why = SUSPICIOUS, "generic/heuristic rule"
    else:
        tier, why = SUSPICIOUS, "no strong indicator (default)"

    # Authors' own confidence scores (signature-base: 0-100) pull a rule down, never up.
    score = _numeric(meta, "score", "severity")
    if score is not None and 0 <= score <= 100:
        if score < 40 and tier != INFO:
            tier, why = INFO, f"{why}; author score {score} < 40"
        elif score < 60 and tier == HIGH:
            tier, why = SUSPICIOUS, f"{why}; author score {score} < 60"
    return Classification(tier, family, why)


# ---- scoring ------------------------------------------------------------------------------
@dataclass
class TierPolicy:
    high_points: int = 80
    high_decisive: bool = True
    suspicious_points: int = 30
    suspicious_cap: int = 45
    high_cap: int = 100
    overrides: dict[str, str] = field(default_factory=dict)

    @classmethod
    def from_config(cls, rc: Any) -> "TierPolicy":
        bad = {p: t for p, t in rc.tier_overrides.items() if t not in TIERS}
        if bad:
            raise ValueError(f"[rules] tier_overrides: unknown tier(s) {bad}; use one of {', '.join(TIERS)}")
        return cls(rc.high_points, rc.high_decisive, rc.suspicious_points, rc.suspicious_cap, rc.high_cap,
                   dict(rc.tier_overrides))


def make_finding(rule: str, source: str, tier: str, family: str, why: str, description: str,
                 policy: TierPolicy, points: int | None = None, extra: dict[str, Any] | None = None) -> Finding:
    if tier == HIGH:
        pts, cat = (points if points is not None else policy.high_points), (DECISIVE if policy.high_decisive
                                                                           else CONTENT)
    elif tier == SUSPICIOUS:
        pts, cat = (points if points is not None else policy.suspicious_points), CONTENT
    else:
        pts, cat = 0, INFO_CATEGORY
    desc = " ".join(str(description or "rule matched").split())[:140]
    reason = f"YARA [{TIER_LABEL[tier]}] {rule} ({source}): {desc}"
    info = {"rule": rule, "source": source, "tier": tier, "family": family, "tier_reason": why,
            "description": desc, **(extra or {})}
    return Finding(f"yara:{rule}", max(0, min(100, pts)), reason, cat, info=info)


def calibrate(findings: list[Finding], policy: TierPolicy) -> list[Finding]:
    """One scoring match per family, per-tier caps. Non-YARA findings pass through."""
    yara_f = [f for f in findings if f.info and "tier" in f.info]
    other = [f for f in findings if not (f.info and "tier" in f.info)]
    best: dict[str, Finding] = {}
    for f in sorted(yara_f, key=lambda f: (-_RANK[f.info["tier"]], -f.points, f.check)):
        best.setdefault(f.info["family"], f)
    out: list[Finding] = []
    spent = {HIGH: 0, SUSPICIOUS: 0}
    caps = {HIGH: policy.high_cap, SUSPICIOUS: policy.suspicious_cap}
    for f in sorted(yara_f, key=lambda f: (-_RANK[f.info["tier"]], -f.points, f.check)):
        tier = f.info["tier"]
        if best[f.info["family"]] is not f:
            out.append(_zero(f, f"same family '{f.info['family']}' as {best[f.info['family']].info['rule']}; "
                                "not counted again"))
            continue
        if tier in caps:
            room = max(0, caps[tier] - spent[tier])
            if f.points > room:
                out.append(_zero(f, f"{TIER_LABEL[tier]} tier cap ({caps[tier]}) reached", keep=room))
                spent[tier] += room
                continue
            spent[tier] += f.points
        out.append(f)
    return other + out


def _zero(f: Finding, note: str, keep: int = 0) -> Finding:
    cat = f.category if keep > 0 else INFO_CATEGORY
    return Finding(f.check, keep, f"{f.reason} [{note}]", cat, info={**(f.info or {}), "note": note})
