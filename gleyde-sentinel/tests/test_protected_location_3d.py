"""Phase 3D item 2: in admin-only install folders weak heuristics flag for review but do not quarantine.

From the real clean Windows run: Windows screensavers in System32 (.scr + entropy), PE icon files in the
Windows Installer cache (disguised type + recent change), Microsoft AJAX libraries and Visual Studio wizard
scripts (dropper words + recent change), the built-in PowerShell management module manifest (.psd1).
"""

from __future__ import annotations

import os
import sys

import pytest

from sentinel.scanner import behavior as B
from sentinel.scanner import checks as K
from sentinel.scanner.engine import FileResult

SCR = K.Finding("scr", 50, "Windows screensaver (.scr) is a PE executable", K.NAME)
ENTROPY = K.Finding("high_entropy", 25, "high entropy", K.CONTENT)
RECENT = K.Finding("recent_executable", 20, "modified recently", K.RECENCY)
YARA = K.Finding("yara:x", 80, "x", K.CONTENT, info={"tier": "high", "rule": "x"})
BEH = K.Finding("behavior:download_execute", 35, "b", K.BEHAVIOR, info={"behavior": "download_execute"})
EICAR = K.Finding("eicar", 100, "EICAR", K.DECISIVE)


@pytest.mark.parametrize("path,expected", [
    (r"C:\Windows\System32\PhotoScreensaver.scr", True),
    (r"C:\Windows\Installer\{6FF12BB3}\WixSetupIcons.ico", True),
    (r"C:\Program Files\Microsoft Visual Studio\x\MicrosoftAjax.js", True),
    (r"C:\Program Files (x86)\Vendor\tool.exe", True),
    (r"C:\Windows\Temp\x.scr", False),
    (r"C:\Windows\System32\Tasks\evil.exe", False),
    (r"C:\Windows\System32\spool\drivers\color\x.exe", False),
    (r"C:\Users\pat\Downloads\invoice.scr", False),
    (r"C:\ProgramData\x.exe", False),
])
def test_windows_protected_paths(monkeypatch, path, expected):
    for var in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"):
        monkeypatch.delenv(var, raising=False)
    assert K.protected_location(path, "win32") is expected


@pytest.mark.skipif(sys.platform.startswith("win"), reason="POSIX ownership rule")
def test_posix_needs_a_system_root_and_root_ownership(tmp_path):
    assert K.protected_location(str(tmp_path / "x"), "linux") is False  # not under a system root
    assert K.protected_location("/usr/no/such/file", "linux") is False  # unreadable: not protected
    ls = "/bin/sh" if os.path.exists("/bin/sh") else None
    if ls and os.stat(ls).st_uid == 0 and not os.stat(ls).st_mode & 0o022:
        assert K.protected_location(os.path.realpath(ls), "linux") is True


def test_weak_signals_review_but_do_not_quarantine_when_protected():
    for found in ([SCR, ENTROPY], [ENTROPY, RECENT, K.Finding("dropper_markers", 60, "m", K.CONTENT)],
                  [BEH, K.Finding("dropper_markers", 40, "m", K.CONTENT)]):
        assert K.gate_score(found, 70)[0] >= 70  # anywhere else: quarantined, as before
        score, cap = K.gate_score(found, 70, protected=True)
        assert score == 69 and "install folder" in cap


def test_strong_evidence_still_quarantines_when_protected():
    two = [BEH, YARA]
    assert K.gate_score(two, 70, protected=True)[0] >= 70
    assert K.gate_score([EICAR], 70, protected=True)[0] == 100


def test_fileresult_uses_the_location(monkeypatch):
    r = FileResult("/somewhere/x.scr", "0" * 64, 1, findings=[SCR, ENTROPY], threshold=70)
    monkeypatch.setattr(K, "protected_location", lambda p, platform=None: False)
    assert r.score == 75
    monkeypatch.setattr(K, "protected_location", lambda p, platform=None: True)
    assert r.score == 69 and any("install folder" in x for x in r.reasons)


def test_psd1_data_files_are_not_analysed_as_scripts():
    manifest = ("@{ CmdletsToExport = @('New-" + "Service', 'Clear-" + "EventLog', 'Register-" + "ScheduledTask') }")
    assert B.analyse("Microsoft.PowerShell.Management.psd1", manifest.encode()) == []
    assert B.analyse("module.psm1", manifest.encode())  # the same text in a real script still counts
