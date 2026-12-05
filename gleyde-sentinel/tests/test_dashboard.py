from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sentinel.canary import CanaryWatcher, deploy
from sentinel.config import Config
from sentinel.core import run_scan
from sentinel.dashboard.app import create_app
from sentinel.intel import analyze
from sentinel.scanner.checks import EICAR_SHA256

PASSWORD = "correct horse battery staple"


def csrf_from(html: str) -> str:
    import re
    m = re.search(r'name="csrf_token" value="([^"]+)"', html)
    assert m, "no csrf token in page"
    return m.group(1)


def login(client: TestClient, cfg: Config, db, password: str = PASSWORD) -> TestClient:
    from sentinel.dashboard import auth
    if not auth.has_password(db):
        auth.set_password(db, password)
    page = client.get("/login")
    r = client.post("/login", data={"password": password, "csrf_token": csrf_from(page.text), "next": "/"},
                    follow_redirects=False)
    assert r.status_code == 303, r.text
    return client


@pytest.fixture
def client(cfg: Config, db, samples, tmp_path: Path, monkeypatch):
    monkeypatch.delenv("GLEYDE_VT_API_KEY", raising=False)
    monkeypatch.delenv("GLEYDE_ANYRUN_API_KEY", raising=False)
    root = samples["eicar.com"].parent
    # Hostile filename: must be escaped in HTML and PDF output.
    hostile = "<img src=x onerror=alert(1)>.pdf.exe"
    if os.name == "nt":  # '<' and '>' are illegal in Windows file names: same name, as a POSIX share would give it
        (root / "hostile.pdf.exe").write_text("harmless")
        run_scan(cfg, db, root)
        for table, col in (("scan_results", "path"), ("quarantine", "original_path")):
            db.execute(f"UPDATE {table} SET {col}=replace({col}, 'hostile.pdf.exe', ?)", (hostile,))
    else:
        (root / hostile).write_text("harmless")
        run_scan(cfg, db, root)
    deploy(cfg, db, tmp_path / "share")
    canary = db.active_canaries()[0]
    CanaryWatcher(cfg, db, attribute_processes=False).record(canary, canary["path"], "opened")
    analyze(cfg, db, EICAR_SHA256)
    return login(TestClient(create_app(cfg, db), base_url="http://127.0.0.1"), cfg, db)


@pytest.mark.parametrize("url", ["/", "/scans", "/scans/1", "/scans/1?all=true", "/quarantine", "/canary", "/intel",
                                 "/rules", "/schedules", "/alerts", "/reports"])
def test_pages_render(client, url):
    r = client.get(url)
    assert r.status_code == 200
    assert "GLEYDE SENTINEL" in r.text
    assert "<img src=x onerror=alert(1)>" not in r.text


def test_overview_shows_counts(client):
    html = client.get("/").text
    assert "eicar.com" in html and "opened" in html


@pytest.mark.parametrize("url", ["/export/scan/1", "/export/quarantine", "/export/canary", "/export/intel/1"])
def test_exports(client, url):
    h = client.get(url + ".html")
    assert h.status_code == 200 and "Gleyde Sentinel" in h.text
    assert "<img src=x onerror=alert(1)>" not in h.text
    p = client.get(url + ".pdf")
    assert p.status_code == 200 and p.content.startswith(b"%PDF")
    assert p.headers["content-type"] == "application/pdf"


def test_missing_and_bad_format(client):
    assert client.get("/scans/999").status_code == 404
    assert client.get("/export/scan/999.pdf").status_code == 404
    assert client.get("/export/scan/1.exe").status_code == 404
