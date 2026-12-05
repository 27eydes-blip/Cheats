"""Phase 3D item 4: the audit chain head kept OFF the machine.

The chain is signed with a key on the machine, so an admin there can rewrite the whole log and re-sign it
(local `audit verify` then passes). These tests do exactly that and check that the fleet server, which stored
the head at earlier check-ins, raises a critical alert; and that an emailed anchor no longer matches."""

from __future__ import annotations

import json
import time

import pytest
from fastapi.testclient import TestClient

from sentinel import audit, audit_anchor
from sentinel import fleet as F
from sentinel import fleet_server as FS
from sentinel.config import Config
from sentinel.db import Database

CID = "anchor-dental"


class Engine:
    def __init__(self) -> None:
        self.raised = []

    def raise_alert(self, inp, result=None):
        self.raised.append(inp)
        return {}, True


@pytest.fixture
def env(cfg: Config, tmp_path, monkeypatch):
    import secrets

    secret = secrets.token_urlsafe(32)
    cfg.client.name, cfg.client.machines = "Anchor Dental", ["RECEPTION-1"]
    cfg.fleet.enabled, cfg.fleet.client_id, cfg.fleet.url = True, CID, "https://fleet.example.invalid/api/checkin"
    cfg.ensure_dirs()
    monkeypatch.setenv(F.ENV_SECRET, secret)
    scfg = Config(data_dir=tmp_path / "server")
    scfg.ensure_dirs()
    sdb = FS.fleet_db(scfg)
    engine = Engine()
    app = FS.create_fleet_app(scfg, sdb, engine=engine, secret_for=lambda c: secret if c == CID else None)
    client = TestClient(app, base_url="http://127.0.0.1")
    db = Database(cfg.db_path)

    def post(url, body, headers, timeout):
        r = client.post(FS.CHECKIN_PATH, content=body, headers=headers)
        return r.status_code, r.text

    def checkin():
        res = F.checkin(cfg, db, post=post)
        assert res.ok, res.message
        return [a for a in engine.raised if a.source == "fleet_audit"]

    return cfg, db, sdb, engine, checkin, post


def grow(db, n, tag="ok"):
    for i in range(n):
        audit.record(db, "login", "alice", note=f"{tag}-{i}")


def rewrite_whole_chain(db, n, tag="forged"):
    """What an admin on the machine can do: wipe the log and its anchor file, write a fresh, validly signed one."""
    db.execute("DELETE FROM audit_log")
    head = audit.key_path(db).parent / audit.HEAD_FILE
    head.unlink(missing_ok=True)
    grow(db, n, tag)
    assert audit.verify(db).ok  # the machine alone cannot tell


def test_normal_growth_raises_nothing(env):
    cfg, db, sdb, engine, checkin, _ = env
    grow(db, 3)
    assert checkin() == []
    grow(db, 4)
    assert checkin() == []
    grow(db, 1)
    assert checkin() == []
    row = sdb.query_one("SELECT head_id, entries FROM fleet_audit_heads")
    assert row["head_id"] == audit.verify(db).head_id


def test_whole_chain_rewritten_and_longer_is_caught(env):
    cfg, db, sdb, engine, checkin, _ = env
    grow(db, 5)
    checkin()
    rewrite_whole_chain(db, 9)  # more entries than before: the head moved FORWARD, looks plausible
    [a] = checkin()
    assert a.severity == "critical" and "REWRITTEN" in a.title, a.title


def test_chain_rolled_back_is_caught(env):
    cfg, db, sdb, engine, checkin, _ = env
    grow(db, 6)
    checkin()
    rewrite_whole_chain(db, 3)
    [a] = checkin()
    assert a.severity == "critical" and "BACKWARDS" in a.title


def test_same_length_different_content_is_caught(env):
    cfg, db, sdb, engine, checkin, _ = env
    grow(db, 4)
    checkin()
    rewrite_whole_chain(db, 4)
    [a] = checkin()
    assert a.severity == "critical" and "REWRITTEN" in a.title


def test_one_rewrite_one_alert(env):
    cfg, db, sdb, engine, checkin, _ = env
    grow(db, 4)
    checkin()
    rewrite_whole_chain(db, 6)
    assert len(checkin()) == 1
    grow(db, 2)
    assert len(checkin()) == 1  # the new chain is now the reference; it grows normally


def test_lost_server_answer_is_not_a_false_alarm(env):
    cfg, db, sdb, engine, checkin, post = env
    grow(db, 3)
    checkin()
    grow(db, 2)

    def stored_but_answer_lost(url, body, headers, timeout):
        post(url, body, headers, timeout)
        raise OSError("connection reset")

    assert not F.checkin(cfg, db, post=stored_but_answer_lost).ok
    grow(db, 2)
    assert checkin() == []


def test_server_ignores_junk_marks():
    p = F.sanitize_payload({"audit": {"ok": True, "entries": 3, "head_id": 3, "head": "a" * 16,
                                      "marks": [{"id": 2, "head": "zz"}, "x", {"id": "1"}, {"id": 1, "head": "b" * 16}]}})
    assert p["audit"]["marks"] == [{"id": 2, "head": None}, {"id": 1, "head": "b" * 16}]


def test_anchor_email_and_later_check(env):
    cfg, db, *_ = env
    grow(db, 5)
    cfg.audit.anchor_to = ["owner@example.invalid"]
    r = audit_anchor.send(cfg, db)
    assert r["sent"], r
    out = (cfg.data_dir / "alerts" / "outbox.jsonl").read_text(encoding="utf-8").strip().splitlines()[-1]
    msg = json.loads(out)
    h = r["head"]
    assert h["head"] in json.dumps(msg) and str(cfg.data_dir) not in json.dumps(msg)
    assert audit_anchor.check(db, f"{h['head_id']}:{h['head']}")[0]
    # not due again for a week
    assert audit_anchor.maybe_send(cfg, db) is None
    assert audit_anchor.maybe_send(cfg, db, now=time.time() + 8 * 86400)["sent"]
    # rewrite: the emailed anchor no longer matches
    rewrite_whole_chain(db, 12)
    ok, why = audit_anchor.check(db, f"{h['head_id']}:{h['head']}")
    assert not ok and "REWRITTEN" in why


def test_anchor_off_by_default_and_cli(env, capsys):
    import argparse

    from sentinel import cli

    cfg, db, *_ = env
    assert audit_anchor.maybe_send(cfg, db) is None
    grow(db, 2)
    assert cli.cmd_audit_anchor(cfg, argparse.Namespace(send=False)) == 0
    out = capsys.readouterr().out
    h = audit.verify(db)
    assert h.head_hash in out
    assert cli.cmd_audit_verify(cfg, argparse.Namespace(json=False, anchor=f"{h.head_id}:{h.head_hash}")) == 0
    assert cli.cmd_audit_verify(cfg, argparse.Namespace(json=False, anchor=f"{h.head_id}:{'0' * 64}")) == 1
