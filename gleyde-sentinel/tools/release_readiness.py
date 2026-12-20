"""What is still missing before a signed release? One honest list.

    python tools/release_readiness.py              # repository checks only (no network)
    python tools/release_readiness.py --github     # also lists which signing SECRET NAMES exist (values are never
                                                   # readable) and the GLEYDE_REQUIRE_SIGNING variable, via `gh api`

Each line is READY, MISSING (a human must supply something) or BROKEN (the repository itself is wrong). Exit code is
0 unless something is BROKEN, or --strict and anything is MISSING.
"""

from __future__ import annotations

import argparse
import json
import plistlib
import shutil
import subprocess  # nosec B404 - fixed argv to the gh CLI only
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parent
WORKFLOW = REPO / ".github" / "workflows" / "gleyde-sentinel.yml"
ENTITLEMENTS = ROOT / "packaging" / "macos" / "entitlements.plist"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

WIN_SECRETS = ("WINDOWS_SIGNING_PFX_BASE64", "WINDOWS_SIGNING_PFX_PASSWORD")
MAC_SECRETS = ("MACOS_SIGNING_P12_BASE64", "MACOS_SIGNING_P12_PASSWORD", "MACOS_SIGNING_IDENTITY")
NOTARY_SECRETS = ("MACOS_NOTARY_APPLE_ID", "MACOS_NOTARY_TEAM_ID", "MACOS_NOTARY_PASSWORD")
WORKFLOW_STEPS = ("Sign (Windows, Authenticode)", "Notarise (macOS)", "Require signing (only when "
                  "GLEYDE_REQUIRE_SIGNING is true)", "--entitlements packaging/macos/entitlements.plist")
ENTITLEMENT_KEYS = {"com.apple.security.cs.allow-unsigned-executable-memory",
                    "com.apple.security.cs.disable-library-validation"}


@dataclass
class Item:
    status: str  # READY | MISSING | BROKEN
    name: str
    detail: str


def repo_checks(keys_file: Path | None = None, workflow: Path = WORKFLOW,
                entitlements: Path = ENTITLEMENTS) -> list[Item]:
    from sentinel import update

    items: list[Item] = []
    path = keys_file or update.KEYS_FILE
    keys = update.trusted_keys(path)
    try:
        lines = [x.split("#", 1)[0].strip() for x in path.read_text(encoding="utf-8").splitlines()]
    except OSError:
        lines = []
    bad = len([x for x in lines if x]) - len(keys)
    if bad:  # the product silently ignores a line it cannot read, so a typo would mean "no key" in the field
        items.append(Item("BROKEN", "update signing key", f"{bad} line(s) in {path.name} are not valid base64 "
                          "Ed25519 public keys"))
    elif keys:
        items.append(Item("READY", "update signing key", f"{len(keys)} public key(s) in update_keys.txt"))
    else:
        items.append(Item("MISSING", "update signing key", "update_keys.txt is empty: run `python "
                          "tools/release_sign.py generate-key` on the offline machine and add the printed line "
                          "(docs/SIGNING.md)"))
    text = workflow.read_text(encoding="utf-8") if workflow.exists() else ""
    missing = [s for s in WORKFLOW_STEPS if s not in text]
    items.append(Item("BROKEN", "CI signing steps", "workflow lacks: " + "; ".join(missing)) if missing
                 else Item("READY", "CI signing steps", "Authenticode, codesign+entitlements, notarization and the "
                           "require-signing gate are wired in (they skip until the secrets exist)"))
    try:
        ent = plistlib.loads(entitlements.read_bytes())
        extra = set(ent) - ENTITLEMENT_KEYS
        items.append(Item("BROKEN", "macOS entitlements", f"unexpected entitlements: {sorted(extra)}") if extra
                     else Item("READY", "macOS entitlements", "hardened-runtime exceptions for PyInstaller only"))
    except (OSError, plistlib.InvalidFileException) as e:
        items.append(Item("BROKEN", "macOS entitlements", f"{entitlements.name}: {e}"))
    for tool in ("release_sign.py", "verify_release.py", "sign_manifest.py"):
        if not (ROOT / "tools" / tool).exists():
            items.append(Item("BROKEN", "release tools", f"tools/{tool} is missing"))
    return items


def _gh(path: str) -> dict | None:
    gh = shutil.which("gh")
    if not gh:
        return None
    r = subprocess.run([gh, "api", path], capture_output=True, text=True, timeout=30)  # nosec B603
    if r.returncode != 0:
        return None
    try:
        return json.loads(r.stdout)
    except ValueError:
        return None


def github_checks(repo: str, fetch=_gh) -> list[Item]:
    items: list[Item] = []
    data = fetch(f"repos/{repo}/actions/secrets?per_page=100")
    if data is None:
        return [Item("MISSING", "GitHub secrets", "could not list secret names (needs a token allowed to read "
                     "repository secrets metadata); check Settings > Secrets and variables > Actions by hand")]
    have = {s.get("name") for s in data.get("secrets", [])}
    for label, names in (("Windows code signing", WIN_SECRETS), ("macOS code signing", MAC_SECRETS),
                         ("macOS notarization", NOTARY_SECRETS)):
        gone = [n for n in names if n not in have]
        items.append(Item("MISSING", label, "add secrets: " + ", ".join(gone)) if gone
                     else Item("READY", label, "all secrets present (values not checked: a CI build proves them)"))
    var = fetch(f"repos/{repo}/actions/variables/GLEYDE_REQUIRE_SIGNING")
    on = bool(var) and str(var.get("value", "")).lower() == "true"
    items.append(Item("READY", "require signing", "GLEYDE_REQUIRE_SIGNING=true: unsigned builds fail") if on
                 else Item("MISSING", "require signing", "set repository variable GLEYDE_REQUIRE_SIGNING=true once "
                           "a signed CI build has succeeded, so an unsigned build can never ship by accident"))
    return items


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--github", action="store_true")
    ap.add_argument("--repo", default="27eydes-blip/Cheats")
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    items = repo_checks() + (github_checks(a.repo) if a.github else [])
    if a.json:
        print(json.dumps([i.__dict__ for i in items], indent=1))
    else:
        for i in items:
            print(f"{i.status:8} {i.name}: {i.detail}")
        if not a.github:
            print("(run with --github to also check the signing secrets and the require-signing switch)")
    if any(i.status == "BROKEN" for i in items):
        return 2
    return 1 if a.strict and any(i.status == "MISSING" for i in items) else 0


if __name__ == "__main__":
    sys.exit(main())
