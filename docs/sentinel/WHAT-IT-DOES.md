# What Gleyde Sentinel does (and does not do)

Every feature has one of these labels:

- **Proven on real machines:** used on real office PCs or with real provider accounts, with results written down.
  **Nothing has this label yet.** The field soak ([FIELD-SOAK.md](FIELD-SOAK.md)), the first real alert send
  ([FIRST-REAL-SEND.md](FIRST-REAL-SEND.md)) and an outside security review ([review/](review/README.md)) are what
  would earn it.
- **Tested:** automated tests exercise it and pass. Unless the row says otherwise, that is CI on Linux, Windows and
  macOS (GitHub's runner machines); "real services" means CI installs it as a real background service there.
  *Tested means on test machines and synthetic data, not on a customer's PC.*
- **Built:** the code exists, but the real thing has never happened (for example, no real email has been sent), or
  it ran on one OS only, or only against stand-ins.
- **Planned:** no code yet. **Not a feature:** deliberately not done.

Code: branch `claude/gleyde-sentinel-phase-1-kerh1s` (Phase 1-5 work in commits `726bbcb8`, `dc481fa1`, `115093c1`,
`0eef93e3`, `2975dd7d`), built on the release candidate (`40e77b4a`). Rule for every page, prompt, script and email:
**anything below "Tested" must not be offered as working**, and even "Tested" features are described as tested,
not as "protection" (see the end of this page).

## Detecting threats

| Feature | Status | Limits to say out loud |
|---|---|---|
| File scanning and scoring: known-bad hashes, EICAR, double extensions, dropper markers, high-entropy files, recent files in odd places, a two-signal rule, allow-list | **Tested** | On **synthetic** test samples only: 24 of 32 held-out samples caught (75%). **No real-world catch rate exists.** Never quote a detection percentage to a customer |
| Suspicious script behaviour (PowerShell/JS/VBS download-and-run patterns, etc.) | **Tested** | Synthetic samples only |
| File-type mismatch (e.g. an .exe named .pdf) | **Tested** | |
| Archive inspection (zip, tar, gzip, nesting limits, Office macros) | **Tested** | 7z, RAR and xz are not opened |
| YARA engine with starter rules | **Tested** | |
| Community YARA rule sets with a false-positive gate | **Tested** on GitHub's clean runner images (0 clean files would be quarantined out of 1.45M macOS, 952k Windows, 707k Linux files) | False positives on real office PCs: **not yet measured** (the field soak counts them) |
| Automatic rule-set updates | **Tested** (logic) | Off by default |
| Real-time scanning of folders | **Tested**, real services | Scans *after* a file is written. It does **not** block a file from running |
| Scheduled scans (daily / weekly / custom) | **Tested** with simulated clocks and real services | Sleep/wake and reboots on real PCs: **not yet** (the field soak measures both) |

## Decoy files

| Feature | Status | Limits |
|---|---|---|
| Decoy files that alert when touched | **Tested**, real services on all 3 OSes | On **Windows only changes** to a decoy are caught (write, rename, delete), **not reads** ([DECOYS.md](DECOYS.md)) |
| Believable names by office type (accounting, medical, dental, legal, general), chosen in setup, e.g. "2026 Tax Returns - Client Summary.xlsx", "Patient Billing.xlsx", "Payroll Master.xlsx" | **Tested** | Whether they look believable to a real attacker is a judgement, not a measurement |
| Realistic-looking contents (real .xlsx/.docx/.txt; fake but plausible rows; masked numbers, 555-01xx phones, example.com emails; a "not real data" note in the file properties) | **Tested**, including opening the spreadsheets and documents in LibreOffice | Never real data. Not opened in Microsoft Office in testing |
| Placement in several places (protected folders, Documents, shared/network drives), backdated so they don't look new | **Tested** | Network-drive detection relies on what the OS reports; not tried on a real office file server |
| Rich alerts: decoy name, folder, time (local + UTC), computer, what happened, program and user when known, and what the OS can and cannot tell us | **Tested** | |
| Naming the program and user that touched a decoy | **Tested on Linux** (fanotify, as root; the exact-attribution tests run in the development container, not on CI runners, which are not root). **Built** on macOS and Windows | The alert says "unknown" honestly when the OS doesn't tell us, which is common on macOS and Windows |

## Automatic response (off by default)

Details and honest limits: [RESPONSE.md](RESPONSE.md). It is a **tripwire-based response, not full blocking**: it
acts only after a decoy is touched *and* something else confirms it (a second decoy, or many files changing at once).

| Feature | Status | Limits |
|---|---|---|
| Levels chosen in setup: 1 alert only, 2 + snapshot of recently changed files, 3 + stop the suspect program, 4 + cut the PC off the network | **Tested** (logic, all OSes) | Off by default; **dry run** (logs what it *would* do) is the default once switched on |
| Safety rails: two signals required, never-kill lists (by name and path), PID-reuse check, cooldown, alert sent before isolating, everything in the audit log | **Tested** | |
| Stopping synthetic ransomware (rewrites ~150 files, touches decoys) | **Tested on Linux as root only** (development container): stopped after 8-9 files with several decoys, after 33 files with one decoy + mass changes; same in 3 repeat runs. Normal software (backup, bulk writer, renamer, a person editing a decoy) was never stopped | Skipped on CI runners (needs root/fanotify) and **not run on Windows or macOS**. Files changed before it acts may already be encrypted. **Never tested against real ransomware** (by rule) |
| Network isolation and `sentinel response restore-network` | **Built.** Command lines tested against stand-ins; the Linux ruleset is syntax-checked with `nft -c` | **Never applied for real** on any machine (by rule). Needs admin. Not tried on real Windows or macOS |

## Quarantine

| Feature | Status | Limits |
|---|---|---|
| Quarantine vault (encrypted) and restore | **Tested**, real services | Hardened against folder-swap attacks on Linux/macOS; weaker on Windows (SECURITY-REVIEW #6b) |
| Vault key from the service key file or an environment variable | **Tested**, real services | |
| Vault key in the OS keychain | **Built** | Tested only with an in-memory stand-in |

## Alerts

| Feature | Status | Limits |
|---|---|---|
| Alert engine: routing, rate limits, daily digest, retrying outbox, secret redaction | **Tested** (logic) | |
| Email over SMTP / SendGrid, text messages over Twilio | **Built** | Tested against local stand-in servers only. **No real email or text has ever been sent** from this code |
| `sentinel alerts test-send` (real send, per-channel delivered/failed with the provider's actual response) and `sentinel alerts confirm CODE` | **Built**; logic **tested** against stand-ins | Waiting on the first real send: [FIRST-REAL-SEND.md](FIRST-REAL-SEND.md) |
| `sentinel doctor` warns until a real test send has been confirmed | **Tested** | |
| Loud delivery failures: red dashboard banner, doctor FAIL/WARN when the outbox keeps retrying or failing | **Tested** | |
| Alert credentials in a root-only file (`sentinel alerts install-credentials`) | **Tested** | |

## Website and email-domain checks

| Feature | Status | Limits |
|---|---|---|
| Uptime and response time, every 15 minutes | **Tested, basic**, against real sites in CI | Checked from the customer's own machine: if *their* internet is down, their site is reported down |
| Certificate validity and expiry warnings (30/14/7 days) | **Tested** | |
| Security headers on the home page | **Tested** | |
| SPF / DMARC | **Tested** | |
| DKIM | **Tested, partial** | Only about 30 common selector names are tried |
| Outdated software / plugin / CMS alerts | **Planned** | No code |
| Malware scanning of websites | **Not a feature** | Deliberately read-only |

## Reports, dashboard and records

| Feature | Status | Limits |
|---|---|---|
| Monthly client report (PDF/HTML) | **Tested** to generate | Emailing it is dry-run only until real email is proven. It says "No issues found" / "Needs attention", not a grade |
| "Here's what to fix" list in plain English, ranked Fix today / This month / When you can, with a "For IT" line each | **Tested** (including a jargon check on the wording) | Never read by a real office manager yet |
| "Supporting records" section (access, alerts, backups, audit log, malware protection), labelled as records, not compliance | **Tested** | **Not HIPAA compliance**, and the report says so |
| Local dashboard (this computer only, login, CSRF protection, lockout) | **Tested** | |
| User accounts, roles, two-factor login, recovery codes | **Tested** | |
| Tamper-evident audit log, config-change alerts | **Tested** | An administrator on the machine can rewrite it (documented) |
| Audit log fingerprint sent off the machine (weekly email, fleet) | **Tested** (logic) | The email is dry-run only |
| Encrypted backups, restore, data retention | **Tested** | |
| Proof Report ([PROOF-REPORT.md](PROOF-REPORT.md)): a signed, hash-chained daily coverage record per machine (and on service start/stop); `sentinel proof generate --month` makes a PDF + signed JSON with coverage %, every gap with its date, counts, settings, audit-log heads, a "Needs attention" / "Monitored as expected" status with reasons, and a generated "Limits of this report" section; shareable (no names or paths) and internal editions | **Tested** with simulated 30-day months (Linux in the dev container + CI on 3 OSes) | **Not proven on real machines:** no real month has been recorded and no report key exists yet. Labelled "supporting records", **not** HIPAA, SOC 2 or insurance compliance. An administrator on the machine could forge records (the report says so) |
| `sentinel proof verify` (offline, any computer: signature, report hash, record-chain continuity, every figure recomputed, month-to-month continuity) | **Tested**, including tamper tests: edited number, deleted record, deleted audit entry, swapped-in log, changed signature, trimmed Limits; all FAIL with a reason | Proves the report matches its own signed records, not that the records are true. Needs Sentinel (or its standalone bundle) installed to run |
| `sentinel proof bundle` (several machines' reports into one, from files, no network) | **Tested** | Fleet view of proof reports: **Planned** |
| Report-signing key (Ed25519, separate from the update key; admin-only, never in backups; backup, restore, rotate, lost-key replacement shown openly) | **Tested** (logic) | The key does not exist for any real machine yet |
| Monthly anchoring: email the report code to the owner, write an RFC 3161 timestamp request | **Built**: email is dry-run; the request file is checked with `openssl ts` | Sending it to a timestamp service is a **manual step** (documented), never run from this project |
| `sentinel status`, `sentinel doctor`, setup wizard | **Tested** | Never tried by a non-technical person |

## Installing, running, updating and releasing

| Feature | Status | Limits |
|---|---|---|
| Installers (Linux/macOS script, Windows PowerShell, standalone bundle) | **Tested** on CI runners | **Not code-signed or notarized** yet: Windows SmartScreen and macOS Gatekeeper will warn. Never installed on a real office PC |
| Background services: install, restart after a crash, uninstall leaving nothing behind | **Tested**, real services (restart: macOS 5 s, Linux 10 s, Windows 25 s) | Reboot and sleep/wake on real PCs: **not yet** |
| Code signing (Windows Authenticode, macOS codesign + notarization) | **Built**: CI steps wired in, skipped while the certificates are missing; a `GLEYDE_REQUIRE_SIGNING` switch makes unsigned builds fail once turned on | **No certificates exist**, so it has never signed anything |
| Signed updates with rollback, downgrade and tamper refusal | **Tested** mechanism (CI, throwaway key) | **Not live**: no release key exists, so updates are off |
| Offline release signing (`tools/release_sign.py`: make key, sign, self-verify; `verify_release.py`; `release_readiness.py`) | **Tested** with throwaway keys, including a full rehearsal | The real release key does not exist yet |
| Field-soak harness (`sentinel soak`: samples, crash tests, alert labels, pass/fail report) | **Tested** (synthetic 15-day soak + a live run in a Linux container with real services and real crash tests) | **Not run on a real office PC yet** |
| Fleet check-ins and fleet page | **Built** over the real internet (logic tested, local TLS only) | Off by default. One secret per client, not per machine |
| Turning Sentinel off remotely | **Planned** | Not built. Today: uninstall on the machine (see BETA-PLAN.md) |
| Long-running stability | **Tested**: 30-minute soak (Linux) and a 2-hour accelerated soak (all 3 OSes, months of simulated time) | Weeks of real time on real PCs: **not yet** |
| Light on resources | **Measured** in a container (idle, 15 min): under 3% of one core in total; 37-95 MB memory per process | Not measured on a real PC under office load (the field soak does this) |

## Security review

| Item | Status |
|---|---|
| Internal adversarial review with fixes ([SECURITY-REVIEW.md](SECURITY-REVIEW.md)) | Done, by an AI agent reviewing its own team's work. **Not independent** |
| Package for an outside reviewer: architecture, threat model, what runs as admin, keys and vault, known limits ([review/](review/README.md)) | Written |
| Independent human security review / penetration test | **Not done.** Needed before paid release |

## Words that are allowed and words that are not

Allowed, because they are tested: "checks", "scans", "watches", "decoy files that alert you when touched",
"alerts you" (only once a real test send is confirmed for that customer), "no issues found in what Sentinel checks",
"supporting records".

Allowed only with the qualifier, and only once the owner has run it in dry-run first: "can automatically stop a
program that trips decoy files and changes many files at once (tested on Linux)".

Not allowed, because nothing proves them: "protected", "secure", "blocks", "stops ransomware", "prevents
ransomware", "instant", "real-time protection", "HIPAA compliant" (or "helps you comply"), any detection
percentage, "20+ checks", text alerts as available, outdated-software alerts, "signed" or "verified publisher",
"powered by Gleyde Sentinel" on any public Shield page.

## Where these claims were checked (release candidate)

| Surface | Result |
|---|---|
| Shield page (`gleyde-security/lib/shield.js` → `shield.html`, home page) | **Fixed** on branch `sentinel/release-candidate-site` (commit `ddda5f2d`): "Protected" → "Checked"; "instant alerts" → "alerts"; grade → status; "20+ checks" → the actual list; outdated-software alerts marked "planned, not built yet"; text alerts "still in testing". Shield stays **"Launching soon"**, early-access list only |
| Pricing summary (HTML + PDF) | **Fixed** on the same branch: the "$149 Ongoing Monitoring" card became "Gleyde Shield (launching soon)", early access |
| AI chat prompt (`lib/chat/prompt.js`) | **OK**: it takes the Shield status from the same source, and already forbids "fully secure" and invented numbers |
| Command Center, caller scripts | **OK**: they make no Sentinel claims |
| Sentinel's own docs (README, SHIELD_OPERATIONS, THREAT_MODEL, SECURITY_FINDINGS) | **Fixed** on `sentinel/release-candidate` |
| Old branches `origin/claude/gleyde-shield`, `origin/claude/overnight-combined-duplicate` | **Not fixed. Do not merge or deploy them**: they show Shield as live and "powered by Gleyde Sentinel" |
| Live site gleyde.com | Has no /shield page; nothing was deployed |

The new features (decoy profiles, automatic response, fix list, supporting records, signing, soak) are **not
mentioned on any website surface**, and should not be until they reach at least "Tested" for the OS the customer uses.
