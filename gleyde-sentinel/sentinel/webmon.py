"""Website and email-domain monitor (Phase 3A item 4).

For each domain the user adds (`sentinel web add example.com`), on a schedule:

* uptime and response time: a GET of ``https://<domain>/`` (redirects followed only within
  the same domain), and whether ``http://<domain>/`` redirects to HTTPS;
* the TLS certificate: valid for the name, and days until it expires (alerts at 30, 14, 7);
* security headers present or missing (HSTS, CSP, nosniff, clickjacking, referrer, permissions);
* email protection in DNS: SPF, DKIM (common selector names) and DMARC, with a plain-English verdict.

Only read-only public checks, only against the domains the user added: GET or HEAD requests
(no body, no credentials, no cookies, no query strings), a TLS handshake, and DNS TXT lookups.
No vulnerability scanning, no port scanning, no guessing of paths or passwords. Results and
alerts go through the existing alert engine (with its dedupe). Standard library only.
"""

from __future__ import annotations

import http.client
import ipaddress
import json
import re
import secrets
import socket
import ssl
import struct
import sys
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable
from urllib.parse import urlsplit

from sentinel.config import Config
from sentinel.db import Database, utcnow

ALLOWED_METHODS = ("GET", "HEAD")
USER_AGENT = "GleydeSentinel-SiteMonitor/1.0 (read-only uptime and security-header check)"
MAX_BODY = 64 * 1024  # bytes read from a response (then the connection is closed)
MAX_REDIRECTS = 5
FALLBACK_DNS = ["1.1.1.1", "8.8.8.8"]
TXT, SOA, QCLASS_IN = 16, 6, 1

HEADERS = {  # key -> (label, why it matters)
    "strict-transport-security": ("HSTS", "browsers always use HTTPS for this site"),
    "content-security-policy": ("Content-Security-Policy", "limits what scripts can run (blocks most injected code)"),
    "x-content-type-options": ("X-Content-Type-Options", "stops browsers guessing file types"),
    "clickjacking": ("Clickjacking protection", "X-Frame-Options or CSP frame-ancestors: the site can't be framed"),
    "referrer-policy": ("Referrer-Policy", "limits what other sites learn about your visitors' pages"),
    "permissions-policy": ("Permissions-Policy", "turns off camera, microphone, etc. the site doesn't use"),
}
IMPORTANT_HEADERS = ("strict-transport-security", "x-content-type-options", "clickjacking")


class WebError(ValueError):
    pass


# ---- domain input ----------------------------------------------------------------------------
_LABEL = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)$")


def normalize_domain(value: str) -> str:
    """'https://WWW.Example.com/path' -> 'www.example.com'. Refuses IP addresses, single
    labels, localhost and anything that is not a public-looking host name."""
    v = (value or "").strip()
    if "://" in v:
        v = v.split("://", 1)[1]
    v = re.split(r"[/?#]", v, maxsplit=1)[0]
    if "@" in v:
        raise WebError("give a domain name only, without a user name")
    if v.count(":") == 1:
        v = v.split(":", 1)[0]  # example.com:443
    v = v.strip().rstrip(".").lower()
    if not v:
        raise WebError("give a domain name, e.g. example.com")
    try:
        ipaddress.ip_address(v.strip("[]"))
        is_ip = True
    except ValueError:
        is_ip = False
    if is_ip or v.startswith("["):
        raise WebError("give a domain name, not an IP address")
    try:
        v = v.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise WebError(f"not a valid domain name: {exc}") from None
    labels = v.split(".")
    if len(v) > 253 or len(labels) < 2 or not all(_LABEL.match(x) for x in labels) or labels[-1].isdigit():
        raise WebError("not a valid public domain name (e.g. example.com)")
    if labels[-1] in ("localhost", "local", "internal", "lan", "home", "test", "invalid", "example", "arpa"):
        raise WebError("only public domains can be monitored")
    return v


def same_site(host: str, domain: str) -> bool:
    """Redirects are followed only within the domain the user added (www <-> apex included)."""
    host, domain = host.lower().rstrip("."), domain.lower()
    base = domain[4:] if domain.startswith("www.") else domain
    return host == base or host.endswith("." + base)


# ---- network primitives (the only code that talks to the network) ------------------------------
@dataclass
class HttpResult:
    url: str
    status: int | None = None
    headers: dict[str, str] = field(default_factory=dict)
    ms: int | None = None
    error: str | None = None

    @property
    def location(self) -> str:
        return self.headers.get("location", "")


@dataclass
class CertResult:
    valid: bool = False
    not_after: float | None = None
    issuer: str = ""
    error: str | None = None


class Net:
    """GET/HEAD over HTTP(S), a TLS handshake to port 443, DNS TXT lookups. Nothing else."""

    def __init__(self, timeout: float = 10.0, dns_servers: list[str] | None = None) -> None:
        self.timeout = timeout
        # The system's resolvers first (what the office allows), then the public ones if those do not answer.
        self.dns_servers = dns_servers or list(dict.fromkeys(system_dns_servers() + FALLBACK_DNS))

    def request(self, method: str, url: str) -> HttpResult:
        if method not in ALLOWED_METHODS:
            raise WebError(f"refused: only {', '.join(ALLOWED_METHODS)} requests are ever sent")
        u = urlsplit(url)
        if u.scheme not in ("http", "https") or not u.hostname or u.username or u.password or u.query:
            raise WebError("refused: plain http(s) URL without credentials or query")
        host, port = u.hostname, u.port
        t0 = time.monotonic()
        conn: http.client.HTTPConnection
        if u.scheme == "https":
            conn = http.client.HTTPSConnection(host, port or 443, timeout=self.timeout,
                                               context=ssl.create_default_context())
        else:
            conn = http.client.HTTPConnection(host, port or 80, timeout=self.timeout)
        try:
            conn.request(method, u.path or "/", headers={"User-Agent": USER_AGENT, "Accept": "text/html,*/*"})
            resp = conn.getresponse()
            if method == "GET":
                resp.read(MAX_BODY)
            return HttpResult(url, resp.status, {k.lower(): v for k, v in resp.getheaders()},
                              int((time.monotonic() - t0) * 1000))
        except (OSError, http.client.HTTPException, ssl.SSLError) as exc:
            return HttpResult(url, None, {}, int((time.monotonic() - t0) * 1000), _err(exc))
        finally:
            conn.close()

    def cert(self, host: str) -> CertResult:
        ctx = ssl.create_default_context()
        try:
            with socket.create_connection((host, 443), timeout=self.timeout) as raw:
                with ctx.wrap_socket(raw, server_hostname=host) as tls:
                    c = tls.getpeercert() or {}
        except ssl.SSLCertVerificationError as exc:
            return CertResult(False, None, "", f"certificate is not valid: {exc.verify_message or exc}")
        except (OSError, ssl.SSLError) as exc:
            return CertResult(False, None, "", _err(exc))
        issuer = ", ".join(v for rdn in c.get("issuer", ()) for k, v in rdn if k in ("organizationName", "commonName"))
        try:
            na = ssl.cert_time_to_seconds(c["notAfter"]) if c.get("notAfter") else None
        except ValueError:
            na = None
        return CertResult(True, float(na) if na else None, issuer[:200])

    def zone_visible(self, name: str) -> bool | None:
        """Does the DNS server return ANYTHING for ``name``'s SOA (answer or authority)? Every real
        zone has an SOA. False means the server answers "no records" to everything (a filtering or
        intercepting resolver, seen for real in Phase 3D); None when no server answered."""
        for server in self.dns_servers:
            try:
                return dns_has_records(name, server, self.timeout, SOA)
            except (OSError, DnsError):
                continue
        return None

    def txt(self, name: str) -> list[str] | None:
        """TXT records of ``name``. [] when there are none (or the name does not exist);
        None when no DNS server answered."""
        for server in self.dns_servers:
            try:
                return dns_txt(name, server, self.timeout)
            except (OSError, DnsError):
                continue
        return None


def _err(exc: BaseException) -> str:
    if isinstance(exc, socket.timeout) or "timed out" in str(exc):
        return "timed out"
    if isinstance(exc, socket.gaierror):
        return "the name does not resolve (DNS)"
    if isinstance(exc, ConnectionRefusedError):
        return "connection refused"
    if isinstance(exc, ssl.SSLCertVerificationError):
        return f"certificate is not valid: {exc.verify_message or exc}"
    return f"{type(exc).__name__}: {str(exc)[:160]}"


def system_dns_servers() -> list[str]:
    if sys.platform.startswith("win"):
        from sentinel.netinfo import windows_dns_servers

        return windows_dns_servers()
    try:
        with open("/etc/resolv.conf", encoding="utf-8", errors="replace") as fh:
            out = []
            for line in fh:
                parts = line.split()
                if len(parts) >= 2 and parts[0] == "nameserver":
                    try:
                        ipaddress.ip_address(parts[1].split("%")[0])
                        out.append(parts[1].split("%")[0])
                    except ValueError:
                        pass
            return out
    except OSError:
        return []


# ---- a minimal DNS TXT client (RFC 1035) --------------------------------------------------------
class DnsError(Exception):
    pass


def build_query(name: str, qid: int, qtype: int = TXT) -> bytes:
    header = struct.pack(">HHHHHH", qid, 0x0100, 1, 0, 0, 0)  # standard query, recursion desired
    qname = b"".join(bytes([len(p)]) + p.encode("ascii") for p in name.rstrip(".").split(".")) + b"\x00"
    return header + qname + struct.pack(">HH", qtype, QCLASS_IN)


def _skip_name(msg: bytes, off: int) -> int:
    for _ in range(128):
        if off >= len(msg):
            raise DnsError("truncated name")
        n = msg[off]
        if n == 0:
            return off + 1
        if n & 0xC0 == 0xC0:
            return off + 2
        off += 1 + n
    raise DnsError("name too long")


def parse_txt_response(msg: bytes, qid: int) -> tuple[list[str], bool]:
    """Returns (TXT strings, truncated)."""
    if len(msg) < 12:
        raise DnsError("short answer")
    rid, flags, qd, an, _, _ = struct.unpack(">HHHHHH", msg[:12])
    if rid != qid or not flags & 0x8000:
        raise DnsError("not our answer")
    if flags & 0x0200:
        return [], True
    rcode = flags & 0x000F
    if rcode == 3:  # NXDOMAIN: no such name
        return [], False
    if rcode != 0:
        raise DnsError(f"server error {rcode}")
    off = 12
    for _ in range(qd):
        off = _skip_name(msg, off) + 4
    out = []
    for _ in range(an):
        off = _skip_name(msg, off)
        if off + 10 > len(msg):
            raise DnsError("truncated record")
        rtype, _, _, rdlen = struct.unpack(">HHIH", msg[off:off + 10])
        off += 10
        rdata = msg[off:off + rdlen]
        off += rdlen
        if rtype != TXT:
            continue  # e.g. CNAME on the way
        parts, i = [], 0
        while i < len(rdata):
            ln = rdata[i]
            parts.append(rdata[i + 1:i + 1 + ln].decode("utf-8", "replace"))
            i += 1 + ln
        out.append("".join(parts))
    return out, False


def _same_ip(a: str, b: str) -> bool:
    """Whether a reply came from the server that was asked (IPv6 spellings and zone ids differ)."""
    try:
        return ipaddress.ip_address(a.split("%")[0]) == ipaddress.ip_address(b.split("%")[0])
    except ValueError:
        return a == b


def dns_txt(name: str, server: str, timeout: float) -> list[str]:
    qid = secrets.randbelow(65534) + 1  # unpredictable: an off-path spoofer has to guess it
    q = build_query(name, qid)
    fam = socket.AF_INET6 if ":" in server else socket.AF_INET
    with socket.socket(fam, socket.SOCK_DGRAM) as s:
        s.settimeout(timeout)
        s.sendto(q, (server, 53))
        for _ in range(5):
            data, addr = s.recvfrom(4096)
            if not _same_ip(addr[0], server):
                continue  # not from the server we asked: ignore it
            try:
                txt, truncated = parse_txt_response(data, qid)
                break
            except DnsError as exc:
                if "not our answer" not in str(exc):
                    raise
        else:
            raise DnsError("no answer")
    if not truncated:
        return txt
    with socket.create_connection((server, 53), timeout=timeout) as t:  # long answer: same query over TCP
        t.sendall(struct.pack(">H", len(q)) + q)
        ln = struct.unpack(">H", _recv_exact(t, 2))[0]
        return parse_txt_response(_recv_exact(t, ln), qid)[0]


def dns_has_records(name: str, server: str, timeout: float, qtype: int) -> bool:
    """True if the answer to (name, qtype) carries any answer or authority record."""
    qid = secrets.randbelow(65534) + 1
    q = build_query(name, qid, qtype)
    fam = socket.AF_INET6 if ":" in server else socket.AF_INET
    with socket.socket(fam, socket.SOCK_DGRAM) as s:
        s.settimeout(timeout)
        s.sendto(q, (server, 53))
        for _ in range(5):
            data, addr = s.recvfrom(4096)
            if not _same_ip(addr[0], server):
                continue  # not from the server we asked: ignore it
            if len(data) >= 12:
                rid, flags, _qd, an, ns, _ar = struct.unpack(">HHHHHH", data[:12])
                if rid == qid and flags & 0x8000:
                    return an + ns > 0
        raise DnsError("no answer")


def _recv_exact(s: socket.socket, n: int) -> bytes:
    buf = b""
    while len(buf) < n:
        chunk = s.recv(n - len(buf))
        if not chunk:
            raise DnsError("connection closed")
        buf += chunk
    return buf


# ---- the checks --------------------------------------------------------------------------------
def check_http(net: Net, domain: str) -> dict[str, Any]:
    plain = net.request("GET", f"http://{domain}/")
    redirects_https = bool(plain.status and 300 <= plain.status < 400 and plain.location.lower().startswith("https://"))
    url, res, hops, note = f"https://{domain}/", None, 0, ""
    first_ms = None
    while True:
        res = net.request("GET", url)
        first_ms = res.ms if first_ms is None else first_ms
        if not (res.status and 300 <= res.status < 400 and res.location) or hops >= MAX_REDIRECTS:
            break
        nxt = urlsplit(res.location if "://" in res.location else f"https://{domain}{res.location}")
        if nxt.scheme not in ("http", "https") or not nxt.hostname or not same_site(nxt.hostname, domain):
            note = f"redirects to another site ({nxt.hostname or '?'}): not followed"
            break
        url = f"{nxt.scheme}://{nxt.hostname}{nxt.path or '/'}"
        hops += 1
    up = bool(res and res.status and res.status < 500)
    return {"up": up, "status": res.status if res else None, "ms": first_ms, "error": res.error if res else "no answer",
            "final_url": url, "redirects": hops, "note": note,
            "http_redirects_to_https": redirects_https,
            "http_status": plain.status, "http_error": plain.error,
            "headers": headers_verdict(res.headers if res and res.status else None)}


def headers_verdict(headers: dict[str, str] | None) -> dict[str, Any] | None:
    if headers is None:
        return None
    csp = headers.get("content-security-policy", "")
    present = {
        "strict-transport-security": "strict-transport-security" in headers,
        "content-security-policy": bool(csp),
        "x-content-type-options": headers.get("x-content-type-options", "").strip().lower() == "nosniff",
        "clickjacking": "x-frame-options" in headers or "frame-ancestors" in csp.lower(),
        "referrer-policy": "referrer-policy" in headers,
        "permissions-policy": "permissions-policy" in headers,
    }
    missing = [k for k, ok in present.items() if not ok]
    return {"present": [k for k, ok in present.items() if ok], "missing": missing,
            "important_missing": [k for k in missing if k in IMPORTANT_HEADERS]}


def check_cert(net: Net, domain: str, now: float) -> dict[str, Any]:
    c = net.cert(domain)
    days = None if c.not_after is None else int((c.not_after - now) // 86400)
    return {"valid": c.valid, "days_left": days, "not_after": c.not_after, "issuer": c.issuer, "error": c.error}


def dkim_state(records: list[str]) -> str | None:
    """'key' when a DKIM record carries a public key, 'revoked' when its key is empty (``p=``, RFC 6376: the key
    is revoked; domains that send no email publish this), None when there is no DKIM record."""
    out = None
    for r in records:
        tags = {k.strip().lower(): v.strip() for k, _, v in (t.partition("=") for t in r.split(";")) if k.strip()}
        if "p" not in tags or tags.get("v", "DKIM1").upper() != "DKIM1":
            continue
        if tags["p"].replace(" ", ""):
            return "key"
        out = "revoked"
    return out


def check_email(net: Net, domain: str, selectors: list[str]) -> dict[str, Any]:
    root = net.txt(domain)
    dmarc = net.txt(f"_dmarc.{domain}")
    if root is None and dmarc is None:
        return {"grade": "unknown", "verdict": "Could not check email protection: no DNS server answered.",
                "spf": None, "dmarc": None, "dkim": None, "issues": []}
    probe = getattr(net, "zone_visible", None)
    if not root and not dmarc and probe is not None and probe(domain) is False:
        # No TXT at all AND not even an SOA: the resolver is hiding records, not the domain lacking them.
        return {"grade": "unknown", "verdict": "Could not check email protection: the DNS server in use returned "
                "no records at all, not even the domain's SOA (a filtering or intercepting DNS). Set [web] "
                "dns_servers to a resolver that answers normally.", "spf": None, "dmarc": None, "dkim": None,
                "issues": []}
    spf_recs = [t for t in (root or []) if t.lower().startswith("v=spf1")]
    issues = []
    if not spf_recs:
        spf = {"state": "missing", "record": None}
        issues.append("no SPF record: any server can claim to send your email")
    elif len(spf_recs) > 1:
        spf = {"state": "broken", "record": spf_recs[0][:300]}
        issues.append("more than one SPF record: receivers treat SPF as broken")
    else:
        rec = spf_recs[0]
        low = rec.lower().split()
        state = "strict" if "-all" in low else "soft" if "~all" in low else "weak"
        spf = {"state": state, "record": rec[:300]}
        if state == "weak":
            issues.append("SPF does not end in -all or ~all: it does not reject anyone")
    dm = [t for t in (dmarc or []) if t.lower().replace(" ", "").startswith("v=dmarc1")]
    if not dm:
        dmarc_v = {"state": "missing", "policy": None, "record": None}
        issues.append("no DMARC record: receivers are not told to reject forged email")
    else:
        tags = dict(p.strip().split("=", 1) for p in dm[0].split(";") if "=" in p)
        pol = tags.get("p", "").strip().lower()
        dmarc_v = {"state": "enforcing" if pol in ("reject", "quarantine") else "monitoring",
                   "policy": pol or None, "record": dm[0][:300]}
        if dmarc_v["state"] != "enforcing":
            issues.append("DMARC policy is 'none': forged email is reported, not stopped")
    found, revoked = [], []
    for sel in selectors:
        state = dkim_state(net.txt(f"{sel}._domainkey.{domain}") or [])
        if state == "key":
            found.append(sel)
        elif state == "revoked":
            revoked.append(sel)
    # A selector name nobody would use: if it answers too, the domain publishes a wildcard under _domainkey, and
    # a hit on a common name proves nothing (the real internet showed this; the mocks never answered a name
    # they were not given).
    wildcard = False
    if found or revoked:
        import secrets

        wildcard = dkim_state(net.txt(f"gs-{secrets.token_hex(6)}._domainkey.{domain}") or []) is not None
    if wildcard:
        found = []
    dkim = {"found": found, "revoked": revoked, "wildcard": wildcard, "checked": len(selectors)}
    if not found:
        issues.append("DKIM: the domain answers every selector name with the same record (a wildcard), so a key "
                      "cannot be confirmed" if wildcard else
                      f"no DKIM key under {len(selectors)} common selector names (it may exist under another name)")
    strong = spf["state"] in ("strict", "soft") and dmarc_v["state"] == "enforcing"
    if strong and found:
        grade, verdict = "good", ("Good: SPF, DKIM and an enforcing DMARC policy are in place. Email that "
                                  f"pretends to come from @{domain} should be rejected or sent to spam.")
    elif spf["state"] == "missing" and dmarc_v["state"] == "missing":
        grade, verdict = "poor", (f"Not protected: anyone can send email that claims to come from @{domain}, "
                                  "and receivers have no way to tell it is forged.")
    elif strong:
        grade, verdict = "good", ("Good: SPF and an enforcing DMARC policy are in place. DKIM was not found under the "
                                  "usual names; check with your email provider that it is set up.")
    else:
        grade, verdict = "partial", ("Partly protected: " + "; ".join(issues) + ".")
    return {"grade": grade, "verdict": verdict, "spf": spf, "dmarc": dmarc_v, "dkim": dkim, "issues": issues}


# ---- storage, alerts, schedule -----------------------------------------------------------------
def add_site(db: Database, value: str) -> dict[str, Any]:
    domain = normalize_domain(value)
    row = db.query_one("SELECT * FROM websites WHERE domain=?", (domain,))
    if row:
        if not row["active"]:
            db.execute("UPDATE websites SET active=1 WHERE id=?", (row["id"],))
        return db.query_one("SELECT * FROM websites WHERE id=?", (row["id"],))  # type: ignore[return-value]
    db.execute("INSERT INTO websites(domain, added_at) VALUES (?, ?)", (domain, utcnow()))
    return db.query_one("SELECT * FROM websites WHERE domain=?", (domain,))  # type: ignore[return-value]


def remove_site(db: Database, value: str) -> bool:
    try:
        domain = normalize_domain(value)
    except WebError:
        domain = value.strip().lower()
    return db.execute("UPDATE websites SET active=0 WHERE domain=? AND active=1", (domain,)).rowcount > 0


def sites(db: Database, active_only: bool = True) -> list[dict[str, Any]]:
    rows = db.query("SELECT * FROM websites" + (" WHERE active=1" if active_only else "") + " ORDER BY domain")  # nosec B608 - only constant SQL fragments or '?' placeholders are interpolated; values are bound parameters
    for r in rows:
        try:
            r["state"] = json.loads(r["state"]) if r["state"] else {}
        except ValueError:
            r["state"] = {}
    return rows


def _alert(cfg: Config, db: Database, key: str, title: str, lines: list[str], severity: str,
           engine: Any = None) -> None:
    from sentinel.alerts.engine import AlertEngine, AlertInput

    (engine or AlertEngine(cfg, db)).raise_alert(AlertInput("website", key, title, lines, severity))


def check_site(cfg: Config, db: Database, site: dict[str, Any], net: Net | None = None, now: float | None = None,
               deep: bool | None = None, engine: Any = None) -> dict[str, Any]:
    """Run the checks for one site, store them, raise alerts. Returns the new state."""
    now = time.time() if now is None else now
    net = net or Net(cfg.web.timeout, cfg.web.dns_servers)
    w, domain = cfg.web, site["domain"]
    state = dict(site.get("state") or {})
    if deep is None:
        deep = site.get("last_deep_epoch") is None or now - site["last_deep_epoch"] >= w.deep_interval_hours * 3600
    h = check_http(net, domain)
    state["http"] = h
    fails = 0 if h["up"] else int(site.get("fails") or 0) + 1
    db.execute("INSERT INTO web_checks(website_id, epoch, at, up, status, ms, error) VALUES (?,?,?,?,?,?,?)",
               (site["id"], now, utcnow(), int(h["up"]), h["status"], h["ms"], h["error"]))
    if deep:
        state["cert"] = check_cert(net, domain, now)
        state["email"] = check_email(net, domain, list(w.dkim_selectors))
    state["checked_at"] = utcnow()
    db.execute("UPDATE websites SET last_check_epoch=?, fails=?, state=?" + (", last_deep_epoch=?" if deep else "")  # nosec B608 - only constant SQL fragments or '?' placeholders are interpolated; values are bound parameters
               + " WHERE id=?", (now, fails, json.dumps(state), *((now,) if deep else ()), site["id"]))

    # ---- alerts (the engine collapses repeats of the same key)
    was_down = int(site.get("fails") or 0) >= w.down_after
    if fails >= w.down_after:
        why = h["error"] or f"HTTP {h['status']}"
        _alert(cfg, db, f"{domain}:down", f"Website {domain} is DOWN",
               [f"https://{domain}/ failed {fails} checks in a row: {why}", "Check the hosting provider."], "high",
               engine)
    elif was_down and h["up"]:
        _alert(cfg, db, f"{domain}:up:{int(now)}", f"Website {domain} is back up",
               [f"HTTP {h['status']} in {h['ms']} ms."], "info", engine)
    if h["up"] and not h["http_redirects_to_https"] and h["http_status"]:
        _alert(cfg, db, f"{domain}:no-https-redirect", f"Website {domain} does not redirect to HTTPS",
               [f"http://{domain}/ answers HTTP {h['http_status']} instead of sending visitors to https://.",
                "Ask the web host to redirect all HTTP traffic to HTTPS."], "medium", engine)
    hv = h.get("headers")
    if hv and hv["important_missing"]:
        labels = ", ".join(HEADERS[k][0] for k in hv["important_missing"])
        _alert(cfg, db, f"{domain}:headers:{','.join(hv['important_missing'])}",
               f"Website {domain} is missing security headers", [f"Missing: {labels}.",
               *(f"{HEADERS[k][0]}: {HEADERS[k][1]}" for k in hv["important_missing"])], "info", engine)
    if deep:
        c = state["cert"]
        if not c["valid"] and c["error"] and "certificate" in c["error"]:
            _alert(cfg, db, f"{domain}:cert-invalid", f"Website {domain} has an invalid certificate",
                   [c["error"], "Visitors see a security warning."], "high", engine)
        elif c["days_left"] is not None:
            d = c["days_left"]
            if d < 0:
                _alert(cfg, db, f"{domain}:cert-expired", f"Website {domain}: certificate EXPIRED",
                       [f"Expired {-d} day(s) ago. Visitors see a security warning."], "high", engine)
            else:
                hit = [t for t in sorted(w.cert_warn_days) if d <= t]
                if hit:
                    t = hit[0]
                    _alert(cfg, db, f"{domain}:cert:{t}:{int(c['not_after'] or 0)}",
                           f"Website {domain}: certificate expires in {d} day(s)",
                           [f"Expires {time.strftime('%Y-%m-%d', time.gmtime(c['not_after']))} (UTC)."
                            if c["not_after"] else "", "Renew it, or check that automatic renewal works."],
                           "high" if t <= 7 else "medium", engine)
        e = state["email"]
        if e["grade"] in ("poor", "partial"):
            _alert(cfg, db, f"{domain}:email:{e['grade']}:{'|'.join(sorted(e['issues']))}"[:200],
                   f"Email for {domain} is {'not protected' if e['grade'] == 'poor' else 'only partly protected'}"
                   " against forgery", [e["verdict"]], "medium", engine)
    return state


_run_lock = threading.Lock()


def due_sites(cfg: Config, db: Database, now: float) -> list[dict[str, Any]]:
    iv = cfg.web.interval_minutes * 60
    return [s for s in sites(db) if s["last_check_epoch"] is None or now - s["last_check_epoch"] >= iv]


def run_due(cfg: Config, db: Database, now: float | None = None, net: Net | None = None,
            log: Callable[[str], None] = lambda m: None) -> int:
    """Check every site that is due. Never two runs at once."""
    if not cfg.web.enabled or not _run_lock.acquire(blocking=False):
        return 0
    try:
        n = 0
        for s in due_sites(cfg, db, time.time() if now is None else now):
            try:
                check_site(cfg, db, s, net=net, now=now)
                n += 1
            except Exception as exc:  # noqa: BLE001 - one bad site must not stop the others
                log(f"web check {s['domain']}: {type(exc).__name__}: {exc}")
        return n
    finally:
        _run_lock.release()


def run_in_background(cfg: Config, db: Database) -> threading.Thread | None:
    """For the scheduler tick: network checks never hold up a scan or a heartbeat."""
    if not cfg.web.enabled or _run_lock.locked() or not due_sites(cfg, db, time.time()):
        return None
    t = threading.Thread(target=run_due, args=(cfg, db), name="web-monitor", daemon=True)
    t.start()
    return t


# ---- monthly report ---------------------------------------------------------------------------
def month_summary(db: Database, start_epoch: float, end_epoch: float) -> list[dict[str, Any]]:
    out = []
    for s in sites(db, active_only=False):
        r = db.query_one("SELECT COUNT(*) n, SUM(up) u, AVG(CASE WHEN up=1 THEN ms END) ms FROM web_checks"
                         " WHERE website_id=? AND epoch>=? AND epoch<?", (s["id"], start_epoch, end_epoch))
        if not s["active"] and not r["n"]:
            continue
        st = s["state"]
        out.append({
            "domain": s["domain"], "checks": r["n"] or 0,
            "uptime": round(100.0 * (r["u"] or 0) / r["n"], 2) if r["n"] else None,
            "avg_ms": int(r["ms"]) if r["ms"] is not None else None,
            "cert_days": (st.get("cert") or {}).get("days_left"),
            "cert_valid": (st.get("cert") or {}).get("valid"),
            "https_redirect": (st.get("http") or {}).get("http_redirects_to_https"),
            "headers_missing": [HEADERS[k][0] for k in ((st.get("http") or {}).get("headers") or {}).get("missing", [])],
            "email_grade": (st.get("email") or {}).get("grade"),
            "email_verdict": (st.get("email") or {}).get("verdict"),
        })
    return out

