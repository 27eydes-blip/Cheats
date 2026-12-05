"""Phase 3C item 1: property tests and fuzzing of every surface that reads hostile input.

Each test states the contract of a surface (what it may return or raise) and lets hypothesis
look for an input that breaks it: archives (bombs, nesting, malformed, path tricks), file names,
config files, the fleet protocol (HMAC, timestamps, payloads), dashboard and fleet-server
request handling, and report rendering. Inputs that broke a contract are pinned below the
property as ``@example`` cases, so they are re-run on every build even if the random search
changes.

The search is derandomised (the same examples on every run, so CI is not flaky). For a deeper
local run: GLEYDE_FUZZ_EXAMPLES=2000 pytest tests/test_fuzz.py
"""
from __future__ import annotations

import gzip
import hashlib
import hmac
import io
import json
import math
import os
import re
import tarfile
import time
import tracemalloc
import zipfile
from pathlib import Path

import pytest

pytestmark = pytest.mark.filterwarnings("ignore:Duplicate name:UserWarning")
from fastapi.testclient import TestClient
from hypothesis import HealthCheck, example, given, settings
from hypothesis import strategies as st

from sentinel import fleet as F
from sentinel import fleet_server as FS
from sentinel import security_report as R
from sentinel.config import Config, load_config
from sentinel.dashboard import auth
from sentinel.dashboard import reports as DR
from sentinel.db import Database
from sentinel.scanner import archive as A
from sentinel.scanner import checks
from sentinel.scanner.filetype import sniff

N = int(os.environ.get("GLEYDE_FUZZ_EXAMPLES", "150"))
FUZZ = settings(max_examples=N, deadline=None, derandomize=True, database=None,
                suppress_health_check=[HealthCheck.function_scoped_fixture, HealthCheck.too_slow,
                                       HealthCheck.data_too_large])

# Text that has broken parsers and renderers before: markup, template syntax, bidi overrides,
# line separators, NUL, surrogate-ish code points, path tricks.
NASTY = st.sampled_from([
    "<script>alert(1)</script>", "\"'><img src=x onerror=alert(2)>", "{{7*7}}", "{% raw %}", "${7*7}",
    "\u202egnp.exe", "\u2028", "\u2066x\u2069", "\x00", "\r\n", "..", "../../etc/passwd", "..\\..\\win.ini",
    "C:\\Windows\\x", "/abs/path", "con", "nul.txt", "a" * 300, "\ufeff", "\udcff", "\U0001f600",
    "NaN", "Infinity", "-0", "1e999", "%2e%2e%2f", "\\\\server\\share",
])
TEXT = st.one_of(st.text(max_size=120), NASTY, st.lists(NASTY, max_size=4).map("".join))


# ---- archive inspection ---------------------------------------------------------------------
def inspect_bytes(blob: bytes, name: str, limits: A.Limits | None = None):
    seen: list[str] = []

    def analyze(member: str, data: bytes):
        seen.append(member)
        return checks.check_extensions(Path(member.rsplit("!/", 1)[-1] or "x"), data[:4096])

    lim = limits or A.Limits(max_total=4 << 20, max_member=1 << 20, max_entries=200,
                             deadline=time.monotonic() + 10)
    findings, insp, _ = A.inspect(blob, sniff(blob[:4096], name), name, lim, analyze)
    return findings, insp, seen


def make_zip(members: list[tuple[str, bytes]], method: int = zipfile.ZIP_DEFLATED) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", method) as zf:
        for n, data in members:
            zf.writestr(zipfile.ZipInfo(n or "x"), data)
    return buf.getvalue()


def make_tar(members: list[tuple[str, bytes]]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for n, data in members:
            ti = tarfile.TarInfo(n or "x")
            ti.size = len(data)
            tf.addfile(ti, io.BytesIO(data))
    return buf.getvalue()


MEMBER_NAME = st.one_of(st.text(min_size=1, max_size=60).filter(lambda s: "\x00" not in s),
                        NASTY.filter(lambda s: s and "\x00" not in s and "\udcff" not in s))
MEMBERS = st.lists(st.tuples(MEMBER_NAME, st.binary(max_size=2000)), max_size=8)


@FUZZ
@given(st.binary(max_size=4096), st.sampled_from(["a.zip", "a.tar", "a.gz", "a.tgz", "a.docx", "a.jar"]))
@example(b"PK\x03\x04" + b"\xff" * 60, "a.zip")
@example(b"\x1f\x8b\x08\x00" + b"\x00" * 6 + b"\xff" * 40, "a.gz")
def test_archive_random_bytes_never_raise(blob, name):
    """Malformed containers end in a note, never an exception."""
    findings, insp, _ = inspect_bytes(blob, name)
    assert insp.bytes_out <= 4 << 20


@FUZZ
@given(MEMBERS, st.sampled_from(["zip", "tar", "tgz"]), st.integers(0, 4000), st.integers(0, 255))
def test_archive_mutated_valid_containers(members, kind, offset, byte):
    """A valid archive with one byte flipped, or cut short, still never raises."""
    blob = make_zip(members) if kind == "zip" else make_tar(members)
    if kind == "tgz":
        blob = gzip.compress(blob)
    name = {"zip": "m.zip", "tar": "m.tar", "tgz": "m.tgz"}[kind]
    for variant in (blob[:offset], blob[:offset] + bytes([byte]) + blob[offset + 1:]):
        inspect_bytes(variant, name)


@FUZZ
@given(MEMBERS)
def test_archive_member_names_are_labels_only(members):
    """Path tricks in member names are display labels: nothing is written, every member is seen
    under the archive's own label, and inspection never touches the disk."""
    blob = make_zip(members)
    before = set(Path.cwd().iterdir())
    _, insp, seen = inspect_bytes(blob, "names.zip")
    assert set(Path.cwd().iterdir()) == before
    assert all(s.startswith("names.zip!/") for s in seen)
    assert len(seen) <= len(members) * 2 + 1


def nest(levels: int, inner: bytes = b"hello", kinds: str = "zt") -> tuple[bytes, str]:
    blob, name = inner, "x.txt"
    for i in range(levels):
        if kinds[i % len(kinds)] == "z":
            blob, name = make_zip([(name, blob)]), f"l{i}.zip"
        else:
            blob, name = make_tar([(name, blob)]), f"l{i}.tar"
    return blob, name


@FUZZ
@given(st.integers(1, 12), st.integers(1, 6), st.sampled_from(["z", "t", "zt", "tz"]))
def test_archive_nesting_respects_depth(levels, max_depth, kinds):
    blob, name = nest(levels, kinds=kinds)
    lim = A.Limits(max_depth=max_depth, deadline=time.monotonic() + 10)
    _, insp, seen = inspect_bytes(blob, name, lim)
    depth = max(s.count("!/") for s in seen) if seen else 0
    assert depth <= max_depth
    if levels > max_depth:
        assert insp.too_deep  # a signal (Phase 3C), not only a note


@pytest.mark.parametrize("kind", ["zip-ratio", "gzip", "zip-of-zips", "many-entries", "tar-big"])
def test_archive_bombs_stay_bounded(kind):
    """Classic bombs: memory stays within a small multiple of the limits, and time stays short."""
    big = b"\x00" * (64 << 20)
    if kind == "zip-ratio":
        blob, name = make_zip([("zeros.bin", big)]), "bomb.zip"
    elif kind == "gzip":
        blob, name = gzip.compress(big, 9), "bomb.gz"
    elif kind == "zip-of-zips":
        inner = make_zip([(f"z{i}.bin", b"\x00" * (8 << 20)) for i in range(4)])
        blob, name = make_zip([(f"inner{i}.zip", inner) for i in range(16)]), "nested.zip"
    elif kind == "many-entries":
        blob, name = make_zip([(f"f{i}.txt", b"x") for i in range(5000)], zipfile.ZIP_STORED), "many.zip"
    else:
        blob, name = make_tar([("big.bin", b"\x01" * (40 << 20))]), "big.tar"
    del big
    # Deadline = hang guard only; the size and entry limits must be what stops it (checked via timed_out).
    lim = A.Limits(max_total=8 << 20, max_member=2 << 20, max_entries=1000, deadline=time.monotonic() + 120)
    tracemalloc.start()
    _, insp, _ = inspect_bytes(blob, name, lim)
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    assert not insp.timed_out, insp.notes
    assert insp.bytes_out <= lim.max_total + lim.max_member
    assert peak < len(blob) + 48 * (1 << 20), f"peak {peak >> 20} MiB"
    assert insp.notes, "a bomb should leave a note"


# ---- file names and paths -----------------------------------------------------------------------
@FUZZ
@given(TEXT, st.binary(max_size=64))
@example("invoice.pdf\u202eexe.scr", b"MZ")
@example("a" * 300 + ".pdf.exe", b"MZ")
def test_name_checks_never_raise(name, sample):
    if "\x00" in name or not name:
        return
    checks.check_extensions(Path(name), sample)
    sniff(sample, name)


@FUZZ
@given(TEXT)
def test_safe_display_text(value):
    """Display text for reports and the fleet: no control, bidi or line-separator characters."""
    for out in (R.safe_text(value), F.clean_text(value, 200), F.safe_name(value)):
        assert not re.search("[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]", out)
    assert re.fullmatch(r"[\w .()'-]*", F.safe_name(value))
    assert len(R.safe_text(value, 40)) <= 40
    assert re.fullmatch(r"[a-z0-9-]{1,40}", R.slug(value))


@FUZZ
@given(TEXT)
@example("/\t/evil.example")
@example("/\n/evil.example")
@example("/\\evil.example")
@example("//evil.example")
@example("/%09/evil.example")
def test_safe_next_is_same_site(target):
    """The post-login redirect never leaves the site, including after a browser strips tabs and
    newlines from the URL (WHATWG URL parsing) or turns a backslash into a slash."""
    out = auth.safe_next(target)
    browser = re.sub(r"[\t\n\r]", "", out).replace("\\", "/")
    assert browser.startswith("/") and not browser.startswith("//")
    assert not re.search(r"[\x00-\x20\x7f]", out)


@FUZZ
@given(st.one_of(st.none(), TEXT))
def test_host_and_origin_checks_never_raise(h):
    auth.host_allowed(h)
    auth.origin_allowed(h)


# ---- config parsing -------------------------------------------------------------------------------
def toml_value():
    scalar = st.one_of(st.booleans(), st.integers(-10**6, 10**6), st.floats(allow_nan=False, allow_infinity=False),
                       st.text(max_size=20).filter(lambda s: "\x00" not in s and "\udcff" not in s))
    return st.one_of(scalar, st.lists(scalar, max_size=3), st.dictionaries(st.sampled_from(["a", "b"]), scalar,
                                                                            max_size=2))


def toml_lit(v) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(v) if not (isinstance(v, float) and v == int(v) and abs(v) < 1e15) else f"{v:.1f}"
    if isinstance(v, str):
        return json.dumps(v)
    if isinstance(v, list):
        return "[" + ", ".join(toml_lit(x) for x in v) + "]"
    return "{" + ", ".join(f"{k} = {toml_lit(x)}" for k, x in v.items()) + "}"


SECTION_KEYS = sorted({(s, f.name) for s, cls in __import__("sentinel.config", fromlist=["_SECTIONS"])._SECTIONS.items()
                       for f in __import__("dataclasses").fields(cls)})


@FUZZ
@given(st.lists(st.tuples(st.sampled_from(SECTION_KEYS), toml_value()), max_size=6))
@example([(("web", "interval_minutes"), "x")])
@example([(("fleet_server", "allowed_hosts"), "abc")])
@example([(("alerts", "digest_time"), 5)])
@example([(("client", "routes"), {"a": 1})])
def test_config_values_of_any_type(tmp_path_factory, entries):
    """A config file with a value of the wrong type is a clear ValueError, never a crash."""
    by_section: dict[str, dict[str, object]] = {}
    for (sec, key), v in entries:
        by_section.setdefault(sec, {})[key] = v
    text = "\n".join(f"[{s}]\n" + "\n".join(f"{k} = {toml_lit(v)}" for k, v in kv.items())
                     for s, kv in by_section.items())
    p = tmp_path_factory.mktemp("cfg") / "sentinel.toml"
    p.write_text(text, encoding="utf-8")
    try:
        load_config(p)
    except ValueError:
        pass


@FUZZ
@given(st.binary(max_size=400))
@example(b"[scanner]\nmax_file_mb = 1e999\n")
@example(b"\xff\xfe[")
def test_config_random_bytes(tmp_path_factory, raw):
    p = tmp_path_factory.mktemp("cfg") / "sentinel.toml"
    p.write_bytes(raw)
    try:
        load_config(p)
    except (ValueError, UnicodeDecodeError):
        pass


# ---- fleet protocol: HMAC, timestamps, payloads ----------------------------------------------------
SECRET = "f" * 24 + "-fuzz-secret-0123456789"
CID = "acme"


def secret_for(cid: str) -> str | None:
    return SECRET if cid == CID else None


def signed(msg: object, raw: bytes | None = None) -> tuple[bytes, dict[str, str]]:
    body = raw if raw is not None else json.dumps(msg).encode()
    sig = "v1=" + hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()
    return body, {F.CLIENT_HEADER.lower(): CID, F.SIG_HEADER.lower(): sig}


@pytest.fixture
def fdb(cfg: Config) -> Database:
    return FS.fleet_db(cfg)


JSONISH = st.recursive(st.one_of(st.none(), st.booleans(), st.integers(), st.floats(), st.text(max_size=30), NASTY),
                       lambda c: st.one_of(st.lists(c, max_size=4), st.dictionaries(st.text(max_size=12), c, max_size=4)),
                       max_leaves=20)


@FUZZ
@given(JSONISH)
@example({"open_alerts": {"count": float("nan")}})
@example({"open_alerts": {"count": float("inf")}})
@example({"last_scan": {"files_scanned": float("-inf")}})
@example({"ruleset": {"rules": 1e308}})
def test_sanitize_payload_any_json(p):
    out = F.sanitize_payload(p)
    json.dumps(out, allow_nan=False)  # bounded, finite, serialisable
    assert len(json.dumps(out)) < 8000


@FUZZ
@given(st.dictionaries(st.sampled_from(["v", "client_id", "machine", "ts", "nonce", "payload", "x"]), JSONISH,
                       max_size=7), st.booleans())
@example({"v": F.PROTOCOL, "client_id": CID, "machine": "pc", "ts": float("nan"), "nonce": "n" * 24,
          "payload": {}}, True)
@example({"v": F.PROTOCOL, "client_id": CID, "machine": "pc", "ts": 10**400, "nonce": "n" * 24,
          "payload": {}}, True)
def test_verify_signed_garbage(fdb, msg, complete):
    """Even with a valid signature, a malformed message is Refused, never a crash, and the
    timestamp check cannot be bypassed with NaN or a huge number."""
    now = time.time()
    if complete:
        msg = {"v": F.PROTOCOL, "client_id": CID, "machine": "pc", "ts": now, "nonce": "n" * 24, "payload": {},
               **msg}
    try:
        body, headers = signed(msg)
    except (ValueError, OverflowError):
        return
    try:
        cid, machine, sent, payload = FS.verify(fdb, headers, body, now, 300, secret_for=secret_for)
    except FS.Refused as exc:
        assert 400 <= exc.status < 500
        return
    assert math.isfinite(sent) and abs(now - sent) <= 300
    json.dumps(payload, allow_nan=False)


@FUZZ
@given(st.dictionaries(st.text(max_size=20), st.text(max_size=80), max_size=4), st.binary(max_size=300))
def test_verify_unsigned_garbage(fdb, headers, body):
    with pytest.raises(FS.Refused):
        FS.verify(fdb, {k.lower(): v for k, v in headers.items()}, body, time.time(), 300, secret_for=secret_for)


@FUZZ
@given(st.binary(max_size=200), st.integers(0, 199), st.integers(1, 255))
def test_hmac_any_bit_flip_is_refused(fdb, body, pos, flip):
    msg = {"v": F.PROTOCOL, "client_id": CID, "machine": "pc", "ts": time.time(), "nonce": "n" * 24,
           "payload": {"version": body.hex()[:20]}}
    good, headers = signed(msg)
    pos %= len(good)
    bad = good[:pos] + bytes([good[pos] ^ flip]) + good[pos + 1:]
    with pytest.raises(FS.Refused):
        FS.verify(fdb, headers, bad, time.time(), 300, secret_for=secret_for)


# ---- request handling: dashboard and fleet server --------------------------------------------------
PATHS = st.one_of(
    st.sampled_from(["/", "/scans", "/scans/1", "/alerts", "/reports", "/export/scan/1.html", "/reports/file/x",
                     "/export/security/2026-10.html", "/export/monthly/2026-10.pdf", "/login", "/websites"]),
    st.lists(st.one_of(st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789.-_%", max_size=12), NASTY),
             min_size=1, max_size=4).map(lambda parts: "/" + "/".join(parts)))


def _quote(path: str) -> str:
    from urllib.parse import quote

    return quote(_wire(path), safe="/%.-_")


def _wire(s: str) -> str:
    """What can reach the server at all: lone surrogates cannot be encoded on the wire."""
    return s.encode("utf-8", "replace").decode("utf-8")


DASH_PW = "fuzz password 123"  # pragma: allowlist secret - test-only dashboard password


@pytest.fixture
def dash(cfg: Config, db: Database):
    from sentinel.dashboard.app import create_app

    auth.set_password(db, DASH_PW)
    c = TestClient(create_app(cfg, db), base_url="http://127.0.0.1", raise_server_exceptions=False)
    page = c.get("/login").text
    tok = re.search(r'name="csrf_token" value="([^"]+)"', page).group(1)
    assert c.post("/login", data={"password": DASH_PW, "csrf_token": tok, "next": "/"},
                  follow_redirects=False).status_code == 303
    return c


@FUZZ
@given(PATHS, st.dictionaries(st.sampled_from(["severity", "all", "suppressed", "test", "next", "page", "fmt"]),
                              TEXT, max_size=3))
@example("/alerts", {"severity": "' OR 1=1 --"})
@example("/reports/file/..%2f..%2fsentinel.toml", {})
@example("/export/security/../../x.html", {})
def test_dashboard_get_never_500(dash, path, params):
    r = dash.get("http://127.0.0.1" + _quote(path), params={k: _wire(v) for k, v in params.items()}, follow_redirects=False)
    assert r.status_code < 500, (path, params, r.status_code)
    assert "<script>alert(1)</script>" not in r.text


POSTS = ["/alerts/1/ack", "/alerts/test", "/websites/add", "/websites/1/remove", "/websites/1/check", "/logout",
         "/login"]


@FUZZ
@given(st.sampled_from(POSTS), st.dictionaries(st.sampled_from(["domain", "csrf_token", "password", "next", "x"]),
                                               TEXT, max_size=4),
       st.sampled_from([None, "http://evil.example", "null", "http://127.0.0.1"]))
def test_dashboard_post_without_valid_csrf_is_refused(dash, path, form, origin):
    """No POST changes anything without the session's CSRF token, whatever else is sent."""
    headers = {"Origin": origin} if origin else {}
    form = {k: _wire(v) for k, v in form.items() if k != "csrf_token"} | {"csrf_token": "forged"}
    r = dash.post(path, data=form, headers=headers, follow_redirects=False)
    assert r.status_code in (400, 401, 403, 429) or (path == "/login" and r.status_code < 500), (path, r.status_code)


@FUZZ
@given(st.sampled_from(["127.0.0.1", "localhost", "evil.example", "127.0.0.1.evil.example", "127.0.0.1:8080",
                        "[::1]", "", "127.0.0.1\r\nX: y", "ⅼocalhost"]))
def test_dashboard_host_header(dash, host):
    try:
        r = dash.get("/", headers={"Host": host}, follow_redirects=False)
    except Exception:  # noqa: BLE001 - the HTTP client itself refuses some of these
        return
    assert r.status_code < 500


@pytest.fixture
def fleet_client(cfg: Config):
    db = FS.fleet_db(cfg)
    app = FS.create_fleet_app(cfg, db, engine=None, secret_for=secret_for)
    return TestClient(app, base_url="http://127.0.0.1", raise_server_exceptions=False)


@FUZZ
@given(st.binary(max_size=600), st.dictionaries(st.sampled_from(["content-type", F.CLIENT_HEADER, F.SIG_HEADER,
                                                                  "content-length"]),
                                                 st.text(alphabet=st.characters(min_codepoint=32, max_codepoint=126),
                                                         max_size=80), max_size=4))
def test_fleet_checkin_endpoint_never_500(fleet_client, body, headers):
    try:
        r = fleet_client.post("/api/checkin", content=body, headers=headers)
    except Exception:  # noqa: BLE001 - h11 refuses an inconsistent content-length before sending
        return
    assert r.status_code < 500 and r.status_code != 200


@FUZZ
@given(JSONISH)
@example({"open_alerts": {"count": float("nan")}})
def test_fleet_signed_checkin_never_500(fleet_client, payload):
    """A correctly signed check-in with any payload is stored sanitised or refused, never a 500."""
    msg = {"v": F.PROTOCOL, "client_id": CID, "machine": "pc", "ts": int(time.time()),
           "nonce": os.urandom(18).hex(), "payload": payload}
    try:
        body, headers = signed(msg)
    except (ValueError, OverflowError):
        return
    r = fleet_client.post("/api/checkin", content=body, headers={**headers, "content-type": "application/json"})
    assert r.status_code < 500, r.text


# ---- report rendering -------------------------------------------------------------------------------
@FUZZ
@given(TEXT, TEXT, st.lists(TEXT, max_size=3))
def test_security_report_escapes_everything(cfg, client, host, items):
    data = R.sample_data(cfg, "2026-10", client=client or "x")
    data.host = host
    data.problems = items
    data.actions = items
    data.quarantined = [[x, x, x, x, x] for x in items]
    data.canary = [[x, x, x, x, x] for x in items]
    data.machines = items
    html = R.render_html(cfg, data)
    for s in [client, host, *items]:
        if "<" in s and len(s) > 3:
            assert s not in html
    assert "<script>alert(1)</script>" not in html


@FUZZ
@given(TEXT, st.lists(st.lists(TEXT, min_size=2, max_size=2), max_size=4))
def test_export_report_escapes_and_pdf_builds(title, rows):
    # report rows come from the database, which never holds lone surrogates (see db_text)
    title, rows = _wire(title), [[_wire(c) for c in r] for r in rows]
    rep = DR.Report(title=title or "t", subtitle=title, summary=[(title, title)],
                    sections=[DR.Section(title, ["a", "b"], rows, note=title)])
    html = DR.render_html(rep)
    assert "<script>alert(1)</script>" not in html
    assert DR.render_pdf(rep, watermark=title[:20]).startswith(b"%PDF")


# ---- pinned regressions -------------------------------------------------------------------------------
@pytest.mark.skipif(not __import__("sys").platform.startswith("linux"),
                    reason="only Linux file systems accept names that are not UTF-8")
def test_non_utf8_file_name_does_not_stop_the_scan(cfg, db, tmp_path, monkeypatch):
    """Found by fuzzing: one file whose name was not valid UTF-8 made sqlite3 raise and stopped
    the whole scan, so a planted file could blind every later file. Now the scan goes on, the
    threat is quarantined, and restore puts it back under its exact original bytes."""
    from cryptography.fernet import Fernet

    from sentinel.core import run_scan
    from sentinel.quarantine.vault import QuarantineVault

    monkeypatch.setenv("GLEYDE_QUARANTINE_KEY", Fernet.generate_key().decode())
    root = os.fsencode(tmp_path / "share")
    os.makedirs(root + b"/sub\xff")
    bad = root + b"/sub\xff/eicar\xfe.com"
    with open(bad, "wb") as fh:
        fh.write(checks.EICAR)
    with open(root + b"/after\xff.txt", "wb") as fh:
        fh.write(b"harmless")
    with open(root + b"/zz-eicar.com", "wb") as fh:
        fh.write(checks.EICAR)
    run_scan(cfg, db, Path(os.fsdecode(root)))
    rows = db.query("SELECT path FROM scan_results")
    assert len(rows) == 3 and any("\\xfe" in r["path"] for r in rows)
    q = db.query("SELECT id, original_path_raw FROM quarantine ORDER BY id")
    assert len(q) == 2 and bytes.fromhex([r for r in q if r["original_path_raw"]][0]["original_path_raw"]) == bad
    with open(bad, "rb") as fh:
        assert fh.read() != checks.EICAR  # placeholder
    qid = [r for r in q if r["original_path_raw"]][0]["id"]
    QuarantineVault(cfg, db).restore(qid)  # placeholder recognised under the exact bytes name
    with open(bad, "rb") as fh:
        assert fh.read() == checks.EICAR


def test_no_invisible_or_bidi_characters_in_source():
    """Trojan-source guard (bandit B613 found one): no bidi controls, zero-width or line-separator
    characters anywhere in the code, tests, templates or packaging. Tests write them as escapes."""
    root = Path(__file__).resolve().parent.parent
    bad = re.compile("[\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff]")
    hits = []
    for p in root.rglob("*"):
        if p.suffix in (".py", ".html", ".toml", ".md", ".yml", ".ps1", ".sh", ".spec", ".json") and ".git" not in p.parts:
            for n, line in enumerate(p.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                if bad.search(line):
                    hits.append(f"{p.relative_to(root)}:{n}")
    assert not hits, hits
