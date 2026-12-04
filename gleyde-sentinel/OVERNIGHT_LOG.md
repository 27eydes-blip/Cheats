# Phase 2A overnight log

(SUMMARY is written at the top when the run finishes.)

## Item 0 — Baseline

- Branch `phase-2a-detection` created from `claude/gleyde-sentinel-phase-1-kerh1s` (tip f399549 + docs commit 073a47d).
- New: `sentinel/ruleset/corpus.py` (clean-corpus builder, reused by item 2), `[rules]` config section, `tools/baseline.py record|compare`.
- `baseline.json` recorded with the Phase 1.5 scanner (heuristics + 5 bundled starter YARA rules), single process.
  - Fixtures: testdata sample tree plus the two review fixtures (`review/setup.exe`, `review/notes.txt.sh`).
  - Clean corpus: /usr/bin, /usr/lib, /usr/libexec, /usr/sbin, Python site-packages, Sentinel's own source.
    Up to 3000 files per root, sampled by path hash (deterministic), files ≤ 16 MB → **7,074 files**.
  - **21.25 s** (≈333 files/s), 177 files with score > 0, **0 at/above the quarantine threshold**.
  - Starter YARA matches on the corpus: `Suspicious_Script_Dropper` 1, `PowerShell_Download_Cradle` 1 (both on
    Sentinel's own source: `sentinel/scanner/checks.py`, `tests/test_yara.py`; content-only, capped below threshold).
  - Fixture scores: setup.exe **60**, notes.txt.sh **35**, eicar 100, invoice.pdf.exe 95, update_helper.js 95.

Decisions:
- **The "setup.exe" and "notes.txt.sh" review fixtures did not exist in the repo** (notes.txt.sh only as an inline
  unit-test file). I recreated them in `tools/baseline.py` as inert files: setup.exe = an MZ/PE header followed by
  96 KB of seeded random bytes (looks packed, contains no code), notes.txt.sh = `echo hi`.
- Fixtures are generated under the system temp dir, which is itself an `odd_locations` entry (`/tmp/`), so
  location/recency points show up in fixture scores (e.g. clean/app.js 35, notes.txt.sh 35). That is the scanner's
  real behaviour for files in /tmp, and it is identical before/after, so the comparison stays fair.
- Corpus sampling is capped (3000 files/root, 16 MB/file) so the FP gate finishes in minutes, not hours, on a
  laptop. Configurable: `[rules] corpus_max_files_per_root`, `corpus_max_file_size`.
