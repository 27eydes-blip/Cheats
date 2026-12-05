"""Phase 3D item 3: what the real network showed the website monitor.

A resolver that answers "no records" for everything (a filtering / intercepting DNS, met for real
in a sandboxed network) made the monitor report "no SPF, no DMARC: not protected" for domains that
have both. Now an empty answer is only trusted when the zone itself (its SOA) is visible."""

from __future__ import annotations

import socket
import struct
import threading

import pytest

from sentinel import webmon as W


class Net:
    def __init__(self, records: dict[str, list[str]], zone: bool | None) -> None:
        self.records, self.zone = records, zone

    def txt(self, name):
        return self.records.get(name, [])

    def zone_visible(self, name):
        return self.zone


def test_lying_resolver_gives_unknown_not_a_false_alarm():
    e = W.check_email(Net({}, zone=False), "github.com", ["google"])
    assert e["grade"] == "unknown" and "filtering" in e["verdict"]


def test_really_missing_records_are_still_reported():
    e = W.check_email(Net({}, zone=True), "no-email.example", ["google"])
    assert e["grade"] == "poor"


def test_no_answer_from_the_probe_keeps_the_old_behaviour():
    assert W.check_email(Net({}, zone=None), "x.example", ["google"])["grade"] == "poor"


def test_records_present_skip_the_probe():
    recs = {"good.example": ["v=spf1 -all"], "_dmarc.good.example": ["v=DMARC1; p=reject"]}
    assert W.check_email(Net(recs, zone=False), "good.example", [])["grade"] == "good"


def _udp_dns(answer_counts: tuple[int, int]):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.bind(("127.0.0.1", 0))
    s.settimeout(5)

    def serve():
        try:
            q, addr = s.recvfrom(512)
        except OSError:
            return
        qid = struct.unpack(">H", q[:2])[0]
        an, ns = answer_counts
        s.sendto(struct.pack(">HHHHHH", qid, 0x8180, 1, an, ns, 0) + q[12:], addr)

    t = threading.Thread(target=serve, daemon=True)
    t.start()
    return s, t


@pytest.mark.parametrize("counts,expected", [((0, 0), False), ((1, 0), True), ((0, 1), True)])
def test_dns_has_records_reads_answer_and_authority_counts(monkeypatch, counts, expected):
    srv, t = _udp_dns(counts)
    port = srv.getsockname()[1]
    real_sendto = socket.socket.sendto

    class Sock(socket.socket):
        def sendto(self, data, addr):  # the client always uses port 53: point it at the test server
            return real_sendto(self, data, ("127.0.0.1", port))

    monkeypatch.setattr(W.socket, "socket", Sock)
    try:
        assert W.dns_has_records("example.com", "127.0.0.1", 3, W.SOA) is expected
    finally:
        t.join(5)
        srv.close()


def test_windows_dns_servers_parses_powershell_output(monkeypatch):
    class R:
        stdout = "10.0.0.2\r\n\r\nfec0:0:0:ffff::1\r\n0.0.0.0\r\nnot-an-ip\r\n10.0.0.2\r\n"

    from sentinel import netinfo

    monkeypatch.setattr(netinfo, "_win_dns", None)
    monkeypatch.setattr(netinfo.subprocess, "run", lambda *a, **k: R())
    assert netinfo.windows_dns_servers() == ["10.0.0.2", "fec0:0:0:ffff::1"]


def test_dkim_state_parses_tags():
    assert W.dkim_state(["v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC"]) == "key"
    assert W.dkim_state(["v=DKIM1; p="]) == "revoked"  # RFC 6376 null key: this domain does not sign
    assert W.dkim_state(["v=DKIM1; p= "]) == "revoked"
    assert W.dkim_state(["v=spf1 -all"]) is None
    assert W.dkim_state([]) is None


class _Dns:
    def __init__(self, answer):
        self.answer = answer

    def txt(self, name):
        if name.startswith("_dmarc."):
            return ["v=DMARC1; p=reject"]
        if "._domainkey." in name:
            return self.answer(name)
        return ["v=spf1 -all"]


def test_wildcard_dkim_is_not_counted_as_a_key():
    """Seen on the real internet: example.com answered every selector name; a random one too."""
    r = W.check_email(_Dns(lambda n: ["v=DKIM1; p="]), "example.com", ["default", "google", "selector1"])
    assert r["dkim"]["found"] == [] and r["dkim"]["wildcard"] is True
    r = W.check_email(_Dns(lambda n: ["v=DKIM1; p=MIIBkey"]), "example.com", ["default", "google"])
    assert r["dkim"]["found"] == [] and r["dkim"]["wildcard"] is True and "wildcard" in " ".join(r["issues"])


def test_real_selector_without_wildcard_is_found():
    r = W.check_email(_Dns(lambda n: ["v=DKIM1; p=MIIBkey"] if n.startswith("google.") else []), "ex.com",
                      ["default", "google"])
    assert r["dkim"] == {"found": ["google"], "revoked": [], "wildcard": False, "checked": 2}
    assert r["grade"] == "good"


def test_dns_reply_from_another_address_is_ignored(monkeypatch):
    """Release-candidate review #12: an answer must come from the server that was asked."""
    sent: list[int] = []

    class Spoofed:
        def __init__(self, *a):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def settimeout(self, t):
            pass

        def sendto(self, data, addr):
            sent.append(struct.unpack(">H", data[:2])[0])
            self.q = data

        def recvfrom(self, n):  # a correct-looking answer, but from somewhere else
            return struct.pack(">HHHHHH", sent[-1], 0x8180, 1, 1, 0, 0) + self.q[12:], ("203.0.113.9", 53)

    monkeypatch.setattr(W.socket, "socket", Spoofed)
    with pytest.raises(W.DnsError, match="no answer"):
        W.dns_has_records("example.com", "127.0.0.1", 3, W.SOA)
    assert W._same_ip("::1", "0:0:0:0:0:0:0:1") and not W._same_ip("10.0.0.1", "10.0.0.2")
