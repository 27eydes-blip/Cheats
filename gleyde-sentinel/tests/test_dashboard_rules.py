"""Item 7: dashboard Rules page."""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from sentinel.config import Config
from sentinel.dashboard.app import create_app
from tests.test_dashboard import login

yara = pytest.importorskip("yara")

from tests.rulesrepo import make_active  # noqa: E402

EVIL = '<script>alert("x")</script>'


def client(cfg: Config, db) -> TestClient:
    return login(TestClient(create_app(cfg, db), base_url="http://127.0.0.1"), cfg, db)


def test_rules_page_without_a_ruleset(cfg: Config, db):
    r = client(cfg, db).get("/rules")
    assert r.status_code == 200
    assert "No community ruleset is active" in r.text
    assert "signature-base" in r.text and "DRL-1.1" in r.text  # licences come from the lockfile
    assert "restricted: opt-in" in r.text  # GPL / Elastic sources


def test_rules_page_shows_active_set_and_escapes(cfg: Config, db):
    act = make_active(cfg, {
        "a.yar": 'rule MAL_Page_Test { strings: $a = "GLEYDE-PAGE-TEST-ONE" condition: $a }\n'
                 'rule PUA_Page_Info { strings: $a = "GLEYDE-PAGE-TEST-TWO" condition: $a }\n'
                 'rule Noisy_Rule { strings: $a = "GLEYDE-PAGE-TEST-3" condition: $a }\n'},
        disabled=("testsrc/a.yar:Noisy_Rule",))
    (act / "disabled.json").write_text(json.dumps({"testsrc/a.yar:Noisy_Rule": {
        "source": "testsrc", "rule": "Noisy_Rule", "hits": 3, "reason": f"matched 3 clean files {EVIL}",
        "evidence": [f"/usr/lib/{EVIL}.so"]}}))
    man = json.loads((act / "manifest.json").read_text())
    man.update({"version": "v<b>1</b>", "built_at": "2026-12-04T01:00:00Z", "promoted_at": "2026-12-04T02:00:00Z",
                "fpcheck": {"version": "v1", "ran_at": "2026-12-04T01:30:00Z", "passed": True,
                            "rules_disabled": 1}, "sources": {"testsrc": {"commit": "abcdef0123456789"}}})
    (act / "manifest.json").write_text(json.dumps(man))
    (act / "fpcheck.json").write_text(json.dumps({
        "rules_tested": 3, "corpus_files": 500, "seconds": 1.5, "rules_disabled": 1, "files_with_errors": 0,
        "timeouts": 0, "per_source": {"testsrc": {"rules_tested": 3, "rules_disabled": 1, "rule_fp_rate": 0.3333,
                                                  "clean_files_hit": 3}}}))
    cfg.rules.tier_overrides = {EVIL: "informational"}
    r = client(cfg, db).get("/rules")
    assert r.status_code == 200
    html = r.text
    assert EVIL not in html and "&lt;script&gt;" in html
    assert "<b>1</b>" not in html and "v&lt;b&gt;1&lt;/b&gt;" in html
    assert "2026-12-04T01:00:00Z" in html and "2026-12-04T01:30:00Z" in html  # last sync, last FP check
    assert "testsrc/a.yar:Noisy_Rule" in html and "abcdef012345" in html
    assert "33.33%" in html
    # tier table: MAL_ -> high, PUA_ -> informational, the noisy one disabled
    row = html[html.index("<td>testsrc</td>"):]
    cells = [c.split("</td>")[0] for c in row.split("<td>")[2:6]]  # high, suspicious, info, disabled
    assert cells == ["1", "0", "1", "1"], cells


def test_rules_page_needs_login(cfg: Config, db):
    r = TestClient(create_app(cfg, db), base_url="http://127.0.0.1").get("/rules", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("/login")
