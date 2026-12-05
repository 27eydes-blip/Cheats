"""Phase 3D item 5: history pages show one page of rows, not every row ever kept (the vault only grows)."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient

from sentinel.dashboard import app as A
from sentinel.dashboard import auth
from sentinel.dashboard.app import create_app
from tests.test_audit_auth_3c import ADMIN_PW, login


def test_quarantine_and_scans_pages_are_paged(cfg, db, monkeypatch):
    monkeypatch.setattr(A, "PAGE_SIZE", 5)
    for i in range(12):
        db.execute("INSERT INTO quarantine(sha256, original_path, vault_name, size, score, reasons, original_mode,"
                   " original_mtime, original_atime, quarantined_at, status) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                   ("0" * 64, f"/share/item-{i:02d}.exe", f"v{i}", 1, 90, json.dumps(["r"]), 0o644, 0.0, 0.0,
                    "2026-12-05", "quarantined"))
        db.start_scan(f"/share/{i}")
    auth.set_password(db, ADMIN_PW)
    c = TestClient(create_app(cfg, db), base_url="http://127.0.0.1")
    assert login(c, auth.DEFAULT_USER, ADMIN_PW) in (200, 303)
    first = c.get("/quarantine").text
    assert "item-11.exe" in first and "item-07.exe" in first and "item-06.exe" not in first
    assert "Showing 5 of 12" in first and "?before=" in first
    older = c.get("/quarantine?before=" + first.split("?before=")[1].split('"')[0]).text
    assert "item-06.exe" in older and "item-11.exe" not in older
    scans = c.get("/scans").text
    assert "Showing 5 of 12" in scans
    assert c.get("/scans?before=notanumber").status_code == 422
