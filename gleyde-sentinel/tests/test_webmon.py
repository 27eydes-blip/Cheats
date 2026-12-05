"""Phase 3A item 4: website and email-domain monitor. Every network call is mocked: no test
touches a real site or DNS server. One test runs the real network code against fake sockets
and fails if anything but a GET/HEAD request, a TLS handshake or a DNS query would be sent."""
from __future__ import annotations

import http.client
import json
import socket
import ssl
import struct
import time
from pathlib import Path

import pytest

from sentinel import cli
from sentinel import webmon as W
from sentinel.alerts.engine import AlertEngine
from sentinel.alerts.transports import MockTransport
from sentinel.config import Config
from sentinel.db import Database

NOW = 1_800_000_000.0
DAY = 86400.0
GOOD_HEADERS = {"strict-transport-security": "max-age=31536000", "content-security-policy": "default-src 'self'; "
                "frame-ancestors 'none'", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
                "permissions-policy": "camera=()"}


class FakeNet:
    """Stands in for W.Net. Records every call."""

    def __init__(self, pages=None, cert=None, txt=None):
        self.pages = pages or {}
        self.cert_result = cert or W.CertResult(True, NOW + 90 * DAY, "Test CA")
        self.records = txt if txt is not None else {}
        self.calls: list[tuple[str, str]] = []

    def request(self, method, url):
        self.calls.append((method, url))
        status, headers, err = self.pages.get(url, (None, {}, "connection refused"))
        return W.HttpResult(url, status, dict(headers), 120 if status else None, err if not status else None)

    def cert(self, host):
        self.calls.append(("TLS", host))
        return self.cert_result

    def txt(self, name):
        self.calls.append(("TXT", name))
        return self.records.get(name, [])


def healthy(domain="example.com", **over):
    pages = {f"http://{domain}/": (301, {"location": f"https://{domain}/"}, None),
             f"https://{domain}/": (200, GOOD_HEADERS, None)}
    txt = {domain: ["v=spf1 include:_spf.example.net -all", "google-site-verification=x"],
           f"_dmarc.{domain}": ["v=DMARC1; p=reject; rua=mailto:d@example.com"],
           f"selector1._domainkey.{domain}": ["v=DKIM1; k=rsa; p=MIGfMA0GCSq"]}
    txt.update(over.pop("txt", {}))
    pages.update(over.pop("pages", {}))
    return FakeNet(pages, over.pop("cert", None), txt)


@pytest.fixture
def eng(cfg: Config, db: Database):
    return AlertEngine(cfg, db, transports={"email": MockTransport(), "sms": MockTransport()})


def alerts(db: Database) -> list[dict]:
    return db.query("SELECT * FROM alerts WHERE source='website' ORDER BY id")


# ---- input -----------------------------------------------------------------------------------
@pytest.mark.parametrize("raw,want", [("https://WWW.Example.com/path?x=1", "www.example.com"),
                                      ("example.com:443", "example.com"), ("shop.acme.co.uk.", "shop.acme.co.uk"),
                                      ("bücher.de", "xn--bcher-kva.de")])
def test_normalize(raw, want):
    assert W.normalize_domain(raw) == want


@pytest.mark.parametrize("raw", ["", "1.2.3.4", "http://[::1]/", "localhost", "intranet", "a@b.com",
                                 "printer.local", "x.invalid", "-bad-.com", "a" * 64 + ".com", "<script>.com"])
def test_normalize_refuses(raw):
    with pytest.raises(W.WebError):
        W.normalize_domain(raw)


def test_same_site():
    assert W.same_site("www.example.com", "example.com") and W.same_site("example.com", "www.example.com")
    assert W.same_site("shop.example.com", "example.com") and not W.same_site("example.com.evil.net", "example.com")
    assert not W.same_site("notexample.com", "example.com")


# ---- checks ----------------------------------------------------------------------------------
def test_healthy_site_raises_nothing(cfg, db, eng):
    s = W.add_site(db, "example.com")
    st = W.check_site(cfg, db, s, net=healthy(), now=NOW, engine=eng)
    assert st["http"]["up"] and st["http"]["status"] == 200 and st["http"]["http_redirects_to_https"]
    assert st["http"]["headers"]["missing"] == [] and st["cert"]["days_left"] == 90
    assert st["email"]["grade"] == "good" and st["email"]["dkim"]["found"] == ["selector1"]
    assert st["email"]["spf"]["state"] == "strict" and st["email"]["dmarc"]["policy"] == "reject"
    assert alerts(db) == []
    row = db.query_one("SELECT * FROM web_checks")
    assert row["up"] == 1 and row["status"] == 200 and row["ms"] == 120


def test_down_after_two_failures_then_recovery(cfg, db, eng):
    s = W.add_site(db, "example.com")
    down = FakeNet({})  # nothing answers
    for i in range(3):
        s = W.sites(db)[0]
        W.check_site(cfg, db, s, net=down, now=NOW + i * 900, deep=False, engine=eng)
        if i == 0:
            assert alerts(db) == []  # one failure is not an outage yet
    [a] = alerts(db)
    assert a["title"] == "Website example.com is DOWN" and a["severity"] == "high" and a["count"] == 2
    W.check_site(cfg, db, W.sites(db)[0], net=healthy(), now=NOW + 3 * 900, deep=False, engine=eng)
    assert alerts(db)[-1]["title"] == "Website example.com is back up"


def test_5xx_is_down_and_4xx_is_up(cfg, db):
    net = healthy(pages={"https://example.com/": (503, {}, None)})
    assert W.check_http(net, "example.com")["up"] is False
    net = healthy(pages={"https://example.com/": (403, {}, None)})
    assert W.check_http(net, "example.com")["up"] is True


def test_redirects_only_followed_within_the_domain():
    net = healthy(pages={"https://example.com/": (301, {"location": "https://www.example.com/home"}, None),
                         "https://www.example.com/home": (302, {"location": "https://tracker.evil.net/x"}, None)})
    h = W.check_http(net, "example.com")
    assert ("GET", "https://www.example.com/home") in net.calls
    assert not any("evil.net" in u for _, u in net.calls)
    assert "not followed" in h["note"] and h["redirects"] == 1


def test_redirect_loop_is_bounded():
    net = FakeNet({"http://example.com/": (301, {"location": "https://example.com/"}, None),
                   "https://example.com/": (302, {"location": "/"}, None)})
    W.check_http(net, "example.com")
    assert len([c for c in net.calls if c[1].startswith("https://")]) == W.MAX_REDIRECTS + 1


def test_no_https_redirect_and_missing_headers_alert(cfg, db, eng):
    s = W.add_site(db, "example.com")
    net = healthy(pages={"http://example.com/": (200, {}, None), "https://example.com/": (200, {}, None)})
    W.check_site(cfg, db, s, net=net, now=NOW, engine=eng)
    titles = {a["title"]: a for a in alerts(db)}
    assert titles["Website example.com does not redirect to HTTPS"]["severity"] == "medium"
    h = titles["Website example.com is missing security headers"]
    assert "HSTS" in h["detail"] and "Clickjacking" in h["detail"] and h["severity"] == "info"


def test_clickjacking_via_csp_frame_ancestors():
    v = W.headers_verdict({"content-security-policy": "frame-ancestors 'self'"})
    assert "clickjacking" in v["present"] and "x-content-type-options" in v["missing"]


@pytest.mark.parametrize("days,sev,thr", [(29, "medium", 30), (13, "medium", 14), (6, "high", 7)])
def test_cert_expiry_thresholds(cfg, db, eng, days, sev, thr):
    s = W.add_site(db, "example.com")
    W.check_site(cfg, db, s, net=healthy(cert=W.CertResult(True, NOW + days * DAY + 60, "CA")), now=NOW, engine=eng)
    [a] = [a for a in alerts(db) if "certificate" in a["title"]]
    assert a["severity"] == sev and f"expires in {days} day(s)" in a["title"] and f":cert:{thr}:" in a["dedup_key"]


def test_cert_alert_once_per_threshold(cfg, db, eng):
    s = W.add_site(db, "example.com")
    exp = NOW + 20 * DAY
    for d in range(0, 4):  # four deep checks at 20, 19, 18, 17 days: still the 30-day threshold
        W.check_site(cfg, db, W.sites(db)[0], net=healthy(cert=W.CertResult(True, exp, "CA")), now=NOW + d * DAY,
                     deep=True, engine=eng)
    certs = [a for a in alerts(db) if "certificate" in a["title"]]
    assert len(certs) == 1 and certs[0]["count"] >= 1
    W.check_site(cfg, db, W.sites(db)[0], net=healthy(cert=W.CertResult(True, exp, "CA")), now=exp - 13 * DAY,
                 deep=True, engine=eng)
    assert len([a for a in alerts(db) if "certificate" in a["title"]]) == 2  # crossed 14 days: new alert
    del s


def test_invalid_and_expired_cert(cfg, db, eng):
    s = W.add_site(db, "example.com")
    W.check_site(cfg, db, s, net=healthy(cert=W.CertResult(False, None, "", "certificate is not valid: hostname "
                                                                              "mismatch")), now=NOW, engine=eng)
    assert any(a["title"] == "Website example.com has an invalid certificate" and a["severity"] == "high"
               for a in alerts(db))
    s2 = W.add_site(db, "example.org")
    W.check_site(cfg, db, s2, net=healthy("example.org", cert=W.CertResult(True, NOW - 2 * DAY, "CA")), now=NOW,
                 engine=eng)
    assert any(a["title"] == "Website example.org: certificate EXPIRED" for a in alerts(db))


# ---- email -----------------------------------------------------------------------------------
@pytest.mark.parametrize("txt,grade,needle", [
    ({}, "poor", "anyone can send email"),
    ({"example.com": ["v=spf1 ~all"], "_dmarc.example.com": ["v=DMARC1; p=none"]}, "partial", "DMARC policy is 'none'"),
    ({"example.com": ["v=spf1 -all", "v=spf1 ~all"], "_dmarc.example.com": ["v=DMARC1; p=quarantine"]}, "partial",
     "more than one SPF record"),
    ({"example.com": ["v=spf1 +all"], "_dmarc.example.com": ["v=DMARC1; p=reject"]}, "partial", "does not reject"),
    ({"example.com": ["v=spf1 -all"], "_dmarc.example.com": ["v=DMARC1;p=reject"]}, "good", "DKIM was not found"),
])
def test_email_verdicts(txt, grade, needle):
    e = W.check_email(FakeNet(txt=txt), "example.com", ["default", "selector1"])
    assert e["grade"] == grade and needle in e["verdict"]


def test_email_dns_unreachable():
    class NoDns(FakeNet):
        def txt(self, name):
            return None
    e = W.check_email(NoDns(), "example.com", ["default"])
    assert e["grade"] == "unknown" and "no DNS server answered" in e["verdict"]


def test_poor_email_alerts_once(cfg, db, eng):
    s = W.add_site(db, "example.com")
    net = healthy(txt={"example.com": [], "_dmarc.example.com": [], "selector1._domainkey.example.com": []})
    for d in range(3):
        W.check_site(cfg, db, W.sites(db)[0], net=net, now=NOW + d * 7 * 3600, deep=True, engine=eng)
    [a] = [a for a in alerts(db) if "Email for" in a["title"]]
    assert a["title"] == "Email for example.com is not protected against forgery" and a["severity"] == "medium"
    del s


# ---- scheduling ------------------------------------------------------------------------------
def test_run_due_respects_intervals(cfg, db):
    W.add_site(db, "example.com")
    net = healthy()
    assert W.run_due(cfg, db, now=NOW, net=net) == 1
    tls = sum(1 for c in net.calls if c[0] == "TLS")
    assert W.run_due(cfg, db, now=NOW + 60, net=net) == 0  # not due
    assert W.run_due(cfg, db, now=NOW + 16 * 60, net=net) == 1  # due, shallow
    assert sum(1 for c in net.calls if c[0] == "TLS") == tls  # no cert/DNS until deep_interval_hours
    W.run_due(cfg, db, now=NOW + 7 * 3600, net=net)
    assert sum(1 for c in net.calls if c[0] == "TLS") == tls + 1
    cfg.web.enabled = False
    assert W.run_due(cfg, db, now=NOW + 99 * 3600, net=net) == 0


def test_removed_site_is_not_checked(cfg, db):
    W.add_site(db, "example.com")
    assert W.remove_site(db, "https://example.com/")
    assert W.run_due(cfg, db, now=NOW, net=healthy()) == 0 and W.sites(db) == []


def test_scheduler_runs_web_checks_in_background(cfg, db, monkeypatch):
    started = []
    monkeypatch.setattr(W, "run_due", lambda *a, **k: started.append(1) or 0)
    W.add_site(db, "example.com")
    t = W.run_in_background(cfg, db)
    assert t is not None
    t.join(2)
    assert started == [1]


# ---- CLI, dashboard, report ------------------------------------------------------------------
def test_cli_add_check_list_remove(cfg, db, monkeypatch, capsys):
    monkeypatch.setattr(cli, "load_config", lambda _: cfg)
    assert cli.main(["web", "add", "1.2.3.4"]) == 1
    assert cli.main(["web", "add", "https://Example.com/"]) == 0
    assert "monitoring example.com" in capsys.readouterr().out
    monkeypatch.setattr(W, "Net", lambda *a, **k: healthy())
    assert cli.main(["web", "check", "example.com"]) == 0
    out = capsys.readouterr().out
    assert "UP" in out and "GOOD" in out and "expires in" in out
    assert cli.main(["web", "list", "--json"]) == 0
    assert json.loads(capsys.readouterr().out)[0]["domain"] == "example.com"
    assert cli.main(["web", "check", "other.com"]) == 1
    assert cli.main(["web", "remove", "example.com"]) == 0 and cli.main(["web", "remove", "example.com"]) == 1


def test_dashboard_websites_page(cfg, db, monkeypatch):
    from fastapi.testclient import TestClient

    from sentinel.dashboard.app import create_app
    from tests.test_dashboard import csrf_from, login

    s = W.add_site(db, "example.com")
    hostile = healthy(txt={"example.com": ['v=spf1 <script>alert(1)</script> ?all']})
    W.check_site(cfg, db, s, net=hostile, now=time.time())
    c = login(TestClient(create_app(cfg, db), base_url="http://127.0.0.1"), cfg, db)
    page = c.get("/websites")
    assert page.status_code == 200 and "example.com" in page.text and "<script>alert(1)" not in page.text
    tok = csrf_from(page.text)
    assert c.post("/websites/add", data={"domain": "acme.example.net"}, follow_redirects=False).status_code == 403
    r = c.post("/websites/add", data={"domain": "acme-dental.com", "csrf_token": tok}, follow_redirects=False)
    assert r.status_code == 303 and "msg=added" in r.headers["location"]
    r = c.post("/websites/add", data={"domain": "10.0.0.1", "csrf_token": tok}, follow_redirects=False)
    assert "msg=invalid" in r.headers["location"]
    assert {x["domain"] for x in W.sites(db)} == {"example.com", "acme-dental.com"}
    monkeypatch.setattr(W, "Net", lambda *a, **k: healthy("acme-dental.com"))
    new = next(x for x in W.sites(db) if x["domain"] == "acme-dental.com")
    r = c.post(f"/websites/{new['id']}/check", data={"csrf_token": tok}, follow_redirects=False)
    assert r.status_code == 303
    for _ in range(100):
        if next(x for x in W.sites(db) if x["domain"] == "acme-dental.com")["state"]:
            break
        time.sleep(0.05)
    assert "good" in c.get("/websites").text
    assert c.post(f"/websites/{new['id']}/remove", data={"csrf_token": tok}, follow_redirects=False).status_code == 303
    assert c.post("/websites/999/remove", data={"csrf_token": tok}).status_code == 404


def test_monthly_report_section(cfg, db):
    from sentinel import security_report as R

    s = W.add_site(db, "example.com")
    now = time.time()
    W.check_site(cfg, db, s, net=healthy(txt={"example.com": [], "_dmarc.example.com": []}), now=now)
    month = time.strftime("%Y-%m", time.gmtime(now))
    d = R.collect(cfg, db, month, now=now + 1)
    [w] = d.websites
    assert w["domain"] == "example.com" and w["uptime"] == 100.0 and w["email_grade"] == "poor"
    assert any("not protected against forgery" in p for p in d.problems)
    html = R.render_html(cfg, d)
    assert "Websites and email domains" in html and "example.com" in html
    monkeypatch_engine = R.ENV_PDF_ENGINE
    import os
    old = os.environ.get(monkeypatch_engine)
    os.environ[monkeypatch_engine] = "reportlab"
    try:
        pdf = R.render_pdf(cfg, d, html)
    finally:
        if old is None:
            os.environ.pop(monkeypatch_engine, None)
        else:
            os.environ[monkeypatch_engine] = old
    assert pdf.startswith(b"%PDF")


# ---- the safety test: only GET/HEAD, TLS handshakes and DNS queries ----------------------------
class Recorder:
    def __init__(self):
        self.http: list[tuple[str, str, str, dict, object]] = []
        self.dns: list[bytes] = []
        self.tls: list[str] = []
        self.other: list[str] = []


def dns_answer(query: bytes, records: list[str]) -> bytes:
    qid = struct.unpack(">H", query[:2])[0]
    header = struct.pack(">HHHHHH", qid, 0x8180, 1, len(records), 0, 0)
    body = query[12:]
    for r in records:
        data = bytes([len(r)]) + r.encode()
        body += b"\xc0\x0c" + struct.pack(">HHIH", 16, 1, 300, len(data)) + data
    return header + body


def test_only_get_head_tls_and_dns_leave_the_machine(cfg, db, monkeypatch):
    rec = Recorder()

    class FakeResp:
        def __init__(self, status, headers):
            self.status, self._h = status, headers

        def getheaders(self):
            return list(self._h.items())

        def read(self, n=-1):
            return b"<html></html>"

    class FakeHTTP:
        scheme = "http"

        def __init__(self, host, port=None, timeout=None, context=None):
            self.host = host

        def request(self, method, url, body=None, headers=None):
            rec.http.append((self.scheme, method, url, dict(headers or {}), body))

        def getresponse(self):
            if self.scheme == "http":
                return FakeResp(301, {"Location": f"https://{self.host}/"})
            return FakeResp(200, GOOD_HEADERS)

        def close(self):
            pass

    class FakeHTTPS(FakeHTTP):
        scheme = "https"

    class FakeTLS:
        def __init__(self, host):
            rec.tls.append(host)

        def getpeercert(self):
            return {"notAfter": "Jan  1 00:00:00 2099 GMT", "issuer": ((("organizationName", "Test CA"),),)}

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def sendall(self, *_):  # nothing may be written over the TLS connection
            rec.other.append("tls-write")

    class FakeCtx:
        def wrap_socket(self, raw, server_hostname=None):
            return FakeTLS(server_hostname)

    class FakeRaw:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def sendall(self, *_):
            rec.other.append("raw-write")

    def fake_create_connection(addr, timeout=None, *a, **k):
        if addr[1] != 443:
            rec.other.append(f"connect {addr}")
        return FakeRaw()

    answers = {"example.com": ["v=spf1 -all"], "_dmarc.example.com": ["v=DMARC1; p=reject"],
               "selector1._domainkey.example.com": ["v=DKIM1; p=MIGf"]}

    class FakeUDP:
        def __init__(self, *a, **k):
            self.reply = b""

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def settimeout(self, t):
            pass

        def sendto(self, data, addr):
            assert addr[1] == 53
            rec.dns.append(data)
            labels, off = [], 12
            while data[off]:
                labels.append(data[off + 1:off + 1 + data[off]].decode())
                off += 1 + data[off]
            self.reply = dns_answer(data, answers.get(".".join(labels), []))

        def recvfrom(self, n):
            return self.reply, ("192.0.2.53", 53)

        def connect(self, *a):
            rec.other.append("udp-connect")

    monkeypatch.setattr(http.client, "HTTPConnection", FakeHTTP)
    monkeypatch.setattr(http.client, "HTTPSConnection", FakeHTTPS)
    monkeypatch.setattr(ssl, "create_default_context", lambda *a, **k: FakeCtx())
    monkeypatch.setattr(socket, "create_connection", fake_create_connection)
    monkeypatch.setattr(socket, "socket", FakeUDP)

    net = W.Net(timeout=2, dns_servers=["192.0.2.53"])
    s = W.add_site(db, "example.com")
    st = W.check_site(cfg, db, s, net=net, now=time.time(), deep=True,
                      engine=AlertEngine(cfg, db, transports={"email": MockTransport(), "sms": MockTransport()}))
    assert st["email"]["grade"] == "good" and st["cert"]["valid"] and st["http"]["up"]

    assert rec.other == []
    assert rec.http and {m for _, m, *_ in rec.http} <= set(W.ALLOWED_METHODS)
    for scheme, method, url, headers, body in rec.http:
        assert body is None and url == "/" and set(headers) == {"User-Agent", "Accept"}
        assert "cookie" not in {h.lower() for h in headers} and "authorization" not in {h.lower() for h in headers}
    assert rec.tls == ["example.com"]
    for q in rec.dns:  # standard recursive queries for TXT records, nothing else
        qid, flags, qd, an, ns, ar = struct.unpack(">HHHHHH", q[:12])
        assert flags == 0x0100 and (qd, an, ns, ar) == (1, 0, 0, 0)
        assert q[-4:] == struct.pack(">HH", 16, 1)
    # SPF, DMARC, each selector, and (Phase 3D) one random selector to rule out a wildcard
    assert len(rec.dns) == 3 + len(cfg.web.dkim_selectors)


def test_net_refuses_anything_but_get_and_head():
    net = W.Net(timeout=1, dns_servers=["192.0.2.1"])
    for m in ("POST", "PUT", "DELETE", "OPTIONS", "PATCH", "TRACE", "CONNECT"):
        with pytest.raises(W.WebError):
            net.request(m, "https://example.com/")
    for url in ("https://user:pw@example.com/", "https://example.com/?q=1", "ftp://example.com/", "file:///etc/passwd"):
        with pytest.raises(W.WebError):
            net.request("GET", url)


def test_source_sends_no_other_methods():
    src = Path(W.__file__).read_text(encoding="utf-8")
    for bad in ('"POST"', '"PUT"', '"DELETE"', '"PATCH"', "sendmail", "smtplib", "subprocess", "urlopen("):
        assert bad not in src


def test_dns_parser_handles_nxdomain_and_truncation():
    q = W.build_query("example.com", 7)
    nx = struct.pack(">HHHHHH", 7, 0x8183, 1, 0, 0, 0) + q[12:]
    assert W.parse_txt_response(nx, 7) == ([], False)
    tc = struct.pack(">HHHHHH", 7, 0x8380, 1, 0, 0, 0) + q[12:]
    assert W.parse_txt_response(tc, 7) == ([], True)
    with pytest.raises(W.DnsError):
        W.parse_txt_response(dns_answer(q, ["x"]), 8)  # someone else's answer
    assert W.parse_txt_response(dns_answer(q, ["v=spf1 -all"]), 7) == (["v=spf1 -all"], False)
