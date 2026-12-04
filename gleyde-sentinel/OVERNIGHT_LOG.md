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

## Item 1 — Community YARA ruleset pipeline

What changed:
- `sentinel rules sync [--source NAME] [--update] [--verbose]` (`sentinel/ruleset/sync.py`).
- Pins: `sentinel/rules/sources.lock.json` (bundled) records repo, **full commit hash**, rule paths, licence id and
  the **SHA-256 of the licence file**. `--update` moves pins to each source's HEAD, re-detects the licence and writes
  `<data_dir>/rulesets/sources.lock.json` (which then overrides the bundled lock).
- Fetch = `git init` + `sparse-checkout` (`*.yar`, `*.yara`, licence file only) + `fetch --depth 1 --filter=blob:none
  <commit>` + verify `HEAD == pin`. Hooks disabled, no prompts. Non-rule files in those repos (Yara-Rules ships a
  sample phishing `.eml`, scripts, docs) are never checked out.
- Each file compiled alone with externals declared (`filename filepath extension filetype owner`, `includes=False`).
  Failures → `<data_dir>/rulesets/broken/<source>/<path>` + `.error.txt` (errors have no temp paths). Good files →
  `<data_dir>/rulesets/staging/rules/…`, plus `compiled.yarc` (one namespace per file), `rules_index.json` (id, tags,
  meta subset per rule), `manifest.json` (version = hash of staged files, per-source counts, `fpcheck: null`),
  `SOURCES.md`. Staging is replaced atomically; a failed sync leaves the previous staging untouched.
- **Nothing in staging is used for scanning.** Activation comes in item 2 (`rules promote`, gated by fpcheck).
- `sentinel/rules/SOURCES.md` committed (licence, URL, commit, fetch date, counts for all four sources).

Counts at the pinned commits (all four synced in a scratch dir to measure; only the first two are default):

| source | licence | rule files | compiled | broken | excluded (per-file licence) | rules |
|---|---|---|---|---|---|---|
| signature-base | DRL 1.1 | 755 | 742 | 0 | 13 | 5,559 |
| reversinglabs | MIT | 310 | 310 | 0 | 0 | 1,240 |
| yara-rules (opt-in) | GPL-2.0 | 487 | 479 | 8 | 0 | 12,748 |
| elastic (opt-in) | Elastic License 2.0 | 1,062 | 1,062 | 0 | 0 | 3,080 |

Default sync (signature-base + reversinglabs): 1,052 files, **6,799 rules, 4.6 s** on this machine.

Licence decisions (FLAGGED — Gleyde may sell services using this):
- **signature-base (DRL 1.1)**: commercial use allowed; matches must keep the rule `author`. → default ON.
  BUT 13 of its files carry their own `license` meta that is **not** DRL: CC BY-NC 4.0 (non-commercial, e.g.
  `generic_anomalies.yar`, `thor-hacktools.yar`, `gen_github_net_redteam_tools_names.yar`), GPL (`mal_qbot_feb23.yar`)
  and Volexity's "see license at …" (unknown). These files are **excluded** unless
  `[rules] allow_restricted_rule_files = true`. List in `sentinel/rules/SOURCES.md`.
- **ReversingLabs (MIT)**: → default ON.
- **Yara-Rules (GPL-2.0)**: copyleft; shipping rules to clients creates obligations. → **opt-in only**.
- **Elastic protections-artifacts (Elastic License 2.0)**: forbids providing the software to third parties as a
  hosted/managed service — directly relevant to a Gleyde managed service. → **opt-in only, get legal review**.
- "Bundle" interpreted as "synced by default". **No third-party rule text is committed to this repo**; it is fetched
  on the machine that runs Sentinel. Safest for licences and repo size.
- A source is opted in by listing it in `[rules] sources`; sync then prints a licence WARNING every time.
- If the licence file at the pinned commit no longer matches the recorded SHA-256, the source is refused until a
  person runs `--update` (which re-detects and records the licence).

Surprises:
- GPL-2.0's own text contains "noncommercial distribution"; the first licence detector misread Yara-Rules as CC-BY-NC.
  Fixed (GPL checked first) + test.
- Elastic's per-file meta says "Elastic License v2" (not "2.0"): initially all 1,062 files were excluded as
  unknown-licence. Fixed + test. A per-file licence equal to the source's (opted-in) licence no longer excludes.
- Yara-Rules: 8 broken files, 7 of them reference a private rule `is__elf` defined in another file (cross-file
  dependency; includes are disabled on purpose), 1 uses a field (`pe.sync`) this YARA build doesn't have.

Tests: 21 new (`tests/test_ruleset_sync.py`, offline: a local git repo stands in for GitHub). Suite: **225 passed,
1 skipped**.

## Item 2 — False-positive gate

What changed:
- `sentinel rules fpcheck [--path DIR]... [--workers N]` (`sentinel/ruleset/gate.py`): runs every **staged** rule over
  the clean corpus (item 0's `corpus.py`: /usr/bin, /usr/sbin, /usr/lib, /usr/libexec, site-packages, global
  node_modules if present, Sentinel's own source minus its rule folders; macOS/Windows have their own default roots).
  Whole files are matched (≤ `corpus_max_file_size`, mmap, read-only) in a process pool.
- A rule that matches more clean files than `fp_max_hits_system` (default 0) in system dirs or `fp_max_hits_other`
  (default 0) elsewhere is **disabled** and written to `staging/disabled.json` with hit counts by root kind and up to
  10 matching paths as evidence.
- Report: `staging/fpcheck.md` + `fpcheck.json`: rules tested, rules disabled, top 20 noisiest rules, per-source
  rule FP rate (disabled/tested) and file FP rate (clean files hit/corpus). The manifest records the result
  against the exact staged version.
- `sentinel rules promote`: copies staging → `rulesets/active` (previous → `active.prev`) **only if** fpcheck ran on
  that exact staged version, passed, and saw ≥ `fp_min_corpus_files` (300) files. Re-syncing invalidates the check.
- Scanner: `build_yara` now loads the active set (`[rules] use_active_ruleset = true`). Disabled rules are filtered
  at match time. Until item 3, community matches are a 30-point content signal, never decisive.
- Regression test `test_active_ruleset_has_no_decisive_hit_on_own_source`: scans Sentinel's whole source tree with
  the active ruleset and fails on any decisive YARA hit. Default: bundled starter rules; with
  `GLEYDE_RULESET_DATA_DIR=<data dir>` it checks a real promoted set. **Ran it against the real promoted default set
  (6,798 rules): passes.**

Results on this machine:
- Default sources, default corpus (3,000 files/root → 7,081 files): **6,799 rules tested, 1 disabled, 4.7 s** with
  4 workers. Promoted. Disabled: `signature-base FVEY_ShadowBroker_Auct_Dez16_Strings` (hit
  `pydantic_core/_pydantic_core…so`).
- All four sources, uncapped corpus (**20,397 clean files**: 12,675 system, 7,645 packages, 77 project): **22,627 rules,
  83 disabled, 304 s**, 0 timeouts, 0 read errors.

  | source | tested | disabled | rule FP rate | clean files hit |
  |---|---|---|---|---|
  | elastic | 3,080 | 0 | 0.00% | 0 |
  | reversinglabs | 1,240 | 0 | 0.00% | 0 |
  | signature-base | 5,559 | 1 | 0.02% | 1 |
  | yara-rules | 12,748 | 82 | 0.64% | 20,372 (99.9%) |

  Noisiest: Yara-Rules `utils/domain.yar:domain` (20,372 files), `utils/base64.yar:contains_base64` (18,344),
  `utils/url.yar:url` (5,322), `utils/ip.yar:IP` (4,382), `Misc_Suspicious_Strings` (350), crypto-constant rules
  (`Big_Numbers*`, `MD5_Constants`, `SHA1_Constants`, …).

Decisions:
- **Disabled rules are filtered at match time, not removed from the compiled set**, because other rules may
  reference them (`condition: helper_rule and …`). Cost: they are still evaluated.
- "Default 0 in system dirs": I applied 0 to every root kind by default (separate knobs), since a hit in
  site-packages or Sentinel's own source is just as false.
- Rule folders are excluded from the project corpus (rule text matches itself by design). Test fixtures that must
  trigger a rule build their trigger bytes at run time, so source files never contain them.

Surprises / caveats:
- The gate is only as good as the corpus: this is a **Linux** container, so most Windows-targeted rules (PE, Office,
  PowerShell) cannot false-positive here. Elastic/RL showing 0 FPs says little about a Windows fleet. Run fpcheck on
  a clean Windows/macOS image before trusting those rules there.
- Yara-Rules' `utils/` rules are helper/"capability" rules, not detections, so they fire everywhere. The gate
  removed them, as it should.
- Yara-Rules makes fpcheck ~65x slower (regex-heavy rules): 304 s vs 4.7 s.

Tests: 12 new (`tests/test_ruleset_gate.py`). Suite: **237 passed, 1 skipped**.
