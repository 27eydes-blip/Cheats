# What Gleyde Sentinel does (and does not do)

Every feature has one of three labels:

- **Proven (tested):** automated tests exercise it and they pass in CI on Linux, Windows and macOS. Where marked
  "real services", CI installs it as a real background service on GitHub's runner machines.
  *Proven here means proven on test machines and synthetic data, not on a customer's PC.*
- **Built but unproven:** the code exists, but it has never been run for real (for example, never sent a real
  email), or only on one OS.
- **Planned:** no code yet.

Code commit: `40e77b4a` on branch `sentinel/release-candidate`. Rule for every page, prompt, script and email:
**anything not "Proven" must not be offered as working.** Even "Proven" features may only be described as tested,
not as "protection" (see the end of this page).

## Detecting threats

| Feature | Status | Limits to say out loud |
|---|---|---|
| File scanning and scoring: known-bad hashes, the EICAR test file, double extensions, dropper markers, high-entropy files, recent files in odd places, a two-signal rule, allow-list | **Proven** | On **synthetic** test samples only: 24 of 32 held-out samples caught (75%). **No real-world catch rate exists.** Never quote a detection percentage to a customer |
| Suspicious script behaviour (PowerShell/JS/VBS download-and-run patterns, etc.) | **Proven** | Synthetic samples only |
| File-type mismatch (e.g. an .exe named .pdf) | **Proven** | |
| Archive inspection (zip, tar, gzip, nesting limits, Office macros) | **Proven** | 7z, RAR and xz are not opened |
| YARA engine with starter rules | **Proven** | |
| Community YARA rule sets with a false-positive gate | **Proven** on GitHub's clean runner images (0 clean files would be quarantined out of 1.45M macOS, 952k Windows, 716k Linux files) | False positives on real office PCs: **unproven** |
| Automatic rule-set updates | **Proven** (logic) | Off by default |
| Real-time scanning of folders | **Proven**, real services | Scans *after* a file is written. It does **not** block a file from running |
| Scheduled scans (daily / weekly / custom) | **Proven** with simulated clocks and real services | Sleep/wake and reboots: **unproven** |
| Decoy (canary) files that alert when touched | **Proven**, real services on all 3 OSes | On Windows only *writes* to a decoy are detected, not reads |
| Naming the program that touched a decoy | **Proven on Linux.** **Built but unproven** on macOS and Windows | |
| Stopping or blocking ransomware | **Not a feature** | Sentinel warns; it does not block. Never tested against real ransomware (synthetic and EICAR only, by rule) |
| Threat-intel lookups (VirusTotal, ANY.RUN) | **Built but unproven** | Never run against a live account |

## Responding

| Feature | Status | Limits |
|---|---|---|
| Quarantine vault (encrypted) and restore | **Proven**, real services | Hardened in the release candidate against folder-swap attacks on Linux/macOS; weaker on Windows (SECURITY-REVIEW #6b) |
| Vault key from the service key file or an environment variable | **Proven**, real services | |
| Vault key in the OS keychain | **Built but unproven** | Tested only with an in-memory stand-in |

## Alerts

| Feature | Status | Limits |
|---|---|---|
| Alert engine: routing, rate limits, daily digest, retrying outbox, secret redaction | **Proven** (logic) | |
| Email over SMTP | **Built but unproven** | Real TLS tested against a local test server only. **No real email has ever been sent** |
| Email over SendGrid | **Built but unproven** | Mocks only |
| Text messages over Twilio | **Built but unproven** | Mocks only |
| Alert credentials in a root-only file (`sentinel alerts install-credentials`) | **Proven** (tests) | New in the release candidate; not yet exercised by the real-service CI job |

## Website and email-domain checks

| Feature | Status | Limits |
|---|---|---|
| Uptime and response time, every 15 minutes | **Proven, basic**, against real sites in CI | One location: the customer's own machine. If *their* internet is down, their site is reported down (verified offline in this review) |
| Certificate validity and expiry warnings (30/14/7 days) | **Proven** | |
| Security headers on the home page | **Proven** | |
| SPF / DMARC | **Proven** | |
| DKIM | **Proven, partial** | Only about 30 common selector names are tried |
| Outdated software / plugin / CMS alerts | **Planned** | No code |
| Malware scanning of websites | **Not a feature** | Deliberately read-only |

## Reports, dashboard and records

| Feature | Status | Limits |
|---|---|---|
| Monthly client report (PDF/HTML) | **Proven** to generate | Emailing it is dry-run only (see email above). It reports "No issues found" / "Needs attention", not a grade |
| Local dashboard (this computer only, login, CSRF protection, lockout) | **Proven** | |
| User accounts, roles, two-factor login, recovery codes | **Proven** | |
| Tamper-evident audit log, config-change alerts | **Proven** | |
| Audit log fingerprint sent off the machine (weekly email, fleet) | **Proven** (logic) | The email is dry-run only |
| Encrypted backups, restore, data retention | **Proven** | |
| `sentinel status`, `sentinel doctor`, setup wizard | **Proven** | Never tried by a non-technical person |

## Installing, running and updating

| Feature | Status | Limits |
|---|---|---|
| Installers (Linux/macOS script, Windows PowerShell, standalone bundle) | **Proven** on CI runners | **Not code-signed or notarized**: Windows SmartScreen and macOS Gatekeeper will warn. Never installed on a real office PC |
| Background services: install, restart after a crash, uninstall leaving nothing behind | **Proven**, real services (restart: macOS 5 s, Linux 10 s, Windows 25 s) | Reboot and sleep/wake: **unproven** |
| Signed updates with rollback, downgrade and tamper refusal | **Proven** mechanism (CI, throwaway key) | **Not live**: no release key exists, so updates are off |
| Code signing / notarization | **Planned** | No certificates |
| Fleet check-ins and fleet page | **Built but unproven** over the real internet (logic tested, local TLS only) | Off by default. One secret per client, not per machine |
| Turning Sentinel off remotely | **Planned** | Not built. Today: uninstall on the machine (see BETA-PLAN.md) |
| Long-running stability | **Proven** for a 30-minute soak (Linux) and a 2-hour accelerated soak (all 3 OSes, months of simulated time) | Weeks of real time: **unproven** |
| Light on resources | **Measured** (container, idle, 15 min): under 3% of one core in total; 37–95 MB memory per process | About 20 MB/hour of idle disk writes by the file watcher. Not measured on a real PC or under real office load |

## Words that are allowed and words that are not

Allowed, because they are tested: "checks", "scans", "watches", "alerts you" (once email is proven for that
customer), "no issues found in what Sentinel checks".

Not allowed, because nothing proves them: "protected", "secure", "blocks", "stops ransomware", "instant",
"real-time protection", any detection percentage, "20+ checks", text alerts as available, outdated-software alerts,
"powered by Gleyde Sentinel" on any public Shield page.

## Where these claims were checked

| Surface | Result |
|---|---|
| Shield page (`gleyde-security/lib/shield.js` → `shield.html`, home page) | **Fixed** on branch `sentinel/release-candidate-site` (commit `ddda5f2d`): "Protected" → "Checked"; "instant alerts" → "alerts"; grade → status; "20+ checks" → the actual list; outdated-software alerts marked "planned, not built yet"; text alerts "still in testing". Shield stays **"Launching soon"**, early-access list only |
| Pricing summary (HTML + PDF) | **Fixed** on the same branch: the "$149 Ongoing Monitoring" card became "Gleyde Shield (launching soon)", early access |
| AI chat prompt (`lib/chat/prompt.js`) | **OK**: it takes the Shield status from the same source, and already forbids "fully secure" and invented numbers |
| Command Center, caller scripts | **OK**: they make no Sentinel claims |
| Sentinel's own docs (README, SHIELD_OPERATIONS, THREAT_MODEL, SECURITY_FINDINGS) | **Fixed** on `sentinel/release-candidate` |
| Old branches `origin/claude/gleyde-shield`, `origin/claude/overnight-combined-duplicate` | **Not fixed. Do not merge or deploy them**: they show Shield as live and "powered by Gleyde Sentinel" |
| Live site gleyde.com | Older than these branches and has no /shield page; nothing was deployed |
