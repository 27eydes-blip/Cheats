"""Dashboard authentication: sign-in, lockout, session timeout, roles, fail-closed config,
and no page rendering any data before sign-in. Each guarantee has a deliberate breakage below
that the same check must catch.
"""

from __future__ import annotations

import argparse
import os
import sqlite3
import stat
from dataclasses import replace
from pathlib import Path

import pandas as pd
import pytest

import src.auth.actions as A
import src.auth.config as C
import src.auth.session as SS
import src.auth.store as S
import src.dashboard.common as common
from src.auth import cli
from src.auth.config import AuthConfigError, load_auth_config
from src.auth.session import NotAuthorized, start
from src.config import PROJECT_ROOT
from src.logging_utils.audit_log import AuditLog
from src.paper.store import PaperStore
from tests.dashboard_auth import PW, setup_users, sign_in, store

VIEWS = sorted(p.name[:-3] for p in (PROJECT_ROOT / "src" / "dashboard" / "views").glob("*.py"))
APP = PROJECT_ROOT / "src" / "dashboard" / "app.py"
CANARY = "CANARY-7f3e-AUDIT-ROW"


@pytest.fixture
def users(tmp_path, monkeypatch):
    return setup_users(tmp_path, monkeypatch)


def events(audit: AuditLog) -> list[str]:
    return audit.table("control_events")["event"].tolist()


class Clock:
    def __init__(self, monkeypatch, t: float = 1_800_000_000.0):
        self.t = t
        monkeypatch.setattr(S, "clock", lambda: self.t)

    def advance(self, seconds: float) -> None:
        self.t += seconds


# ===================================================================== missing / invalid config
def config_violations(tmp_path: Path, monkeypatch) -> list[str]:
    """Every broken configuration must be refused. Returns the ones that were accepted."""
    accepted = []
    good = setup_users(tmp_path / "good", monkeypatch)

    def bad(label, env_db=None, extra=None, prep=None):
        p = tmp_path / label
        p.mkdir(parents=True, exist_ok=True)
        if prep:
            prep(p)
        env = {} if env_db is None else {"ONYX_AUTH_DB": env_db}
        env.update(extra or {})
        try:
            load_auth_config(env)
            accepted.append(label)
        except AuthConfigError:
            pass

    bad("unset")
    bad("empty", "")
    bad("relative", "auth.sqlite")
    bad("inside_repo", str(PROJECT_ROOT / "metadata" / "auth.sqlite"))
    bad("missing_file", str(tmp_path / "missing_file" / "none.sqlite"))
    bad("not_a_number", str(good), {"ONYX_SESSION_TIMEOUT_MINUTES": "soon"})
    bad("zero_failures", str(good), {"ONYX_LOGIN_MAX_FAILURES": "0"})
    bad("huge_lockout", str(good), {"ONYX_LOGIN_LOCKOUT_MINUTES": "100000"})

    def copy_db(p, chmod=0o600, sql=None):
        q = p / "auth.sqlite"
        q.write_bytes(good.read_bytes())
        os.chmod(q, chmod)
        if sql:
            con = sqlite3.connect(q)
            con.execute(sql)
            con.commit()
            con.close()
        return q

    for label, kw in {"world_readable": dict(chmod=0o644), "group_writable": dict(chmod=0o620),
                      "plaintext_password": dict(sql="UPDATE users SET password_hash = 'hunter2hunter2'"),
                      "md5_hash": dict(sql="UPDATE users SET password_hash = '5f4dcc3b5aa765d61d8327deb882cf99'"),
                      "no_active_user": dict(sql="UPDATE users SET disabled = 1")}.items():
        bad(label, str(tmp_path / label / "auth.sqlite"), prep=lambda p, kw=kw: copy_db(p, **kw))
    bad("not_sqlite", str(tmp_path / "not_sqlite" / "auth.sqlite"),
        prep=lambda p: (p.joinpath("auth.sqlite").write_text("not a database"), os.chmod(p / "auth.sqlite", 0o600)))
    bad("no_users_table", str(tmp_path / "no_users_table" / "auth.sqlite"),
        prep=lambda p: (sqlite3.connect(p / "auth.sqlite").close(), os.chmod(p / "auth.sqlite", 0o600)))
    load_auth_config({"ONYX_AUTH_DB": str(good)})          # the good one is accepted
    return accepted


def test_missing_or_invalid_config_is_refused(tmp_path, monkeypatch):
    assert config_violations(tmp_path, monkeypatch) == []


def test_breakage_config_that_falls_back_instead_of_failing_is_caught(tmp_path, monkeypatch):
    real = C.validate_db

    def lenient(p):
        try:
            real(p)
        except AuthConfigError:
            pass                                       # "just start without users"
    monkeypatch.setattr(C, "validate_db", lenient)
    assert len(config_violations(tmp_path, monkeypatch)) >= 5


@pytest.mark.parametrize("target", ["app"] + VIEWS)
def test_dashboard_refuses_to_start_without_config(target, monkeypatch, tmp_path):
    from streamlit.testing.v1 import AppTest
    monkeypatch.delenv("ONYX_AUTH_DB", raising=False)
    path = APP if target == "app" else PROJECT_ROOT / "src" / "dashboard" / "views" / f"{target}.py"
    at = AppTest.from_file(str(path), default_timeout=120).run()
    assert not at.exception
    assert any("refused to start" in e.value for e in at.error)
    assert not at.text_input and not at.dataframe and not at.metric          # no sign-in form, no data


def test_serve_refuses_to_start_without_config(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("ONYX_AUTH_DB", str(tmp_path / "nothing.sqlite"))
    monkeypatch.setattr(cli, "load_env_file", lambda: None)
    called = []
    rc = cli.cmd_serve(argparse.Namespace(port=8501, address="127.0.0.1"), run=lambda c: called.append(c) or 0)
    assert rc == 2 and called == [] and "refused to start" in capsys.readouterr().err


def test_serve_binds_localhost_by_default_and_warns_otherwise(users, monkeypatch, capsys):
    from main import build_parser
    monkeypatch.setattr(cli, "load_env_file", lambda: None)
    args = build_parser().parse_args(["serve"])
    assert args.address == "127.0.0.1"
    called = []
    assert cli.cmd_serve(args, run=lambda c: called.append(c) or 0) == 0
    cmd = called[0]
    assert cmd[cmd.index("--server.address") + 1] == "127.0.0.1"
    assert "WARNING" not in capsys.readouterr().err
    cli.cmd_serve(build_parser().parse_args(["serve", "--address", "0.0.0.0"]), run=lambda c: 0)
    assert "reverse proxy" in capsys.readouterr().err
    toml = (PROJECT_ROOT / ".streamlit" / "config.toml").read_text()
    assert 'address = "127.0.0.1"' in toml


# ===================================================================== passwords and sign-in
def test_passwords_are_salted_argon2_hashes_never_plain(users):
    con = sqlite3.connect(users)
    hashes = [h for (h,) in con.execute("SELECT password_hash FROM users")]
    assert len(set(hashes)) == len(hashes)                 # same password, different salts
    assert all(h.startswith("$argon2id$") and PW not in h for h in hashes)
    assert PW.encode() not in users.read_bytes()
    assert stat.S_IMODE(users.stat().st_mode) == 0o600 and stat.S_IMODE(users.parent.stat().st_mode) == 0o700


def test_cli_never_takes_a_password_argument(users, monkeypatch, capsys):
    from main import build_parser
    with pytest.raises(SystemExit):
        build_parser().parse_args(["users", "add", "x", "--role", "viewer", "--password", "abcdefghijklmn"])
    capsys.readouterr()
    import io
    monkeypatch.setattr("sys.stdin", io.StringIO("a brand new password\n"))
    monkeypatch.setenv("ONYX_AUDIT_DB", str(users.parent / "audit.sqlite"))
    monkeypatch.setattr(cli, "load_env_file", lambda: None)
    assert cli.cmd_users(build_parser().parse_args(["users", "reset-password", "viewer", "--password-stdin"])) == 0
    assert store().authenticate("viewer", "a brand new password").ok
    log = AuditLog(users.parent / "audit.sqlite", track_run=False).table("control_events")
    assert log["event"].tolist() == ["auth_password_reset", "auth_login_success"] or "auth_password_reset" in set(log.event)
    assert not log.astype(str).apply(lambda c: c.str.contains("a brand new password")).any().any()


def wrong_password_violations() -> list[str]:
    s = store()
    out = []
    for user, pw in (("op", "wrong password!"), ("op", ""), ("op", PW + " "), ("nobody", PW), ("OP", PW)):
        if s.authenticate(user, pw).ok:
            out.append(f"{user}/{pw!r} accepted")
    if not s.authenticate("op", PW).ok:
        out.append("right password refused")
    ev = events(s.audit)
    if ev.count("auth_login_failed") != 5 or ev.count("auth_login_success") != 1:
        out.append(f"audit events wrong: {ev}")
    return out


def test_wrong_password_is_refused_and_logged(users):
    assert wrong_password_violations() == []


def test_breakage_password_check_that_accepts_anything_is_caught(users, monkeypatch):
    class AcceptAll:
        def __getattr__(self, n):
            return getattr(S.PasswordHasher(), n)

        def verify(self, h, p):
            return True
    monkeypatch.setattr(S, "_PH", AcceptAll())
    assert wrong_password_violations()


def test_wrong_password_on_the_page_shows_no_data(users, monkeypatch, tmp_path):
    from streamlit.testing.v1 import AppTest
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    at = AppTest.from_file(str(PROJECT_ROOT / "src/dashboard/views/risk_status.py"), default_timeout=120).run()
    at = sign_in(at, "op", "not the password")
    assert any("Wrong username or password" in e.value for e in at.error)
    assert not at.dataframe and not at.metric
    at = sign_in(at, "op", PW)
    assert at.metric and not at.error


# ===================================================================== lockout
def lockout_violations(clock: Clock) -> list[str]:
    out = []
    s = store()
    for _ in range(4):
        s.authenticate("op", "nope nope nope")
    if not s.authenticate("op", PW).ok:
        out.append("locked too early (4 failures)")
    for _ in range(5):
        s.authenticate("op", "nope nope nope")
    if s.authenticate("op", PW).ok:
        out.append("correct password accepted while locked")
    s.close()
    s2 = store()                                               # restart: a fresh process, same files
    r = s2.authenticate("op", PW)
    if r.ok or r.reason != "locked":
        out.append("lockout lost on restart")
    for _ in range(5):
        s2.authenticate("ghost", "x")                          # unknown names lock out the same way
    if s2.authenticate("ghost", "x").reason != "locked":
        out.append("unknown username never locks (enumeration)")
    clock.advance(15 * 60 + 1)
    if not s2.authenticate("op", PW).ok:
        out.append("still locked after the lockout period")
    ev = events(s2.audit) + events(s.audit)
    for e in ("auth_lockout", "auth_login_refused_locked", "auth_login_failed", "auth_login_success"):
        if e not in ev:
            out.append(f"{e} not logged")
    return out


def test_lockout_after_failures_persists_across_restarts(users, monkeypatch):
    assert lockout_violations(Clock(monkeypatch)) == []


def test_breakage_lockout_kept_in_memory_only_is_caught(users, monkeypatch):
    monkeypatch.setattr(S, "SCHEMA", S.SCHEMA.replace("CREATE TABLE IF NOT EXISTS login_failures",
                                                      "CREATE TEMP TABLE IF NOT EXISTS login_failures"))
    assert "lockout lost on restart" in lockout_violations(Clock(monkeypatch))


def test_locked_user_sees_lock_message_and_no_data(tmp_path, monkeypatch):
    from streamlit.testing.v1 import AppTest
    setup_users(tmp_path, monkeypatch, ONYX_LOGIN_MAX_FAILURES="2")
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    at = AppTest.from_file(str(PROJECT_ROOT / "src/dashboard/views/risk_status.py"), default_timeout=120).run()
    at = sign_in(at, "op", "bad one")
    at = sign_in(at, "op", "bad two")
    at = sign_in(at, "op", PW)
    assert any("locked" in e.value for e in at.error) and not at.metric
    ev = events(AuditLog(tmp_path / "audit.sqlite", track_run=False))
    assert ev.count("auth_login_failed") == 2 and "auth_lockout" in ev and "auth_login_refused_locked" in ev


def test_cli_unlock_clears_a_lockout(users, monkeypatch):
    s = store()
    for _ in range(5):
        s.authenticate("op", "nope")
    s.unlock("op", "cli:test")
    assert s.authenticate("op", PW).ok and "auth_unlocked" in events(s.audit)


# ===================================================================== session timeout and logout
def expiry_violations(clock: Clock) -> list[str]:
    out = []
    s = store()
    sess = start("op", "operator")
    clock.advance(14 * 60)
    live, why = SS.check(s, sess)
    if live is None:
        out.append(f"active session ended early ({why})")
    clock.advance(15 * 60 + 1)
    gone, why = SS.check(s, live)
    if gone is not None or why != "expired":
        out.append("idle session still valid")
    try:
        A.set_kill_switch(s, live, PaperStore(":memory:", s.audit, 1e5), True, "after timeout")
        out.append("expired session could press the kill switch")
    except NotAuthorized:
        pass
    if "auth_session_expired" not in events(s.audit):
        out.append("expiry not logged")
    return out


def test_session_expires_after_inactivity(users, monkeypatch):
    assert expiry_violations(Clock(monkeypatch)) == []


def test_breakage_session_without_timeout_is_caught(users, monkeypatch):
    real = SS.check
    monkeypatch.setattr(SS, "check", lambda auth, sess: real(auth, replace(sess, last_seen=S.clock()) if sess else sess))
    assert expiry_violations(Clock(monkeypatch))


def test_expired_session_on_the_page_returns_to_sign_in(users, monkeypatch, tmp_path):
    from streamlit.testing.v1 import AppTest
    clock = Clock(monkeypatch)
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    at = sign_in(AppTest.from_file(str(PROJECT_ROOT / "src/dashboard/views/risk_status.py"), default_timeout=120).run())
    assert at.metric
    clock.advance(16 * 60)
    at.run()
    assert not at.metric and any("inactivity" in w.value for w in at.warning)
    assert at.text_input(key="auth_password")


def test_logout_button_ends_the_session_and_is_logged(users, monkeypatch, tmp_path):
    from streamlit.testing.v1 import AppTest
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    at = sign_in(AppTest.from_file(str(PROJECT_ROOT / "src/dashboard/views/risk_status.py"), default_timeout=120).run())
    at.button(key="auth_logout").click().run()
    assert not at.metric and at.text_input(key="auth_password")
    assert events(AuditLog(tmp_path / "audit.sqlite", track_run=False))[-2:] == ["auth_login_success", "auth_logout"]


def test_disabled_user_is_signed_out_at_the_next_page_load(users, monkeypatch):
    s = store()
    sess = start("op", "operator")
    s.set_disabled("op", True, "cli:test")
    assert SS.check(s, sess) == (None, "revoked") and not s.authenticate("op", PW).ok


# ===================================================================== roles: server-side checks
def _paper(tmp_path, audit, pending: bool = True):
    p = PaperStore(tmp_path / "paper.sqlite", audit, 1e5)
    oid = p.add_order(decision_date="2026-12-02", ticker="GOOG", side="BUY", quantity=1, reference_price=100.0,
                      source="signal", system="combined", mode="human_approval",
                      status="awaiting_approval" if pending else "queued", reason="test")
    return p, oid


def role_violations(tmp_path) -> list[str]:
    out = []
    s = store()
    paper, oid = _paper(tmp_path, s.audit)
    viewer = start("viewer", "viewer")
    stale = start("op", "operator")                      # signed in as operator ...
    attempts = [("viewer kill switch", lambda: A.set_kill_switch(s, viewer, paper, True, "x")),
                ("viewer approve", lambda: A.decide_order(s, viewer, paper, oid, True, "x")),
                ("viewer reject", lambda: A.decide_order(s, viewer, paper, oid, False, "x")),
                ("forged role in session", lambda: A.set_kill_switch(s, replace(viewer, role="operator"), paper,
                                                                     True, "x")),
                ("no session", lambda: A.set_kill_switch(s, None, paper, True, "x"))]
    for label, f in attempts:
        try:
            f()
            out.append(f"{label}: allowed")
        except NotAuthorized:
            pass
        except Exception as e:                           # noqa: BLE001 - it got past the check
            out.append(f"{label}: not refused by the check ({type(e).__name__}: {e})")
    s.set_role("op", "viewer", "cli:test")               # ... then demoted: the next click is refused
    try:
        A.set_kill_switch(s, stale, paper, True, "x")
        out.append("demoted operator: allowed")
    except NotAuthorized:
        pass
    if paper.kill_switch()["on"] or paper.order(oid)["status"] != "awaiting_approval":
        out.append("state changed by a refused action")
    denied = s.audit.table("control_events").query("event == 'auth_action_denied'")
    if len(denied) < 5 or "viewer" not in set(denied["actor"]):
        out.append(f"denials not logged with the user: {len(denied)}")
    return out


def test_viewer_cannot_use_operator_actions(users, tmp_path):
    assert role_violations(tmp_path) == []


def test_breakage_role_check_that_trusts_the_session_is_caught(users, tmp_path, monkeypatch):
    monkeypatch.setattr(A, "authorize", lambda auth, sess, action, role="operator": sess)
    assert role_violations(tmp_path)


def test_operator_actions_are_logged_with_the_user(users, tmp_path):
    s = store()
    paper, oid = _paper(tmp_path, s.audit)
    A.decide_order(s, start("op", "operator"), paper, oid, True, "ok")
    A.set_kill_switch(s, start("op", "operator"), paper, True, "halt")
    ce = s.audit.table("control_events")
    acts = ce[ce.event.isin(["order_approved", "kill_switch_on"])]
    assert len(acts) == 2 and set(acts.actor) == {"op"} and paper.kill_switch()["actor"] == "op"


def test_paper_page_hides_operator_buttons_from_viewers(users, monkeypatch, tmp_path):
    from streamlit.testing.v1 import AppTest
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    monkeypatch.setenv("ONYX_PAPER_DB", str(tmp_path / "paper.sqlite"))
    _paper(tmp_path, AuditLog(":memory:", track_run=False))
    page = str(PROJECT_ROOT / "src/dashboard/views/paper_trading.py")
    v = sign_in(AppTest.from_file(page, default_timeout=120).run(), "viewer")
    keys = {b.key for b in v.button}
    assert not keys & {"kill_on", "kill_off"} and not any(k and k.startswith(("approve_", "reject_")) for k in keys)
    assert any("operator role" in c.value for c in v.caption)
    o = sign_in(AppTest.from_file(page, default_timeout=120).run(), "op")
    keys = {b.key for b in o.button}
    assert "kill_on" in keys and any(k and k.startswith("approve_") for k in keys)


def test_paper_page_routes_actions_through_the_server_side_check():
    src = (PROJECT_ROOT / "src/dashboard/views/paper_trading.py").read_text()
    assert "store.set_kill_switch(" not in src and "store.decide(" not in src
    assert "actions.set_kill_switch" in src and "actions.decide_order" in src and "ONYX_ACTOR" not in src


def test_demoted_operator_click_on_the_page_is_refused(users, monkeypatch, tmp_path):
    """The button was on screen when the user was an operator; the role is re-checked at the click."""
    from streamlit.testing.v1 import AppTest
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    monkeypatch.setenv("ONYX_PAPER_DB", str(tmp_path / "paper.sqlite"))
    at = sign_in(AppTest.from_file(str(PROJECT_ROOT / "src/dashboard/views/paper_trading.py"),
                                   default_timeout=120).run(), "op")
    at.text_input(key="kill_reason").input("halt")
    store().set_role("op", "viewer", "cli:test")
    at.button(key="kill_on").click().run()
    assert not PaperStore(tmp_path / "paper.sqlite", AuditLog(":memory:"), 1e5).kill_switch()["on"]


# ===================================================================== no data before sign-in
def _canary_outputs(tmp_path: Path, monkeypatch) -> None:
    """Point every page at outputs that contain a recognisable marker."""
    audit = AuditLog(tmp_path / "audit.sqlite", run_id="paper_canary", track_run=False)
    audit.log_control(event="canary", actor=CANARY, values={"x": CANARY}, message=CANARY)
    PaperStore(tmp_path / "paper.sqlite", audit, 1e5)
    monkeypatch.setenv("ONYX_AUDIT_DB", str(tmp_path / "audit.sqlite"))
    monkeypatch.setenv("ONYX_PAPER_DB", str(tmp_path / "paper.sqlite"))


ALLOWED_BEFORE_SIGN_IN = ("<style>", "ONYX MERIDIAN", "Precision Beyond Prediction", "Research and simulation tool only",
                          "Sign in")


def unauthenticated_render_violations(tmp_path: Path, monkeypatch) -> list[str]:
    """Open every page (and the app) without signing in. Nothing may be read or shown but the
    brand, the disclaimer and the sign-in form."""
    from streamlit.testing.v1 import AppTest
    _canary_outputs(tmp_path, monkeypatch)
    reads: list[str] = []
    for cls, names in ((AuditLog, ("table", "recent", "count", "group_counts")),
                       (PaperStore, ("account", "orders", "positions", "kill_switch", "pending_approvals", "sessions")),
                       (common.Ctx, ("json",))):
        for n in names:
            real = getattr(cls, n)
            monkeypatch.setattr(cls, n, lambda *a, _r=real, _n=f"{cls.__name__}.{n}", **k: (reads.append(_n), _r(*a, **k))[1])
    real_parquet = pd.read_parquet
    monkeypatch.setattr(pd, "read_parquet", lambda *a, **k: (reads.append("read_parquet"), real_parquet(*a, **k))[1])
    out = []
    for target in ["app"] + VIEWS:
        reads.clear()
        path = APP if target == "app" else PROJECT_ROOT / "src" / "dashboard" / "views" / f"{target}.py"
        at = AppTest.from_file(str(path), default_timeout=240).run()
        shown = ([m.value for m in at.markdown] + [c.value for c in at.caption] + [t.value for t in at.title]
                 + [h.value for h in at.header] + [s.value for s in at.subheader] + [i.value for i in at.info]
                 + [w.value for w in at.warning] + [e.value for e in at.error] + [x.value for x in at.text])
        data = len(at.dataframe) + len(at.metric) + len(at.table) + len(at.json) + len(at.selectbox)
        if at.exception:
            out.append(f"{target}: exception {at.exception}")
        if data:
            out.append(f"{target}: {data} data element(s) shown")
        extra = [s for s in shown if not any(a in s for a in ALLOWED_BEFORE_SIGN_IN)]
        if extra or any(CANARY in s for s in shown):
            out.append(f"{target}: shows {extra[:3]}")
        if reads:
            out.append(f"{target}: read {sorted(set(reads))}")
        if not any(t.key == "auth_password" for t in at.text_input):
            out.append(f"{target}: no sign-in form")
    return out


def test_no_page_renders_any_data_without_sign_in(users, monkeypatch, tmp_path):
    assert unauthenticated_render_violations(tmp_path, monkeypatch) == []


def test_breakage_page_gate_bypassed_is_caught(users, monkeypatch, tmp_path):
    fake = lambda audit_db: (start("intruder", "operator"), store())  # noqa: E731
    monkeypatch.setattr(common, "require_login", fake)
    v = unauthenticated_render_violations(tmp_path, monkeypatch)
    assert len([x for x in v if "data element" in x or "read" in x]) >= len(VIEWS)


def test_signed_in_pages_do_show_their_data(users, monkeypatch, tmp_path):
    """The gate is not simply blocking everything: after sign-in the audit page shows the log."""
    from streamlit.testing.v1 import AppTest
    _canary_outputs(tmp_path, monkeypatch)
    at = sign_in(AppTest.from_file(str(PROJECT_ROOT / "src/dashboard/views/audit_log.py"), default_timeout=120).run(),
                 "viewer")
    assert at.dataframe and any(CANARY in df.value.astype(str).to_string() for df in at.dataframe)
