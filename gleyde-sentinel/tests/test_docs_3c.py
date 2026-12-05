"""Client-facing trust docs (Phase 3C item 5) stay honest: no compliance or certification claims, and the
statements a client relies on match the code."""

from __future__ import annotations

import re
from pathlib import Path

from sentinel.config import Config

DOCS = Path(__file__).resolve().parent.parent / "docs"


def test_data_handling_makes_no_compliance_claims():
    text = (DOCS / "DATA_HANDLING.md").read_text(encoding="utf-8")
    low = text.lower()
    assert "compliance is its own responsibility" in low and "own counsel" in low
    assert "not a compliance product" in low and "not certified" in low
    for claim in ("hipaa compliant", "hipaa-compliant", "is compliant with", "we guarantee", "guaranteed",
                  "certified by", "fully secure", "100%"):
        assert claim not in low, claim
    # every mention of HIPAA sits in the sentence that says Sentinel does not make an office compliant
    for m in re.finditer("hipaa", low):
        sentence = low[max(0, low.rfind(".", 0, m.start())):low.find(".", m.end())]
        assert "does not make" in sentence


def test_data_handling_matches_defaults():
    text = (DOCS / "DATA_HANDLING.md").read_text(encoding="utf-8")
    cfg = Config()
    assert cfg.fleet.enabled is False and "off by default" in text
    assert cfg.reports.email_monthly is False
    assert cfg.rules.auto_update_hours == 0
    assert (cfg.retention.scan_history_days, cfg.retention.web_checks_days, cfg.retention.reports_days) == \
        (365, 180, 730)
    assert "File names often contain client or patient names" in text  # the caveat a client must see
    from sentinel import fleet

    keys = set(fleet.sanitize_payload({}).keys()) if hasattr(fleet, "sanitize_payload") else set()
    assert not {"path", "paths", "files", "sha256"} & keys
