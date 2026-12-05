# Security findings (self-audit, updated for the release candidate)

The hostile review of the release candidate is in `docs/sentinel/SECURITY-REVIEW.md` at the top of the
repository. This file is the static-analysis ledger: counts below are annotated lines in `sentinel/`.

Sources:
- `bandit -r sentinel`, the static analyser, run in CI.
- `detect-secrets`, the secrets scan, run in CI against `.secrets.baseline`.
- `pip-audit` on the runtime dependencies, run in CI.
- The hypothesis property and fuzz tests in `tests/test_fuzz.py`, run in every test job.

Every finding is either fixed or listed under "Not fixed" with its reason. Nothing is suppressed for a whole
file or a whole test ID: each kept finding has its own `# nosec <ID> - <reason>` on the line it refers to.

## Fixed

| # | Found by | Where | Problem | Fix | Regression test |
|---|----------|-------|---------|-----|-----------------|
| 1 | fuzzing | scanner, database (`db.py`, `scanner/cache.py`) | One file with a name that is not valid UTF-8 (possible on Linux) made sqlite3 raise. That stopped the **whole scan**, so a planted file could hide every file scanned after it. | Text that SQLite cannot store is kept with the raw bytes shown as `\xNN` (`db_text`). Quarantine also keeps the exact name bytes (`original_path_raw`), so a restore puts the file back under its real name. | `test_non_utf8_file_name_does_not_stop_the_scan` |
| 2 | fuzzing | dashboard login redirect (`auth.safe_next`) | `next=/\t/evil.example` passed the "same-site path" check. Browsers drop tabs and newlines inside URLs, so it became `//evil.example`: an open redirect after login. | Any control or space character, or a backslash, sends the user to `/`. | `test_safe_next_is_same_site` (pinned examples) |
| 3 | fuzzing | fleet server `verify` | A signed message with `"ts": NaN` passed the clock-skew window, because `abs(now - NaN) > skew` is False. Needs the client's HMAC secret, so the impact is low. | Non-finite timestamps are refused. | `test_verify_signed_garbage` (pinned) |
| 4 | fuzzing | fleet server `verify` | A signed message with a huge integer `ts` raised OverflowError, giving a 500. | Integers far outside the epoch range are refused. | `test_verify_signed_garbage` (pinned) |
| 5 | fuzzing | fleet payload sanitiser (`fleet._int`) | `NaN` or `Infinity` in a count raised ValueError or OverflowError, giving a 500 on a signed check-in. | Non-finite numbers are dropped. | `test_sanitize_payload_any_json`, `test_fleet_signed_checkin_never_500` |
| 6 | fuzzing | config loader (`config._apply`) | A value of the wrong type (for example `interval_minutes = "x"`) was accepted, then crashed later with a TypeError deep in the code. | Every value is checked against the field's type, and a wrong one is a clear `ValueError` naming the key. | `test_config_values_of_any_type` |
| 7 | fuzzing | monthly report text (`security_report.safe_text`) | U+2028 and U+2029 (line separators) and other format characters reached the report unescaped. | All `Cf`, `Zl` and `Zp` characters are shown as `\uXXXX`. | `test_safe_display_text` |
| 8 | bandit B613 | `fleet.py`, two tests | Literal bidi-override and line-separator characters in source ("trojan source"). | Written as escapes. A test now fails on any such character in the tree. | `test_no_invisible_or_bidi_characters_in_source` |
| 9 | bandit B101 | 8 places | `assert` was used for invariants, and asserts are removed under `python -O`. | Explicit `if ...: raise RuntimeError`. | existing suite |
| 10 | bandit B310 | `fleet._urllib_post` | `urlopen` also accepts `file://` and other schemes. The URL was only checked at config load. | Checked again right before opening. | existing fleet URL tests |
| 11 | bandit B110 | 12 background loops (heartbeats, alert check, fleet check-in, watcher event handlers, stale sweep) | `except Exception: pass` hid recurring faults. | Errors are logged (redacted, with the traceback, at most once a minute per place) through `sentinel.logutil.swallowed`. The loops still keep running. | existing suite |
| 12 | bandit B324 | `ruleset/corpus.py` | SHA-1 flagged as weak. It names a cache file and is not used for security. | `usedforsecurity=False` | n/a |

The fuzz tests also check these, and found no problem:
- Archive bombs (ratio, gzip, zip-of-zips, many entries, large tar) stay within the memory and time limits.
- Truncated and mutated zip, tar and gzip files never raise.
- Nesting stops at the configured depth.
- Member-name path tricks never touch the disk.
- A one-bit change anywhere in a signed fleet message is refused.
- Dashboard pages, exports and the fleet endpoint never return a 500 for any path, query, form or header the
  tests generated.
- A POST without the session's CSRF token never changes anything.

## Not fixed (reviewed, with the reason)

| Test ID | Count | Where | Why it is not a problem |
|---------|-------|-------|-------------------------|
| B608 (SQL built from strings) | 25 | `alerts/engine.py`, `alerts/outbox.py`, `alerts/sources.py`, `audit.py`, `cli.py`, `dashboard/app.py`, `retention.py`, `webmon.py` | Only three kinds of text are put into the SQL: constant fragments from the code (`OPEN_SQL`, `"WHERE severity=?"`, a table or column name written as a literal by the caller), or a run of `?` placeholders. Every value is a bound parameter. Each line is annotated. |
| B105 (hardcoded password) | 7 | `backup.py`, `config.py`, `dashboard/auth.py`, `fleet.py`, `fleet_server.py`, `setup.py` | These are names of environment variables or settings keys, such as `"GLEYDE_SMTP_PASSWORD"`, or help text. None is a secret value. |
| B108 (temp directory) | 1 | `config.py` (`odd_locations`) | The `/tmp` strings are places the scanner **flags** as unusual download locations. Nothing is written there. |
| B406 (XML escape) | 3 | `canary/baits.py`, `dashboard/reports.py`, `service.py` | `xml.sax.saxutils.escape` is used to escape output. No XML is parsed, so defusedxml does not apply. |
| B311 (`random`) | 4 | `evaluation.py`, `evaluation_heldout.py`, `security_report.py` (sample), `testdata.py` | Seeded randomness for reproducible synthetic test corpora and sample report data. (The DNS query id in `webmon.py` used `random` too; the release-candidate review moved it to `secrets`, see SECURITY-REVIEW #12.) None of it is used for keys, tokens or nonces, which come from `secrets`. |
| B404 / B603 (subprocess) | 11 | `cli.py`, `keystore.py`, `netinfo.py`, `ruleset/sync.py`, `service.py` | Fixed argv lists and never a shell. `git` runs with hooks disabled (`core.hooksPath=/dev/null`). The service commands are built from constants and Sentinel's own paths. |
| B310 (urlopen) | 1 | `fleet.py` | The fleet URL's scheme is checked (https, or http only to loopback) before the call. |
| B110 (try/except/pass) | 9 | shutdown "stopped" marks, observer shutdown, killing a worker that may already be gone, an optional site-packages lookup, the WeasyPrint→ReportLab fallback | Each is a deliberate fallback or cleanup where there is nothing useful to report. Each is annotated with its reason. |

Secrets scan (`detect-secrets`): 27 hits, all reviewed as false positives and recorded in `.secrets.baseline`:
- Environment-variable names.
- Git commit IDs pinned in `rules/sources.lock.json`.
- The EICAR test-file hash.
- A sample hash in the demo report.
- Obviously fake test passwords and URLs, such as `user:pw@example.com` and `sk-TEST-...`.

CI (`tools/check_secrets.py`) fails on any new hit that is not in the baseline.

Dependencies (`pip-audit`): no known vulnerabilities in the runtime dependency set at the time of writing. CI
runs the audit with `--strict` on every push, so a newly published advisory fails the build.

## Known weaknesses that are not code bugs

See `docs/THREAT_MODEL.md`, section "What Sentinel does not defend against". Most important:
- An attacker with administrator or root rights on the machine can stop Sentinel, read its key from the OS
  keychain or the service environment, and change its database.
- Detection is pattern- and heuristic-based. It is not a replacement for a commercial endpoint product.
