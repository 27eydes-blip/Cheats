"""Phase 3D item 5: the audit chain is verified a page at a time, so a long log costs flat memory.

The soak showed RSS and time per round rising with the audit log's length: every fleet check-in and every
health check loaded the WHOLE log into memory to verify it. The tamper tests of Phase 3C are re-run here
with a page of 2 rows, so every kind of tampering is also caught across page boundaries."""

from __future__ import annotations

import tracemalloc

import pytest

from sentinel import audit
from sentinel.db import Database
from tests.test_audit_auth_3c import (  # noqa: F401 - re-run with tiny pages
    filled,
    test_chain_verifies_and_records_events,
    test_missing_key_reported,
    test_tamper_delete_detected,
    test_tamper_edit_detected,
    test_tamper_edit_with_recomputed_plain_hash_detected,
    test_tamper_head_anchor_edit_detected,
    test_tamper_reorder_detected,
    test_tamper_truncate_detected,
    test_tamper_wipe_and_anchor_removal_detected,
)


@pytest.fixture(autouse=True)
def tiny_pages(monkeypatch):
    monkeypatch.setattr(audit, "VERIFY_PAGE", 2)


def test_pages_cover_every_entry_once(db: Database):
    filled(db, 7)
    ids = [r["id"] for page in audit._pages(db) for r in page]
    assert ids == list(range(1, 8))
    v = audit.verify(db)
    assert v.ok and v.entries == 7 and v.head_id == 7


def test_entry_appended_during_verify_is_not_a_false_alarm(db: Database, monkeypatch):
    filled(db, 5)
    real = audit._pages

    def pages_with_a_write(d, page=None):
        for i, rows in enumerate(real(d, page)):
            yield rows
            if i == 0:
                audit.record(db, "alert", "system", late=True)  # a write lands mid-verification

    monkeypatch.setattr(audit, "_pages", pages_with_a_write)
    v = audit.verify(db)
    assert v.ok, v.problems


def test_verify_memory_does_not_grow_with_the_log(db: Database, monkeypatch):
    monkeypatch.setattr(audit, "VERIFY_PAGE", 200)

    def peak_for(n: int) -> int:
        filled(db, n)
        tracemalloc.start()
        try:
            assert audit.verify(db).ok
            return tracemalloc.get_traced_memory()[1]
        finally:
            tracemalloc.stop()

    small = peak_for(400)
    large = peak_for(3600)  # the log is now 4000 entries, ten times longer
    assert large < small * 2.5, (small, large)
