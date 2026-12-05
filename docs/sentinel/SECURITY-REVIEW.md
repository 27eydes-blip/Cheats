# Gleyde Sentinel: hostile security review (release candidate)

**Scope:** `gleyde-sentinel/` on branch `sentinel/release-candidate`. The fixes are in commits `c1ea8f84` and `40e77b4a`.
**Reviewer:** an AI agent attacking its own team's work. **This is not an independent human security review.**
It does not replace one, and Sentinel should not be sold to paying customers until one is done
(see [BETA-PLAN.md](BETA-PLAN.md)).

Labels:
- **Verified**: reproduced by running code. Each fix has a test that fails on the old code and passes on the new.
- **Read**: found by reading the code; not exploited.
- **Platform**: depends on Windows or macOS behaviour that could not be run here.

## Summary

| # | Severity | Area | Finding | Status |
|---|---|---|---|---|
| 1 | **Critical** | Vault | Race in quarantine: a local user could make the root service delete or replace any file (e.g. `/etc/passwd`) | **Fixed** on Linux/macOS. On Windows the window is narrowed, not closed (see #6b) |
| 2 | **High** | Installer | Installed files kept the build machine's owner (uid 1001 in CI, maybe a real user on a Mac) | **Fixed**, and CI now checks it |
| 3 | **High** | Vault | Restore wrote through a folder swapped for a link: root-owned file in e.g. `/etc/cron.d` | **Fixed** on Linux/macOS; Windows as #1 |
| 4 | Medium | Dashboard / fleet login | One global lockout counter: a read-only user could brute-force admin; anyone could lock the admin out | **Fixed** |
| 5 | Medium | Privileges | Root services imported Python code from the folder the installer ran in (pip installs) | **Fixed** |
| 6a | Medium | Windows installer | Install folder kept the installing user's rights; ProgramData folders could be pre-created by a non-admin | **Fixed in the installer** (owner reset to Administrators). Not run on a real Windows PC |
| 6b | Medium | Windows | The service key file's owner/permissions are checked on Linux/macOS only, not on Windows; the vault's folder pinning is weaker on Windows | **Not fixed** |
| 7 | Medium | Secrets (docs) | Docs told operators to put secrets in world-readable service settings | **Fixed**: new `sentinel alerts install-credentials` (root-only file); docs and setup advice changed |
| 8 | Low | Alerts | A newline in a file name made the immediate email alert fail (it waited for the digest) | **Fixed** |
| 9 | Low | Backups | Key-derivation settings taken from the unauthenticated header (20 s / 2 GiB per attempt); weak default | **Fixed**: only known settings accepted; default raised to N=2^17 |
| 10 | Low | Fleet server | Session cookie not `Secure` behind a TLS proxy; no HSTS | **Fixed** |
| 11 | Low | Fleet server | One secret per client, not per machine: one machine can report as another of the same client | **Not fixed** |
| 12a | Low | Web checks | DNS query id from `random`; reply source not checked | **Fixed** |
| 12b | Low | Web checks | A monitored domain that resolves to an internal address is fetched by the root scheduler (internal SSRF) | **Not fixed** (domains are added by the admin only) |
| 13 | Medium (process) | Dependencies | No lockfile; actions pinned by tag; no scheduled audit; the locally built bundle came from an unclean environment | **Not fixed** |
| 14 | Info | Updates / backups | Broken archives raised raw OS errors (after authentication) | **Fixed** |
| 15 | Info | Various | 2FA-off kept sessions (**fixed**); recovery-code HMAC key can fall back to empty; DB file 0644 inside a 0700 folder; config can redirect SendGrid/Twilio URLs | Partly fixed |
| 16 | Low (perf) | Fleet | Each fleet check-in re-verifies the whole audit chain: check-in time grows with age (5 → 238 ms over a 30-min soak) | **Not fixed**. Fleet is off by default |
| 17 | Low (bug) | CLI | `sentinel key install-service` with no key crashed with NameError (found by static analysis) | **Fixed** |

Unfixed, by severity: **Medium**: 6b, 13. **Low**: 11, 12b, 16, and the rest of 15.

## 1. Local dashboard

**What was checked:** auth, password storage, sessions, CSRF, binding, two-factor.

**Good, verified by reading the code and the existing tests:**
- **Binding:** loopback only, enforced twice: config refuses a non-loopback address and the CLI refuses one too.
  The Host header must be a loopback name, which blocks DNS rebinding, and Origin is checked.
- **Passwords:** argon2id. Unknown user names are checked against a dummy hash, so timing does not reveal whether a user exists.
- **Sessions:** a random token in an HttpOnly, SameSite=Strict cookie; only its hash is stored. Sessions end when the password or role changes, and *now* when two-factor is turned off.
- **CSRF:** a token on every state-changing form, plus the Origin check.
- **Two-factor:** TOTP (RFC 6238) with one-time recovery codes. A code cannot be reused within its window.
- **Pages:** strict Content-Security-Policy and autoescaped templates.

**Found and fixed (#4):** the lockout used one counter for everyone, and any successful login reset it.
- A read-only user could log in between admin password guesses and never trigger the lockout (the PoC made 41 guesses with 0 lockouts).
- Five failures for a non-existent user locked out the real admin.

It is now per account (and per client address on the fleet server). A success only resets its own account, and
failures for unknown names go in a bucket of their own. Old saved state still counts, so an upgrade can't be
used to clear a lockout. Tests: `tests/test_login_throttle_rc.py`.

**Remaining risk:** no TLS on the dashboard (loopback only, by design). A local user can still guess passwords
slowly, at the rate the lockout allows.

## 2. Vault (quarantine)

**Design:**
- Fernet (AES-128-CBC + HMAC-SHA256) per file.
- The key comes from the OS keychain, or a root-only key file for the services, or an environment variable for one-off commands.
- The plaintext SHA-256 is stored and checked before any restore.
- Writes are atomic and fsynced, with crash recovery.

**Found and fixed (#1, #3; Critical and High, verified with PoCs):** the services run as root, but they quarantine and
restore files in folders that ordinary users own.
- *Quarantine:* the folder was resolved once, then the file was unlinked and a placeholder written by path, as root.
  A user who swapped the folder for a link to `/etc` at the right moment made root delete `/etc/passwd`
  and recreate it as a placeholder owned by the attacker. That is a route to root.
  - A plain user-space race (no hooks) won 25–29 times out of 30.
  - Separately, nothing checked that the bytes quarantined were the bytes the scanner judged.
- *Restore:* the file was written back through the folder path. A user who swapped the folder for a link to `/etc/cron.d`
  and asked IT to restore "their document" got a root-owned file in `/etc/cron.d`.

The fix (`sentinel/quarantine/vault.py`):
- The folder is opened from `/` one component at a time with `O_NOFOLLOW`, and every later step goes through that handle (`dir_fd`):
  - open, then compare device and inode;
  - unlink;
  - the placeholder created with `O_EXCL|O_NOFOLLOW`;
  - `fchown`/`fchmod` on the descriptor, never on the path.
- Quarantine refuses if the file's hash differs from the scanned one.
- Restore refuses when the folder is no longer the canonical path ("a link was put in its place"). It writes a temp file through the pinned folder, then renames it into place. It gives the file back to the placeholder's owner, not to root.
- After the fix the same race PoC wins **0 of 30** and the restore PoC is refused. Tests: `tests/test_quarantine_toctou_rc.py`, which makes the swap deterministic at the vault's chaos points (6 tests; 5 fail on the old code).

**Windows (#6b, not fixed):** Python on Windows has no `dir_fd`. There the code re-checks the folder's real path right
before each destructive step. That narrows the window but does not close it. On Windows, directory junctions
need no admin rights. This has **not** been tested on Windows (the symlink tests are skipped there).

**Key handling:**
- The key never appears in logs (there is a redactor).
- `sentinel key install-service` stores it in a root / Administrators-only file. On Linux/macOS, owner and mode are checked at load; on Windows they are not (#6b).
- A root or admin user can always read the key. That is accepted and documented in THREAT_MODEL §6.

**Backups (#9, fixed):**
- Encrypted archives with scrypt. Only the two known parameter sets are accepted, so a hostile header can no longer cost 20 s and 2 GiB per attempt.
- The default is now N=2^17.
- Damaged contents give a clear error.

## 3. Signed updates

**Good, verified by reading the code and the CI update-path job on all 3 OSes:**
- The Ed25519 signature is checked over the raw manifest bytes *before* parsing.
- Expiry, a strictly increasing version (no downgrade), size and SHA-256 are checked.
- Extraction runs from the same in-memory bytes that were hashed, so the bytes cannot be swapped between check and extract.
- Path-escape and link checks.
- Rollback keeps the previous release.
- CI's update-path job applies an update, rolls back, refuses a tampered manifest and refuses an untrusted server, on Windows, macOS and Linux.

**Fixed (#14):** a malformed archive raised raw OS errors instead of `UpdateError`. This only happened after a valid signature.

**Not live:** `update_keys.txt` is empty, because no release key has been created. Automatic updates are therefore off.
Builds are not code-signed or notarized. Until both exist, a customer can only check a download against its published hash.

## 4. Fleet server and alerts

**Good:**
- Check-ins carry an HMAC that is checked in constant time before parsing.
- Timestamp and nonce replay protection, a body size cap, and a whitelist sanitiser on stored fields.
- Host allow-list.
- There is no SQL injection anywhere: every dynamic SQL fragment was checked by hand, and only constants or `?` placeholders are inserted.

**Fixed:**
- **#10:** the cookie is `Secure`, with HSTS, behind TLS or a non-loopback Host.
- **#8:** alert titles and details are cut to one line, so control characters become `?`.
- **#12a:** DNS uses `secrets` for the query id, and replies from other addresses are ignored.

**Not fixed:**
- **#11:** one secret per client, so one machine can report as another and hide a dead PC.
- **#12b:** no check against internal IP addresses for monitored sites. The admin adds the domains, so this needs an admin or a hijacked DNS record.
- **#15:** config can point the SendGrid/Twilio URL at another https host. Config-integrity alerts are the only control.
- **#16:** check-in cost grows with the audit log size.
- **Not tested over the real internet.** Off by default.

**Secrets in logs:** every error, log line, DB row, report and page passes through the redactor. It covers the
credential values in plain, URL-encoded and basic-auth form, plus `password=`, `token=`, `Authorization:` and `user:pass@` shapes.
Credentials now live in a root-only file (`sentinel alerts install-credentials`), not in world-readable service settings (#7).

## 5. Privileges

| Component | Runs as | Why | Least-privilege status |
|---|---|---|---|
| File watcher / scheduled scans / quarantine | root / SYSTEM | Must read every user's files and move them to the vault | Required. The vault fixes (#1, #3) stop it being steered into other folders |
| Decoy-file (canary) watcher | root / SYSTEM | fanotify (Linux) needs root; reads attribution of any process | Could run with `CAP_SYS_ADMIN` only. **Not done** |
| Scheduler (web checks, reports, alerts) | root / SYSTEM | Shares the database and vault key | **Does not need root.** Running it as its own user would shrink #12b. **Not done** |
| Dashboard | the user who starts it | Loopback only | OK |
| Fleet server | its own process (optional) | Internet-facing when used | Should run as an unprivileged user behind a TLS proxy (documented in FLEET.md) |

Fixed:
- **#2:** installed files are root/Administrators-owned. The tar archive is built as root:root, extracted with `--no-same-owner` and then `chown 0:0`. On Windows, `icacls /setowner Administrators /reset`. CI fails if anything under the install is not root-owned.
- **#5:** services start with `python -P` and a fixed working directory, so a planted `sentinel/` package in the installer's folder is no longer imported.

## 6. Dependencies

- **pip-audit:** a fresh install of the runtime dependencies (51 packages) has **0 known vulnerabilities**. CI runs `pip-audit --strict` on every push.
- **Licenses:** all permissive (MIT/BSD/Apache-2.0; certifi and pyphen are MPL-2.0, and for the tri-licensed pyphen choose the MPL). **`pyproject.toml` declares no project license.** Decide on one before distributing.
- **Unfixed (#13, Medium as a process issue):**
  - Dependencies are `>=` ranges with no lockfile, so two builds can ship different code.
  - GitHub Actions are pinned by tag, not by commit.
  - The audit runs on push, not on a schedule, so a new advisory is only noticed at the next push.
  - The local `dist/` bundle was built in an unclean environment and contained `opentelemetry-api 1.45.0`, which has two published CVEs (the code is not reached). CI audits a fresh environment, not the shipped bundle.
  - Fix before paid release: a lockfile with hashes, building only in CI, auditing the built bundle, and pinning actions by commit.

## 7. Static analysis and fuzzing

- **bandit:** 0 open findings. Each kept finding is annotated on its line with a reason (ledger in `gleyde-sentinel/docs/SECURITY_FINDINGS.md`). The one wrong justification (B311 on the DNS id) was fixed (#12a).
- **ruff, pyflakes rules:** found one real bug (#17), fixed with a test, and 14 unused imports, removed. 2 harmless unused variables remain.
- **ruff, security rules:** nothing beyond bandit.
- **detect-secrets:** 27 hits, all reviewed false positives.
- **semgrep:** not run, because its rule packs are downloaded from a host this environment does not allow. **CodeQL:** not set up (that would be a repo-settings change).
- **Fuzzing:**
  - The existing hypothesis suite covers the file-type detection, archive and scanner parsers.
  - Extra targeted runs (2,000 examples per target) covered the DNS TXT parser, the domain normaliser, hostile validly-signed update manifests, TOTP parsing, backup archives and update extraction.
  - Result: no crashes beyond #9 and #14, both fixed. No path escaped the release folder.

## 8. What this review did not do

- No independent human review, no penetration test, no code audit by a security firm.
- Nothing was run on a real Windows or macOS PC (CI runners only), so Windows-specific findings (#6) are argued from documentation.
- No review of the marketing site, Cloudflare setup or the AI chat backend beyond what they *claim* about Sentinel.
- No test against real malware (EICAR and synthetic samples only, by rule).
