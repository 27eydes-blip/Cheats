"""Phase 3D item 2: script signals must sit together to count together.

Found on real clean systems in CI: a 386 KB Azure PowerShell module (Az.StackHCI) downloads an agent in one
function and registers a scheduled task 15 KB away, and 1 MB JavaScript bundles mention cmd.exe and
fromCharCode in unrelated modules. Droppers keep those steps within a few lines. The fixtures below are
synthetic text built at run time; nothing is executed.
"""

from __future__ import annotations

from sentinel.scanner import behavior as B
from sentinel.scanner import checks as K

DL = "Invoke-" + "WebRequest -Uri $u -OutFile $f\n"
RUN = "Start-" + "Process $f -Wait\n"
PERSIST = "Register-" + "ScheduledTask -TaskName t -Action $a\n"
FILLER = "# ordinary module code: parameters, validation and logging\n"


def pad(n: int) -> str:
    return FILLER * (n // len(FILLER) + 1)


def kinds(text: str, name: str = "m.ps1") -> list[str]:
    return [f.check for f in B.analyse(name, text.encode())]


def test_download_and_run_together_is_a_behaviour():
    assert "behavior:download_execute" in kinds(DL + RUN)


def test_download_and_run_far_apart_is_not():
    assert "behavior:download_execute" not in kinds(DL + pad(10_000) + RUN)


def test_padding_inside_the_window_does_not_hide_a_dropper():
    assert "behavior:download_execute" in kinds(DL + pad(1500) + RUN)


def test_two_behaviours_together_are_decisive():
    f = B.analyse("m.ps1", (DL + RUN + PERSIST).encode())
    assert len(K.independent_signals(f)) == 2
    assert K.gate_score(f, 70)[0] >= 70


def test_two_behaviours_in_unrelated_functions_are_one_signal():
    f = B.analyse("m.ps1", (DL + RUN + pad(20_000) + PERSIST).encode())
    assert {x.check for x in f} == {"behavior:download_execute", "behavior:persistence"}
    assert len(K.independent_signals(f)) == 1
    assert K.gate_score(f, 70) [0] == 69  # still flagged for review, not quarantined


def test_findings_without_offsets_keep_the_old_rule():
    """Cached results from before this change, and archive members, carry no offsets."""
    f = [K.Finding("behavior:a", 35, "a", K.BEHAVIOR, info={"behavior": "a"}),
         K.Finding("behavior:b", 35, "b", K.BEHAVIOR, info={"behavior": "b"})]
    assert len(K.independent_signals(f)) == 2


def test_yara_combines_with_a_behaviour_anywhere():
    f = B.analyse("m.ps1", (pad(20_000) + DL + RUN).encode())
    f.append(K.Finding("yara:x", 40, "x", K.CONTENT, info={"tier": "suspicious"}))
    assert len(K.independent_signals(f)) == 2


def test_dropper_markers_count_only_when_clustered():
    shell, fcc = "WScript" + ".Shell", "fromChar" + "Code"
    near = f"var s = new ActiveXObject('{shell}'); s.Run('cmd' + '.exe'); String.{fcc}(1);".encode()
    assert len(K.dropper_marker_cluster(near.lower())) >= 3
    far = (f"x = '{shell}';" + " " * 20_000 + f"y = String.{fcc}(1);").encode()
    assert len(K.dropper_marker_cluster(far.lower())) == 1
    assert K.dropper_marker_cluster(b"nothing here") == []
