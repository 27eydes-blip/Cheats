"""Phase 3D item 3: real network paths on localhost, no mocks in the transport.

* Email: a real SMTP exchange with a local SMTP server that offers STARTTLS with a throwaway certificate
  (made here, signed by a throwaway CA). Checks delivery, that TLS was on before any credential or message
  was sent, that an untrusted certificate is refused, and that a server without STARTTLS gets nothing.
* Fleet: a real check-in over HTTPS to the real fleet server (uvicorn, throwaway certificate) on localhost,
  then a certificate failure and proxy-style failures (a proxy that refuses CONNECT, a dead proxy), and a
  check-in through a working CONNECT proxy.

Nothing leaves the machine. Keys, certificates and secrets are generated at runtime and thrown away.
"""

from __future__ import annotations

import base64
import datetime as dt
import ipaddress
import json
import secrets
import select
import socket
import socketserver
import ssl
import threading
import time
from pathlib import Path

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from sentinel import fleet as F
from sentinel import fleet_server as FS
from sentinel.alerts import transports as T
from sentinel.alerts.transports import DeliveryError, Message, SmtpTransport
from sentinel.config import Config
from sentinel.db import Database

PROXY_VARS = ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy",
              "NO_PROXY", "no_proxy")


# ---- throwaway PKI -----------------------------------------------------------------------------
def _name(cn: str) -> x509.Name:
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])


def _cert(subject: str, key, issuer: str, issuer_key, ca: bool, sans: list[x509.GeneralName] | None = None):
    now = dt.datetime.now(dt.timezone.utc)
    b = (x509.CertificateBuilder().subject_name(_name(subject)).issuer_name(_name(issuer))
         .public_key(key.public_key()).serial_number(x509.random_serial_number())
         .not_valid_before(now - dt.timedelta(minutes=5)).not_valid_after(now + dt.timedelta(days=2))
         .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True)
         # Python 3.13 verifies strictly (VERIFY_X509_STRICT): key identifiers are required.
         .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
         .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer_key.public_key()),
                        critical=False))
    if sans:
        b = b.add_extension(x509.SubjectAlternativeName(sans), critical=False)
    if ca:
        b = b.add_extension(x509.KeyUsage(digital_signature=True, key_cert_sign=True, crl_sign=True,
                                          content_commitment=False, key_encipherment=False,
                                          data_encipherment=False, key_agreement=False, encipher_only=False,
                                          decipher_only=False), critical=True)
    return b.sign(issuer_key, hashes.SHA256())


def _pem(obj) -> bytes:
    if isinstance(obj, x509.Certificate):
        return obj.public_bytes(serialization.Encoding.PEM)
    return obj.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                             serialization.NoEncryption())


@pytest.fixture(scope="module")
def pki(tmp_path_factory) -> dict[str, str]:
    d = tmp_path_factory.mktemp("pki")
    ca_key = ec.generate_private_key(ec.SECP256R1())
    ca = _cert("Throwaway Test CA", ca_key, "Throwaway Test CA", ca_key, ca=True)
    key = ec.generate_private_key(ec.SECP256R1())
    sans = [x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]
    cert = _cert("localhost", key, "Throwaway Test CA", ca_key, ca=False, sans=sans)
    out = {}
    for name, obj in (("ca", ca), ("cert", cert), ("key", key)):
        p = Path(d) / f"{name}.pem"
        p.write_bytes(_pem(obj))
        out[name] = str(p)
    return out


@pytest.fixture
def no_proxy_env(monkeypatch):
    for v in PROXY_VARS:
        monkeypatch.delenv(v, raising=False)


# ---- a small, real SMTP server with STARTTLS -----------------------------------------------------
class MiniSMTP:
    """A real SMTP server on 127.0.0.1 (socketserver), with STARTTLS when given a certificate."""

    def __init__(self, pki: dict[str, str] | None, starttls: bool = True) -> None:
        self.ctx = None
        if pki:
            self.ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            self.ctx.load_cert_chain(pki["cert"], pki["key"])
        self.starttls = starttls and self.ctx is not None
        self.messages: list[dict] = []
        self.events: list[str] = []
        outer = self

        class Handler(socketserver.StreamRequestHandler):
            timeout = 10

            def handle(self) -> None:
                try:
                    outer.converse(self)
                except (OSError, ssl.SSLError) as exc:
                    outer.events.append(f"error:{type(exc).__name__}:{exc}")

        self.server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.1}, daemon=True)

    def start(self) -> None:
        self.thread.start()

    def converse(self, h: socketserver.StreamRequestHandler) -> None:
        conn, rfile = h.request, h.rfile
        tls = None

        def say(line: str) -> None:
            conn.sendall(line.encode() + b"\r\n")

        say("220 localhost ESMTP throwaway-test-server")
        mail: dict = {}
        while True:
            raw = rfile.readline()
            if not raw:
                return
            cmd = raw.decode("utf-8", "replace").strip()
            up = cmd.upper()
            self.events.append(f"{'tls' if tls else 'plain'}:{up.split(' ')[0]}")
            if up.startswith(("EHLO", "HELO")):
                caps = ["localhost"] + (["STARTTLS"] if self.starttls and not tls else []) + \
                       (["AUTH PLAIN"] if tls else []) + ["8BITMIME"]
                for c in caps[:-1]:
                    say(f"250-{c}")
                say(f"250 {caps[-1]}")
            elif up == "STARTTLS" and self.starttls and not tls:
                say("220 ready for TLS")
                conn = self.ctx.wrap_socket(conn, server_side=True)
                rfile = conn.makefile("rb")
                tls = conn.version()
            elif up.startswith("AUTH PLAIN"):
                parts = base64.b64decode(cmd.split(" ", 2)[2]).split(b"\0")
                mail["auth_user"], mail["auth_tls"] = parts[1].decode(), tls
                say("235 ok")
            elif up.startswith("MAIL FROM"):
                mail.update(sender=cmd[10:], tls=tls)
                say("250 ok")
            elif up.startswith("RCPT TO"):
                mail.setdefault("rcpt", []).append(cmd[8:])
                say("250 ok")
            elif up == "DATA":
                say("354 go ahead")
                lines = []
                while True:
                    ln = rfile.readline()
                    if ln in (b".\r\n", b""):
                        break
                    lines.append(ln)
                mail["data"] = b"".join(lines).decode("utf-8", "replace")
                self.messages.append(dict(mail))
                say("250 queued")
            elif up == "QUIT":
                say("221 bye")
                return
            else:
                say("502 not implemented")

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(5)


@pytest.fixture
def smtp_cfg(cfg: Config) -> Config:
    a = cfg.alerts
    a.email_transport, a.email_from, a.email_to = "smtp", "sentinel@test.invalid", ["owner@test.invalid"]
    a.smtp_host, a.smtp_security, a.timeout = "127.0.0.1", "starttls", 10
    return cfg


def _msg() -> Message:
    return Message(channel="email", to=["owner@test.invalid"], subject="Gleyde Sentinel: real STARTTLS test",
                   body="Canary accessed: C:/Shares/passwords.xlsx (path only, no content)")


def test_smtp_starttls_delivery_with_a_throwaway_certificate(smtp_cfg, pki):
    srv = MiniSMTP(pki)
    srv.start()
    try:
        smtp_cfg.alerts.smtp_port, smtp_cfg.alerts.smtp_ca_file = srv.port, pki["ca"]
        user, pw = "relay-user", secrets.token_urlsafe(18)
        try:
            SmtpTransport(smtp_cfg.alerts, user, pw).send(_msg())
        except DeliveryError as exc:
            pytest.fail(f"{exc}; server saw {srv.events}")
    finally:
        srv.close()
    [m] = srv.messages
    assert m["tls"] and m["tls"].startswith("TLSv1.") and m["tls"] >= "TLSv1.2", m
    assert m["auth_user"] == user and m["auth_tls"], "credentials must only be sent after STARTTLS"
    assert "real STARTTLS test" in m["data"] and "passwords.xlsx" in m["data"]
    assert pw not in m["data"]
    # nothing but EHLO/STARTTLS was said before TLS came up
    plain = [e for e in srv.events if e.startswith("plain:")]
    assert {e.split(":")[1] for e in plain} <= {"EHLO", "STARTTLS"}, srv.events


def test_smtp_refuses_an_untrusted_certificate(smtp_cfg, pki):
    srv = MiniSMTP(pki)
    srv.start()
    try:
        smtp_cfg.alerts.smtp_port = srv.port  # no smtp_ca_file: the throwaway CA is not trusted
        with pytest.raises(DeliveryError) as e:
            SmtpTransport(smtp_cfg.alerts, "relay-user", secrets.token_urlsafe(18)).send(_msg())
    finally:
        srv.close()
    assert "CERTIFICATE_VERIFY_FAILED" in str(e.value) or "certificate verify failed" in str(e.value), srv.events
    assert not srv.messages and not any("AUTH" in ev or "MAIL" in ev for ev in srv.events)


def test_smtp_without_starttls_sends_nothing_in_clear(smtp_cfg):
    srv = MiniSMTP(None, starttls=False)
    srv.start()
    try:
        smtp_cfg.alerts.smtp_port = srv.port
        with pytest.raises(DeliveryError) as e:
            SmtpTransport(smtp_cfg.alerts, "relay-user", secrets.token_urlsafe(18)).send(_msg())
    finally:
        srv.close()
    assert "STARTTLS" in str(e.value), (str(e.value), srv.events)
    assert not srv.messages and not any(ev.startswith("plain:AUTH") or ev.startswith("plain:MAIL")
                                        for ev in srv.events), srv.events


def test_smtp_missing_ca_file_is_a_delivery_error(smtp_cfg, tmp_path):
    smtp_cfg.alerts.smtp_port, smtp_cfg.alerts.smtp_ca_file = 1, str(tmp_path / "missing.pem")
    with pytest.raises(DeliveryError):
        SmtpTransport(smtp_cfg.alerts, None, None).send(_msg())


def test_tls_context_keeps_verification_on(pki):
    ctx = T.tls_context(pki["ca"])
    assert ctx.verify_mode == ssl.CERT_REQUIRED and ctx.check_hostname


# ---- fleet check-in over real TLS ----------------------------------------------------------------
def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Engine:
    def __init__(self) -> None:
        self.raised = []

    def raise_alert(self, inp, result=None):
        self.raised.append(inp)
        return {}, True


@pytest.fixture
def fleet(cfg: Config, pki, tmp_path, monkeypatch, no_proxy_env):
    import uvicorn

    secret = secrets.token_urlsafe(32)
    cid = "tls-dental"
    scfg = Config(data_dir=tmp_path / "server")
    scfg.ensure_dirs()
    sdb = FS.fleet_db(scfg)
    engine = Engine()
    app = FS.create_fleet_app(scfg, sdb, engine=engine, secret_for=lambda c: secret if c == cid else None)
    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error",
                                           ssl_certfile=pki["cert"], ssl_keyfile=pki["key"]))
    t = threading.Thread(target=server.run, daemon=True)
    t.start()
    end = time.monotonic() + 15
    while not server.started and time.monotonic() < end:
        time.sleep(0.05)
    assert server.started, "fleet server did not start"
    cfg.client.name = "TLS Dental"
    cfg.client.machines = ["FRONTDESK-1"]
    cfg.fleet.enabled, cfg.fleet.client_id = True, cid
    cfg.fleet.url, cfg.fleet.ca_file, cfg.fleet.timeout = f"https://localhost:{port}/api/checkin", pki["ca"], 10
    cfg.ensure_dirs()
    monkeypatch.setenv(F.ENV_SECRET, secret)
    yield {"cfg": cfg, "sdb": sdb, "port": port, "secret": secret, "engine": engine}
    server.should_exit = True
    t.join(10)


def test_fleet_checkin_over_real_tls(fleet, db: Database):
    res = F.checkin(fleet["cfg"], db)
    assert res.ok and res.status == 200, res.message
    [row] = FS.machines(fleet["sdb"], time.time(), 45)
    assert (row["client_id"], row["machine"]) == ("tls-dental", "FRONTDESK-1")
    assert fleet["secret"] not in json.dumps(row)


def test_fleet_checkin_refuses_an_untrusted_certificate(fleet, db: Database):
    fleet["cfg"].fleet.ca_file = ""
    res = F.checkin(fleet["cfg"], db)
    assert not res.ok and res.status is None
    assert "CERTIFICATE_VERIFY_FAILED" in res.message or "certificate verify failed" in res.message
    assert FS.machines(fleet["sdb"], time.time(), 45) == []
    assert fleet["secret"] not in json.dumps(F.last_checkin(db))


def test_fleet_checkin_wrong_host_name_is_refused(fleet, db: Database, pki):
    # 127.0.0.2 is loopback but not in the certificate: the name check must fail, not be skipped
    if not hasattr(socket, "AF_INET") or _loopback_alias_missing():
        pytest.skip("127.0.0.2 not routable here")
    fleet["cfg"].fleet.url = f"https://127.0.0.2:{fleet['port']}/api/checkin"
    res = F.checkin(fleet["cfg"], db)
    assert not res.ok


def _loopback_alias_missing() -> bool:
    try:
        with socket.create_connection(("127.0.0.2", 9), timeout=0.5):
            return False
    except ConnectionRefusedError:
        return False
    except OSError:
        return True


class ConnectProxy(threading.Thread):
    """A CONNECT proxy on localhost: either refuses (like a corporate proxy wanting a login) or tunnels."""

    def __init__(self, refuse: bool) -> None:
        super().__init__(daemon=True)
        self.refuse = refuse
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(4)
        self.sock.settimeout(0.2)
        self.port = self.sock.getsockname()[1]
        self.requests: list[str] = []
        self.stop = threading.Event()

    def run(self) -> None:
        while not self.stop.is_set():
            try:
                c, _ = self.sock.accept()
            except OSError:
                continue
            threading.Thread(target=self.handle, args=(c,), daemon=True).start()

    def handle(self, c: socket.socket) -> None:
        c.settimeout(10)
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = c.recv(4096)
            if not chunk:
                c.close()
                return
            head += chunk
        line = head.split(b"\r\n", 1)[0].decode()
        self.requests.append(line)
        if self.refuse or not line.startswith("CONNECT "):
            c.sendall(b"HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\n"
                      b"Content-Length: 0\r\nConnection: close\r\n\r\n")
            c.close()
            return
        host, port = line.split(" ")[1].rsplit(":", 1)
        up = socket.create_connection(("127.0.0.1" if host == "localhost" else host, int(port)), timeout=10)
        c.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
        socks = [c, up]
        try:
            while True:
                r, _, _ = select.select(socks, [], [], 10)
                if not r:
                    break
                for s in r:
                    data = s.recv(65536)
                    if not data:
                        return
                    (up if s is c else c).sendall(data)
        except OSError:
            pass
        finally:
            c.close()
            up.close()

    def close(self) -> None:
        self.stop.set()
        self.join(5)
        self.sock.close()


def test_fleet_checkin_through_a_proxy_that_refuses(fleet, db: Database, monkeypatch):
    px = ConnectProxy(refuse=True)
    px.start()
    try:
        monkeypatch.setenv("HTTPS_PROXY", f"http://127.0.0.1:{px.port}")
        res = F.checkin(fleet["cfg"], db)
    finally:
        px.close()
    assert px.requests and px.requests[0].startswith("CONNECT localhost:")
    assert not res.ok and "407" in res.message, res.message
    assert FS.machines(fleet["sdb"], time.time(), 45) == []
    assert fleet["secret"] not in res.message


def test_fleet_checkin_with_a_dead_proxy(fleet, db: Database, monkeypatch):
    monkeypatch.setenv("HTTPS_PROXY", f"http://127.0.0.1:{_free_port()}")
    res = F.checkin(fleet["cfg"], db)
    assert not res.ok and res.status is None and res.message
    assert F.last_checkin(db)["ok"] is False


def test_fleet_checkin_through_a_working_connect_proxy(fleet, db: Database, monkeypatch):
    px = ConnectProxy(refuse=False)
    px.start()
    try:
        monkeypatch.setenv("HTTPS_PROXY", f"http://127.0.0.1:{px.port}")
        res = F.checkin(fleet["cfg"], db)
    finally:
        px.close()
    assert res.ok, res.message
    # HTTP/1.0 on Python 3.11, HTTP/1.1 later: either way one CONNECT and nothing else
    assert len(px.requests) == 1 and px.requests[0].startswith(f"CONNECT localhost:{fleet['port']} HTTP/1.")
    # end-to-end TLS through the tunnel: the proxy only saw the CONNECT line, never the signed body
    [row] = FS.machines(fleet["sdb"], time.time(), 45)
    assert row["machine"] == "FRONTDESK-1"


def test_ehlo_name_needs_no_dns(monkeypatch):
    """smtplib's default EHLO name is a reverse DNS lookup, which stalled on real macOS runners."""
    import socket

    from sentinel.alerts.transports import ehlo_name

    monkeypatch.setattr(socket, "getfqdn", lambda *a: (_ for _ in ()).throw(AssertionError("DNS lookup")))
    monkeypatch.setattr(socket, "gethostname", lambda: "Pats-MacBook.local")
    assert ehlo_name() == "Pats-MacBook.local"
    monkeypatch.setattr(socket, "gethostname", lambda: "bad name with spaces")
    assert ehlo_name() == "[127.0.0.1]"
