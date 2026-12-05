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
