"""Website monitor against the REAL internet (Phase 3D item 3). Run by CI on Linux, Windows and macOS.

    python tools/webmon_live.py --out webmon-live.json

Checks a few well-known public domains with exactly the monitor's own read-only checks (GET/HEAD of /,
a TLS handshake, DNS TXT lookups) and asserts results that are stable facts about those domains:
they are up, their certificates are valid and not about to expire, they redirect HTTP to HTTPS where
they do, and the email-protection records known to exist are found (SPF, DMARC p=reject). Nothing else
is sent to any site. Exit 1 when an assertion fails; every raw result goes into the JSON report.
"""

from __future__ import annotations

import json
import platform
import sys
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sentinel import webmon as W  # noqa: E402
from sentinel.config import DKIM_SELECTORS  # noqa: E402

# Facts that held when this was written (and for years before). If one changes, the report shows it.
EXPECT: dict[str, dict[str, Any]] = {
    # example.com sends no email (SPF -all, DMARC reject). The first real run "found" DKIM keys under every
    # selector name tried: a wildcard answer, now detected, so no key may be claimed for it.
    "example.com": {"spf": ("strict",), "dmarc": "enforcing", "dkim_none": True},
    "github.com": {"https_redirect": True, "hsts": True, "spf": ("strict", "soft"), "dmarc": "enforcing"},
    "cloudflare.com": {"https_redirect": True, "hsts": True, "spf": ("strict", "soft"), "dmarc": "enforcing"},
}


def main() -> int:
    out = Path(sys.argv[sys.argv.index("--out") + 1]) if "--out" in sys.argv else Path("webmon-live.json")
    net = W.Net(timeout=15)
    now = time.time()
    report: dict[str, Any] = {"os": platform.platform(), "dns_servers": net.dns_servers, "domains": {},
                              "failures": []}
    for domain, exp in EXPECT.items():
        r: dict[str, Any] = {}
        t0 = time.perf_counter()
        r["http"] = W.check_http(net, domain)
        r["cert"] = W.check_cert(net, domain, now)
        r["email"] = W.check_email(net, domain, list(DKIM_SELECTORS))
        r["seconds"] = round(time.perf_counter() - t0, 1)
        report["domains"][domain] = r
        h, c, e = r["http"], r["cert"], r["email"]
        fails = []
        if not h["up"]:
            fails.append(f"not up: {h['status']} {h['error']}")
        if not c["valid"] or c["days_left"] is None or c["days_left"] < 3:
            fails.append(f"certificate: valid={c['valid']} days_left={c['days_left']} {c['error']}")
        if exp.get("https_redirect") and not h["http_redirects_to_https"]:
            fails.append(f"http:// did not redirect to https:// (status {h['http_status']}, {h['http_error']})")
        hv = h.get("headers") or {}
        if exp.get("hsts") and "strict-transport-security" not in hv.get("present", []):
            fails.append(f"HSTS not seen; headers present: {hv.get('present')}")
        if e["grade"] == "unknown":
            fails.append(f"DNS: {e['verdict']}")
        else:
            if e["spf"]["state"] not in exp["spf"]:
                fails.append(f"SPF {e['spf']} (expected {exp['spf']})")
            if e["dmarc"]["state"] != exp["dmarc"]:
                fails.append(f"DMARC {e['dmarc']} (expected {exp['dmarc']})")
            if exp.get("dkim_none") and e["dkim"]["found"]:
                fails.append(f"DKIM keys claimed for a domain that sends no email: {e['dkim']}")
        for f in fails:
            report["failures"].append(f"{domain}: {f}")
        print(f"{domain}: up={h['up']} {h['status']} {h['ms']}ms redirects={h['redirects']} "
              f"https_redirect={h['http_redirects_to_https']} note={h['note']!r}\n"
              f"  cert valid={c['valid']} days_left={c['days_left']} issuer={c['issuer']!r} {c['error'] or ''}\n"
              f"  headers present={hv.get('present')} missing={hv.get('missing')}\n"
              f"  email grade={e['grade']} spf={e['spf']['state'] if e['spf'] else None} "
              f"dmarc={e['dmarc']['state'] if e['dmarc'] else None} dkim found={(e['dkim'] or {}).get('found')} "
              f"revoked={len((e['dkim'] or {}).get('revoked', []))} wildcard={(e['dkim'] or {}).get('wildcard')}\n"
              f"  {'FAIL: ' + '; '.join(fails) if fails else 'ok'} ({r['seconds']}s)", flush=True)
    out.write_text(json.dumps(report, indent=1, default=str), encoding="utf-8")
    print(f"DNS servers used: {net.dns_servers}")
    if report["failures"]:
        print("FAILED:\n  " + "\n  ".join(report["failures"]), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
