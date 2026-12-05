"""A local git repository that looks like a community YARA ruleset (for offline tests)."""
from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

MIT = ("Copyright (c) 2026 Example\n\nPermission is hereby granted, free of charge, to any person "
       "obtaining a copy of this software...\n")
GPL = "GNU GENERAL PUBLIC LICENSE\nVersion 2, June 1991\n... noncommercial distribution ...\n"

GOOD = '''rule Test_Good_Marker : demo {
    meta: description = "harmless test marker" author = "tests" score = 60
    strings: $a = "GLEYDE-SYNC-TEST-MARKER-ONE"
    condition: $a
}
rule Test_Uses_External {
    meta: description = "needs the filename external"
    condition: filename == "never-matches.bin" and filepath != "" and extension == ".bin"
}
'''
OTHER = 'rule Test_Other { strings: $a = "GLEYDE-SYNC-TEST-MARKER-TWO" condition: $a }\n'
BROKEN = "rule Test_Broken { strings: $a = \"x\" condition: $a and and }\n"
NONCOMMERCIAL = '''rule Test_NC {
    meta: license = "https://creativecommons.org/licenses/by-nc/4.0/"
    strings: $a = "GLEYDE-SYNC-TEST-NC" condition: $a
}
'''


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                          cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def make_repo(root: Path, license_text: str = MIT) -> tuple[Path, str]:
    repo = root / "upstream"
    (repo / "yara" / "sub").mkdir(parents=True)
    (repo / "LICENSE").write_text(license_text)
    (repo / "yara" / "good.yar").write_text(GOOD)
    (repo / "yara" / "sub" / "other.yara").write_text(OTHER)
    (repo / "yara" / "broken.yar").write_text(BROKEN)
    (repo / "yara" / "nc.yar").write_text(NONCOMMERCIAL)
    (repo / "samples").mkdir()
    (repo / "samples" / "phish.eml").write_text("Subject: not a rule file\n")
    (repo / "README.md").write_text("readme\n")
    git(repo, "init", "-q")
    git(repo, "config", "uploadpack.allowFilter", "true")
    git(repo, "config", "uploadpack.allowAnySHA1InWant", "true")
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "one")
    return repo, git(repo, "rev-parse", "HEAD")


def write_lock(path: Path, repo: Path, commit: str, name: str = "local", license: str = "MIT",
               license_text: str = MIT, **extra) -> Path:
    entry = {"repo": repo.as_uri(), "commit": commit, "paths": ["yara"], "license": license,
             "license_file": "LICENSE", "license_sha256": hashlib.sha256(license_text.encode()).hexdigest(),
             "exclude": [], "homepage": "", "reviewed_at": ""}
    entry.update(extra)
    path.write_text(json.dumps({"version": 1, "sources": {name: entry}}))
    return path


def make_active(cfg, files: dict[str, str], source: str = "testsrc", disabled: tuple[str, ...] = ()) -> Path:
    """Write a promoted community ruleset directly (as `rules promote` would leave it)."""
    import yara

    from sentinel.ruleset.sync import EXTERNALS, _namespace

    act = cfg.rulesets_dir / "active"
    (act / "rules" / source).mkdir(parents=True, exist_ok=True)
    index, paths = [], {}
    for rel, text in files.items():
        f = act / "rules" / source / rel
        f.write_text(text)
        ns = _namespace(source, rel)
        paths[ns] = str(f)
        for r in yara.compile(filepath=str(f), externals=EXTERNALS):
            if not r.is_private:
                index.append({"id": f"{source}/{rel}:{r.identifier}", "source": source, "file": rel,
                              "namespace": ns, "rule": r.identifier, "tags": list(r.tags), "meta": dict(r.meta)})
    yara.compile(filepaths=paths, externals=EXTERNALS).save(str(act / "compiled.yarc"))
    (act / "rules_index.json").write_text(json.dumps(index))
    (act / "disabled.json").write_text(json.dumps({d: {"reason": "test"} for d in disabled}))
    (act / "manifest.json").write_text(json.dumps({"version": "testversion0001", "fpcheck": {"passed": True}}))
    return act
