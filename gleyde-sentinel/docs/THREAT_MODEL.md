# Gleyde Sentinel: threat model

Written as an outside reviewer would read the code, not as a sales document. It says what Sentinel
protects, from whom, where the trust boundaries are, and, just as plainly, what it does **not** defend
against. It is kept up to date as Phase 3C adds features. Sections marked *(3C)* describe controls added
in that phase.

## 1. What Sentinel is

Sentinel is a per-machine agent with these parts:
- a file scanner, run on demand, on a schedule, or by the real-time watcher;
- an encrypted quarantine vault;
- canary (bait) files with a watcher;
- an alert engine (email and SMS);
- a local dashboard;
- an optional fleet check-in to a Gleyde-run fleet server;
- an optional hash lookup with VirusTotal or ANY.RUN.

Each machine runs its own copy, with its own SQLite database and its own key.

## 2. Assets

| Asset | Where | Why it matters |
|-------|-------|----------------|
| Quarantined files | `data_dir/quarantine/*.bin`, Fernet-encrypted | Must never run, leak or be lost. A restore must give back the exact file. |
| Vault key | OS keychain, or `GLEYDE_QUARANTINE_KEY` in the service's environment | Without it the vault cannot be read or restored. Anyone who has it can decrypt the vault. |
| Placeholder key | derived from the vault key | Lets Sentinel recognise its own placeholders, so it never quarantines them. |
| Database (`sentinel.db`) | `data_dir` | Scan history, alerts, canary events, settings, dashboard password hash and sessions. It holds paths and hashes, never file contents. |
| Configuration (`sentinel.toml`) | chosen by the operator | Thresholds, watched paths, alert routing. Holds no secrets: secret-looking keys are refused. |
| Credentials | environment variables only (SMTP, SendGrid, Twilio, VT, ANY.RUN, fleet HMAC secret, dashboard bootstrap password) | Never written to config, database, logs, reports or the dashboard. The redactor runs on everything that is stored or sent. |
| Alert channel | email and SMS to the client's contacts | Alerts must arrive, must not be forged, and must not be sent twice. |
| Dashboard and fleet-server sessions | `sessions` table (hashed tokens) | Whoever holds a session can acknowledge alerts and change watched websites. |
| Audit trail *(3C)* | hash-chained `audit_log` table | Shows what happened and when, and shows if anyone edited it. |

## 3. Attackers

1. **Malware on the client PC, running as the user.** This is the main threat. It can create, rename and
   encrypt files the user can reach, open canaries, flood the watcher with events, and drop hostile files:
   archives (bombs, deep nesting, path tricks), scripts, and files with odd names (bidi overrides, non-UTF-8
   bytes, double extensions). It cannot write to `data_dir` if the service runs as another account. It
   *can* if everything runs as the same desktop user; see §5.
2. **Malware running as administrator or root.** Out of scope for prevention; see §5.
3. **A curious or disgruntled employee** with a normal account on the machine or the office network. They might:
   - try the dashboard, which listens only on 127.0.0.1;
   - guess its password;
   - read reports left in a shared folder;
   - restore a quarantined file to "get their document back";
   - edit the config to stop the scanning of a folder.
4. **A network attacker** on the office LAN or the internet path. Can see and change traffic that is not
   protected. Targets:
   - the fleet check-in, which is HMAC-signed with a timestamp and nonce and sent over https only;
   - alert transports, which use TLS to the providers;
   - the intel lookup, which uses TLS and sends a hash only;
   - the ruleset sync, which pins git commits and checks them against the lock file;
   - the fleet server, which needs TLS when it listens beyond loopback.
5. **A malicious file name or archive** sent to the machine by email or download. This is the same input
   surface as (1), but the attacker cannot run code. All they control is the bytes and the names that
   Sentinel reads.

## 4. Trust boundaries

```
 untrusted file bytes and names --->  [scanner: read-only, bounded, never executes]
                                            |
 untrusted HTTP (localhost) ------->  [dashboard: password (+TOTP 3C), CSRF, Host check, autoescape]
 untrusted HTTP (internet) -------->  [fleet server: HMAC + timestamp + nonce, then a whitelist sanitiser]
                                            |
                                   [SQLite database, vault, config]   <-- trusted only as far as the
                                            |                             OS account that owns data_dir
 outbound: alert text, hashes ----->  providers (SMTP/SendGrid/Twilio), VT/ANY.RUN, fleet server
```

- **File content to the scanner.** The bytes are parsed only by bounded readers: archive limits for
  depth, entries, total bytes, per-member bytes and ratio, plus a deadline; and a 2 MiB text cap for script
  analysis. Nothing is executed, imported or evaluated. YARA runs in worker processes with a timeout.
- **File names to everything else.** Names are shown escaped (Jinja autoescape, ReportLab `escape`, and
  `safe_text` for bidi and controls). They are stored safely even when they are not UTF-8 *(3C)*. They are
  never used to build a shell command.
- **The browser to the dashboard.** It binds to loopback only. It enforces:
  - Host-header and Origin checks (DNS rebinding);
  - CSRF tokens on every POST;
  - argon2 password hashes;
  - a login lockout that doubles each time and is persisted across restarts *(3C)*;
  - strict security headers (CSP without inline script, `X-Frame-Options: DENY`).
- **The internet to the fleet server.** Nothing in the body is parsed before the HMAC over the raw bytes
  checks out. Then come the timestamp window (finite numbers only, *3C*), the nonce replay check, and a
  whitelist sanitiser that bounds types and lengths.
- **Sentinel to outside services.** Only hashes go to the intel services (the file only with an explicit
  `--upload`). Alerts carry paths, hashes and reasons, never file contents. The redactor removes known
  secret values and patterns from all outbound text.

## 5. What Sentinel defends against, and what it does not

### Defends against (with the limits stated)

- **Known and pattern-matched threats in files:**
  - EICAR;
  - blocklisted hashes;
  - tiered community YARA rules;
  - script behaviour (download and execute, encoded launch, persistence, backup deletion, credential theft,
    defence evasion, and in-memory loading *(3C)*);
  - name tricks;
  - type mismatches;
  - macros;
  - nested archives up to a configured depth (default 5, hard cap 8 *(3C)*, with entry, byte and time limits
    shared by all levels); anything deeper is a scoring signal of its own.

  Measured on a synthetic held-out set only; see `EVAL_REPORT.md`.
- **Ransomware-style access to bait files:** canary events with process attribution where the OS allows
  it (fanotify on Linux; open-file polling elsewhere).
- **Hostile archives and names:** bounded memory and time, no crashes, no disk writes. Fuzz-tested in CI.
- **Remote abuse of the fleet channel:**
  - forged check-ins (HMAC);
  - replays (nonce);
  - stale messages (timestamp);
  - oversized bodies;
  - client-ID enumeration (an unknown client and a bad signature get the same answer).
- **Web attacks on the dashboard from a malicious website** the user visits: CSRF, DNS rebinding,
  clickjacking and reflected XSS.
- **Silent tampering with Sentinel's own records** *(3C)*: the hash-chained audit log, the config integrity
  hash and `sentinel audit verify` detect edits, deletions, reordering and truncation, as long as the
  attacker does not also hold the audit key (see below).
- **Losing quarantined files to crashes:** the vault write is atomic, and the original file is removed only
  after the encrypted copy is written and recorded. See the chaos tests *(3C)*.

### Does NOT defend against

- **Administrator or root malware.** It can stop the services, unload fanotify, read the vault key from
  the keychain or the service environment, edit the database, and rewrite the audit chain, because the audit
  key lives on the same machine. Sentinel may *notice* (a watcher-down alert, the fleet server marking the
  machine stale, an audit chain mismatch at the next check) but cannot *prevent* it.
- **Same-account tampering when everything runs as the desktop user.** If the services run as the logged-in
  user, malware running as that user can write to `data_dir`. Install the services as a separate account
  (the default for system installs) to put a real boundary there.
- **Threats with no pattern.** Sentinel does not emulate, sandbox or watch process behaviour at run time.
  New, custom or well-obfuscated malware will often score below the threshold. The held-out catch rate is on
  synthetic samples written by the same person who wrote the logic.
- **Memory-only and fileless attacks** that never write a file Sentinel scans. The 3C in-memory signal only
  helps when the *loader script* is on disk where Sentinel scans it. Code typed or piped straight into memory
  is invisible to it.
- **Network attacks against the client's other systems.** Sentinel is not a firewall, an IDS or an email
  filter.
- **Data theft that does not touch a canary.**
- **A compromised Gleyde fleet server.** Check-ins hold only status (no file names, no contents), but a
  compromised server could show false "all green" pages. Each machine still alerts the client directly.
- **A compromised alert provider account** (SMTP, SendGrid or Twilio). Alerts could be read or suppressed.
- **Physical access or a stolen, unencrypted disk.** The database and config are plain files. Only the vault
  is encrypted. Use full-disk encryption.
- **Supply chain:** a compromised PyPI dependency or a compromised GitHub Actions runner. These are mitigated
  only in part: CI runs pip-audit and produces an SBOM, and the community rule sources are pinned by commit. Update
  manifests *can* be verified (Ed25519, *3C*), but the bundled key file is empty: no release key exists yet,
  so updates are off and releases are not signed. Code signing is wired into CI but has no certificates.

## 6. Residual risks we accept

- Error messages and logs include file paths. Paths can be sensitive, for example a patient's name in a file
  name. They stay on the machine unless an alert is sent, and alerts are sent to the client's own contacts.
- The dashboard has no TLS. It is loopback-only by design. Anyone who can reach 127.0.0.1 on the machine is
  already a local user, and a local user can try passwords: the lockout is per account and client
  *(release candidate)*, so they cannot lock the owner out, but they can keep guessing slowly.
- Sentinel's services run as root / SYSTEM, because they must read every user's files and move them to the
  vault. Quarantine and restore act on folders that users own. The release-candidate review found that a user
  could swap such a folder for a link mid-operation and make root delete or write files elsewhere; this is now
  blocked on Linux and macOS (folders opened from the root without following links). On Windows the folder is
  re-checked instead, which narrows the window but does not close it.
- The quarantine key and alert credentials sit in root / Administrators-only files on the machine
  (`sentinel key install-service`, `sentinel alerts install-credentials`). Anyone with admin rights can read
  them. On Windows the key file's permissions are set at install but not re-checked at load.
- Fleet check-ins are signed with one secret per client, not one per machine: a machine holding the key can
  report as any other machine of the same fleet. Basic and off by default; untested over the internet.
- Website and email checks trust the local DNS resolver. Query ids are unpredictable and answers from other
  addresses are ignored *(release candidate)*, but there is no DNSSEC: an attacker on the network path can
  still forge answers.
- Builds are not code-signed and the update key file is empty, so automatic updates are off. Until a release
  key exists, a client has no way to verify a download other than the published hash.
- One audit key per machine. There is no external append-only store, such as a WORM bucket or a remote log
  server, so tamper *evidence* is local. Fleet check-ins carry the chain head *(3C)*, and the fleet server compares
  each head with the last one it stored and raises an alert if the chain went backwards or was rewritten
  *(3D)*. A machine admin holds the fleet secret, so they can defeat this check; and the fleet server is off
  by default.
