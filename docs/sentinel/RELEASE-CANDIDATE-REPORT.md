# Gleyde Sentinel release candidate: verdict

Branch `sentinel/release-candidate` (off `phase-3d`). Final code commit `40e77b4a`. **Not merged, not deployed.** No
secrets, Cloudflare settings or repository settings were changed. Website fixes are on a separate branch,
`sentinel/release-candidate-site`, also not merged or deployed.

## Verdict

| Decision | Verdict | Why |
|---|---|---|
| **Free limited beta** (3–5 friendly businesses) | **GO, with conditions** | The core works and is tested on all three OSes with real background services: scanning, quarantine, decoy files, website checks, install/uninstall, restart after a crash. The worst security problems found in review are fixed and covered by tests. Conditions: (1) a Gleyde technician installs every machine; (2) report-only mode for the first week; (3) a real test email reaches each customer before alerts are relied on; (4) an attorney has reviewed the beta agreement; (5) every customer keeps their existing antivirus and backups; (6) only features marked "Proven" in WHAT-IT-DOES.md are offered |
| **Paid sales** | **NO-GO** | No independent human security review (the reviewer was this AI team, and it found a Critical and two High issues in its own code; there may be more). Real email/text delivery never proven. No real-world detection rate. Never run on a real office PC, through sleep or a reboot. Builds unsigned, signed updates not live. Legal terms are unreviewed drafts. No insurance. Product-name trademark unchecked |

## Proven

Proven means tested in CI on Windows, macOS and Linux runners, or in this container. It does not mean proven on customer PCs.

- **File scanning, quarantine and restore.** Includes the EICAR test file, synthetic malware-like samples, archives and file-type tricks.
- **Real-time folder watching.** Scans after a file is written; it does not block the file.
- **Decoy files.** On Windows only writes are detected.
- **Scheduled scans.** Tested with a simulated clock.
- **Website uptime, certificate, header, SPF and DMARC checks.** From one location.
- **Dashboard login with two-factor.** Plus the audit log, encrypted backups and data retention.
- **Install, background services, restart after a kill, and clean uninstall.**
- **Signed-update mechanism with rollback.** Tested with a throwaway key.
- **Hardened against the review's findings.** Folder-swap attacks on quarantine and restore, file ownership on install, login lockout abuse, secrets in world-readable settings, alert header characters, backup key-derivation abuse, DNS spoofing, insecure fleet cookies.
- **Stability.** The full test suite on the final code across 100 runs: **100 of 100 passed** (Linux, two runs at a time under load). CI on all 3 OSes: **all 23 jobs passed** (run 47561410580).
- **Clean-system false positives.** 0 files would be quarantined across 3.1 million files on the three runner images.

## Unproven (built, never run for real)

- Real email delivery (SMTP, SendGrid). Real text messages (Twilio).
- The OS keychain as the key store.
- Naming the process that touched a decoy on macOS and Windows.
- Threat-intel lookups against a live account.
- The fleet server over the real internet.
- A real-world detection rate. The only numbers are synthetic: 75% on held-out samples.
- False positives on real office PCs.
- The Windows-specific security hardening (#6). It is reasoned from documentation and was not attacked on Windows.

## Could not test here

- Sleep, hibernation and reboot.
- A real office PC with other antivirus software.
- Installation by a non-technical person.
- Weeks of real running time.
- A Windows decoy *read*.
- Real ransomware or real malware. EICAR and synthetic samples only, by rule.

## Unfixed security findings

Details are in [SECURITY-REVIEW.md](SECURITY-REVIEW.md).

**Medium:**
- **#6b, Windows.** The key file's permissions are not re-checked at load, and the quarantine folder pinning is weaker than on Linux/macOS.
- **#13, supply chain.** No lockfile, actions pinned by tag, no scheduled audit, and the locally built bundle came from an unclean environment.

**Low:**
- **#11.** One fleet secret per client, not per machine.
- **#12b.** Monitored domains that point at internal addresses are still fetched.
- **#16.** Fleet check-in cost grows with the audit log.
- **#15 leftovers:** the recovery-code key can fall back to empty; the DB file is 0644 inside a 0700 folder; config can redirect the SendGrid/Twilio URLs.

**Also unfixed (not security):**
- The website "DOWN" alert fires when the computer itself is offline.
- About 20 MB/hour of idle disk writes from the file watcher.

## PR #6 (phase-3d → main): what's needed

The two failing repo-level checks are **not caused by Sentinel**, and **both also fail on `main`** (they have failed there since at least 2026-11-17).

1. **"Frontend lint, typecheck, tests, build"** (Biome lint):
   - *Before:* it flagged Sentinel's Jinja templates and JSON, and three files in another project: `glydaway/tests/icon.test.mjs`, `glydaway/tests/credits.test.mjs` and `glydaway/tests/home.test.cjs`.
   - *Sentinel part, fixed:* `biome.json` now excludes `gleyde-sentinel/**`. Sentinel has its own Python checks. The fix is in commit `e65a0166` on `sentinel/release-candidate`, **not on `phase-3d`**, which is PR #6's head.
   - *Still needed:* format the three glydaway test files (a Biome formatting fix in that project).
2. **"Rust fmt, clippy, tests"**:
   - *What fails:* two tests in `crates/bsk-cli/tests/interaction_preferences.rs` (around line 130, the browser-skill daemon handshake): `legacy_flags_and_both_process_environments_cannot_override_the_browser` and `mixed_extension_versions_keep_sessions_usable_and_cannot_receive_legacy_overrides`.
   - This is a different project in the repository. Its owner needs to fix it.
3. **To make PR #6 green you would need to:**
   - bring the `biome.json` change (and this branch's Sentinel work) into `phase-3d`, or retarget the PR;
   - fix or quarantine the glydaway formatting and the Rust test on their own.
   - Merging a red PR into a red `main` is your call. I did not touch PR #6.

## Needs you, in order

1. **Real-machine tests.** List in [REAL-WORLD-TESTING.md §6](REAL-WORLD-TESTING.md):
   - a Windows office PC with the customer's antivirus;
   - a laptop sleeping and rebooting (Windows and Mac);
   - a **real email and text to your own inbox and phone**;
   - a Mac install;
   - a non-technical install.
2. **An independent security reviewer** (a person or firm outside this team) for the code, installers and update path. Required before any paid sale.
3. **Attorney review** of the four customer drafts in `docs/sentinel/customer/` and the beta agreement. Also ask whether medical and dental beta sites need a HIPAA business associate agreement.
4. **Insurance:** technology errors and omissions plus cyber liability, checked against the terms.
5. **Trademark check on "Sentinel".** SentinelOne is an established security company with a similar name; "Gleyde Sentinel" may still conflict.
6. **Code-signing certificates** (Windows; Apple Developer ID for notarization) and the **release-key ceremony**. Without them, every customer sees "unknown publisher" warnings and updates must be installed by hand.
7. **Site branch decision.**
   - `sentinel/release-candidate-site` fixes the Shield page overclaims and keeps "Launching soon"; review it and merge it when you choose.
   - **Never merge or deploy** `origin/claude/gleyde-shield` or `origin/claude/overnight-combined-duplicate`. They advertise Shield as live and "powered by Gleyde Sentinel".
8. **PR #6.** See above.
