# Phase 3D

Branch `phase-3d`, from `phase-3c` (0421de33). Not merged to main. Unattended run: decisions are logged here.
Everything "real" below ran on GitHub-hosted runners (fresh Ubuntu, Windows Server and macOS installs with real
internet), driven by new CI jobs. Only EICAR and synthetic files; alerts to the dry-run transport; throwaway keys.

## SUMMARY

Every CI job green on dede8930 (23 jobs: tests on 3 OSes x 2 Pythons, security, builds, services, real
network, update path and clean-system FP on 3 OSes, 30-min soak) and on the 2-hour nightly soak (c2d6781d,
3 OSes). On ccfd231a (shipped rule lists, this log) 22 of 23 jobs passed. The security job failed: the
secrets gate read the rule name `FVEY_ShadowBroker_Auct_Dez16_Strings` in the shipped list as a
high-entropy string. I checked it (its SHA-1 matches the flagged hash) and added it to the reviewed baseline
as a false positive. On 2a9baaba (that fix) all 23 jobs are green. Nothing is BLOCKED.
Not merged to main.

**Local suite:** 30 full runs, 28 passed (995 passed, 1 skipped) and **2 failed one test each**. I did not
capture which test either time; a further 12 runs set up to save a failure's output all passed. It has not
shown up in CI. 15 runs of the likeliest file
(`tests/test_ops_3a.py`, timing tests) all passed. It is probably a timing flake, but **the cause is
unknown** and it is not fixed.

**Item 1, real services (systemd, Task Scheduler, launchd; real installer, root/Administrator):** all three
pass every step (heartbeats, canary alert, EICAR quarantined in ~6 s, restart after kill in 5-10 s, doctor
with no FAIL, uninstall leaves nothing). The first run failed on Linux and Windows and found real bugs:
- services had no quarantine key (Linux), or silently made a second key the operator never saw (Windows,
  macOS);
- Task Scheduler never restarted a killed watcher;
- installer upgrades did not restart services.

All fixed. **Still weak:** on Windows a canary READ is not detected, only a write (NTFS last-access
updates are off on the runner, as on many machines).

**Item 2, false positives on real clean systems (final run):**

| | Linux | Windows | macOS |
|---|---:|---:|---:|
| files scanned | 716,360 | 951,867 | 1,455,468 |
| files with any score | 456,491 | 134,825 | 80,262 |
| would be quarantined, before / after the full-scan gate | 2 / **0** | 1 / **0** | 2 / **0** |
| scan time | 22 min | 58 min | 47 min |
| rules disabled and shipped | 5 | 7 | 3 |

- The first runs would have quarantined 6 (Linux) and 43 (Windows) clean system files. Fixed with general
  logic, not per-file exceptions:
  - behaviours must be co-located;
  - dropper words must cluster;
  - weak signals are capped below quarantine in admin-only install folders;
  - `.psd1` is no longer read as a script;
  - any YARA rule matching a clean system file is disabled with evidence.
- A CI job fails if a clean-system quarantine ever appears.
- Noisiest checks: `recent_executable` and `high_entropy`; they score but never quarantine alone.
- **This cost detection, measured:** on the synthetic corpus, Linux's list drops TRAIN quarantines 26 -> 23
  of 31. One-line PowerShell download-and-run scripts are now flagged at 55, not quarantined, because the
  PowerShell cradle rule matched Microsoft's own PowerShell modules. Malware dropped by an admin into Program
  Files or /usr that only trips weak heuristics is flagged, not quarantined. A dropper that pads more than
  2 KB between download and run is no longer "download and execute".
- The first macOS "pass" was invalid (the scan reached Sentinel's own rule files through
  `/System/Volumes/Data` and disabled 706 rules); caught, fixed, re-run.

**Item 3, real network:**
- example.com, github.com and cloudflare.com pass on all three OSes.
- What the real internet showed that mocks missed:
  - a filtering DNS resolver looks like "no SPF/DMARC" (now reported as unknown);
  - Windows DNS servers were never found;
  - example.com answers a DKIM record for every selector (a wildcard; it was reported as ~20 keys);
  - macOS DNS checks take 31-46 s per domain (not fixed).
- Real SMTP with STARTTLS and real fleet TLS on localhost pass (untrusted certificate, wrong host name,
  refusing proxy, dead proxy).
- Found: Python 3.13 rejects certificates without key identifiers.
- Found: **alert email stalled on macOS because smtplib's EHLO name does a reverse-DNS lookup**; it now
  sends the plain host name.

**Item 4, updates and the audit chain:**
- An installed build on each OS checks, verifies, applies, runs (CLI, launcher, all services), rolls back,
  refuses a tampered manifest and an untrusted server. Throwaway key and CA made in CI; nothing real signed
  or published.
- Real installs found three product bugs no mock could:
  - **no Linux or macOS release could ever be applied**: the updater refused the symlinks every PyInstaller
    bundle contains;
  - **macOS services stayed down after an update while `update apply` reported success** (launchd
    bootout is asynchronous);
  - setup's closing health check showed FAIL for services it had just started.
- Fleet check-ins carry the audit chain head. The fleet server raises a critical alert on a head that goes
  backwards, repeats with different content, or cannot be reconciled. A fully rewritten and validly
  re-signed local chain is caught.
- `sentinel audit anchor` emails the head weekly when configured; tested with the dry-run transport only.
- docs/RELEASE_PROCESS.md covers the offline key; **the real key ceremony has never been run**.

**Item 5, memory:**
- The 3C creep (117 -> 133 MB) was mostly the soak measuring itself: its placeholder check never matched,
  so its folder grew and every round scanned more.
- Two product causes were also fixed:
  - audit verify loaded the whole log on every check-in and health check (now paged: 100,000 entries in
    0.6 s at 32 MB);
  - the dashboard rendered every scan and quarantine row ever kept (now 200 per page).
- After: the 2-hour nightly is flat on all three OSes (max rise after warm-up 2.5-3.4 MB; bound 48 MB).
  The final 30-minute soak went 116.0 -> 117.1 MB after warm-up; 3C's went 88 -> 140.
- **Still weak:** check-in time grows linearly with the audit log (memory doesn't): 40 ms -> 530 ms at
  ~40,000 entries.
- The scheduled 02:17 nightly will only fire once the workflow is on main. Until then it runs on pushes
  that change it or the soak.

**Also fixed on the way:** a two-factor test that flaked across a 30-second code step on a slow runner.

**Final CI:** all 23 jobs green on 2a9baaba (run 47522813054), including services, update path, real
network and clean-system FP on all three OSes, security, and the 30-minute soak. The only later commit
changes this log alone.

**What CI cannot prove and only a real client pilot or an outside tester can:**
- the detection rate against real malware (the corpus is synthetic; "26 of 31" says nothing about the wild);
- false positives on real client machines: the clean systems were GitHub runner images (developer
  toolchains, days old, no Office, no line-of-business apps, no other security product);
- behaviour across reboots, sleep/wake, OS updates and weeks of real time (a 2-hour accelerated soak is not
  that);
- whether alert email reaches a real inbox (no real email was sent);
- whether a non-expert can install and run it;
- whether the audit anchor and fleet alerts are noticed by a person;
- how a capable attacker who knows these rules (padding, admin-folder drops, stopping check-ins) fares
  against it.

This is evidence that the product runs and stays quiet on three real, clean OS installs. It is not evidence
that it protects anyone.

## Item 1: real services on real operating systems

New CI job `services / <os>` (`packaging/service_e2e.py`). It installs the bundle from the `build` job
with the real installer (`install.sh --answers`, `install.ps1 -Answers`) and the real service managers
(systemd, launchd, Task Scheduler), as root / Administrator, then drives the installed services from
outside:
1. waits for heartbeats from all three services;
2. reads a canary, falling back to writing one;
3. drops EICAR into the watched folder;
4. kills the file watcher with SIGKILL / `taskkill /F`;
5. runs `sentinel doctor` with none of the installer's environment;
6. checks that the vault's key fingerprint equals the key given to the installer;
7. uninstalls and looks for leftover units, plists, tasks, processes, program files and the launcher.

**First run (1d588c9c): Linux and Windows failed, macOS passed.** What the real machines showed:

| Bug | Platform(s) | What happened |
|---|---|---|
| Services had no quarantine key | Linux | Services get no environment variables, and a headless root has no keychain. The file watcher DETECTED EICAR but could not quarantine it; doctor (service view) said FAIL `key`. |
| Services made their own key | Windows and macOS | Quarantine worked, but the services, running as SYSTEM / root, silently created a NEW key in their own keychain. The key the installer was given (and the operator backed up) was not the key protecting the vault. Nothing reported it; the mocked tests could not see it. |
| Killed watcher not restarted | Windows | `taskkill /F` killed the file watcher and Task Scheduler's `RestartOnFailure` did nothing. RestartOnFailure covers a task that fails to *start*, not a process that dies later. |

Fixes:
- **Service key file.** Location: `/etc/gleyde-sentinel/quarantine.key` (Linux and macOS, 0600 in a 0700
  folder) or `%ProgramData%\Gleyde Sentinel Keys\quarantine.key` (folder ACL: SYSTEM and Administrators
  only, set before the key is written).
  - `setup` writes it whenever it installs system services. So does the new `sentinel key install-service`.
  - The keystore looks it up after `$GLEYDE_QUARANTINE_KEY` and before the OS keychain, so services never
    mint a second key while it exists.
  - It refuses to overwrite a different key, and refuses a file readable by others or not owned by root.
  - It is kept away from the vault (state folder) on purpose, and uninstall keeps it, like the vault.
  - Decision: a root-only file rather than systemd `EnvironmentFile=`. The file works the same on all three
    platforms, and doctor and the CLI (as root) see the same key the services see.
- **Windows restart:** a one-minute repeating `TimeTrigger` with `IgnoreNew`. It is a no-op while the task
  runs and starts it again within a minute after a kill.
- The e2e now asserts the vault key fingerprint equals the installer's key.

**Second run (012f448c): all three passed every step.**

| Step | Linux (Ubuntu, systemd) | Windows (Server, Task Scheduler) | macOS (launchd) |
|---|---|---|---|
| heartbeats | all 3; canary watcher in fanotify-permission mode | all 3; canary in poll mode | all 3; canary in poll mode |
| canary | READ seen (`opened` by `python`, 2 s), critical alert | **read NOT seen**: only a write was seen (after 60 s), critical alert | read seen via atime (4 s), critical alert |
| EICAR in watched folder | quarantined in 6 s, placeholder left, high alert | quarantined in 6 s | quarantined in 6 s |
| vault key = installer's key | yes | yes | yes |
| restart after kill | 10 s (systemd Restart=always) | 10 s (the repeating trigger) | 5 s (launchd KeepAlive) |
| doctor, service view | no FAIL; WARN rules.age, alerts.email, alerts.sms (dry-run transports, no ruleset synced) | no FAIL; same WARNs | no FAIL; same WARNs |
| uninstall leftovers | none | none | none |

- Not fixed, stated plainly: on the Windows runner a canary READ was not detected, only a write. The Windows
  watcher polls last-access times, and NTFS last-access updates are commonly disabled; this was already in
  the service notes and is now measured.
- Also fixed on the way:
  - The installers' upgrade path re-ran `service install`. That does not restart a running systemd unit,
    fails on a loaded launchd job, and is ignored by a running scheduled task. It also forgot the file
    watcher.
  - The new `sentinel service reinstall [--configured]` stops and re-creates every installed (or
    configured) service on the running executable. Both installers' upgrade paths use it. So do
    `update apply` and `update rollback` (item 4).

## Item 2: false positives on real clean operating systems

New CI job `clean-system FP / <os>` (`tools/clean_system_fp.py`). On each runner, as root / Administrator:
1. syncs the community rulesets and runs the existing gates (`rules fpcheck` on community and starter
   rules) against a sample of the system (60,000 files per root);
2. runs a full scan with the active ruleset over the real system folders;
3. **(added after the first run)** applies the gate to the WHOLE scan: every YARA rule that matched any clean
   system file is disabled for that platform, with its evidence;
4. fails if any clean system file would still be quarantined, or if fewer than 1,000 files were scanned.

Roots: Linux `/usr /opt /var/lib/dpkg /snap`; Windows `C:\Windows`, `C:\Program Files`,
`C:\Program Files (x86)`, `C:\hostedtoolcache`, `C:\tools`, `C:\Strawberry`; macOS `/System /Applications
/Library /usr /opt`.

### First run (323d27f5 code): the gate failed on Linux and Windows; macOS ran out of time

| | Linux (Ubuntu) | Windows (Server) | macOS |
|---|---:|---:|---:|
| files scanned | 707,180 | 951,857 | ~2.9 million, then cut off by the 2 h job limit in /opt |
| scan time | 2,032 s (348 files/s) | 4,568 s (208 files/s) | 5,883 s before the cut |
| files with any score | 456,492 | (see run log) | 220,096 before the cut |
| **would be quarantined** | **6** | **43** | no report (timed out) |
| sampled gate: rules disabled | 1 starter (PowerShell_Download_Cradle) | 1 community (SUSP_certificate_payload) + starter | 30 community |

Noisiest checks on Linux: `recent_executable` 437,306 files (the runner image is days old: everything is
"recent"), `high_entropy` 54,399, `archive:executable_member` 2,940.

What the 49 would-be quarantines were, and what changed (general logic only; nothing fitted to a file):

| Cause | Examples (real clean files) | Fix |
|---|---|---|
| YARA rule the sampled gate never saw | ShadowBroker strings rule on `pydantic_core*.so` (Linux, 2); LockBit rule on `MRT.exe`, Microsoft's own removal tool (Windows) | The gate covers the whole scan: any YARA rule matching a clean system file is disabled for that platform with evidence, and shipped in `sentinel/data/clean_system_disabled.json`. |
| Two behaviours in unrelated parts of a big script | Az.StackHCI `stackhci.ps1` (386 KB): agent download in one function, scheduled task 15 KB away | Behaviours combine only within 8 KB of each other; a download and a run must be within 2 KB to be "download and execute". |
| Dropper words spread through a bundle | 1 MB workflow JS bundles; Cosmos DB Data Explorer chunks | Dropper markers count only when clustered within 4 KB. |
| Weak signals on installed software | Windows screensavers in System32 (`.scr` + entropy); PE icon files in `C:\Windows\Installer`; Microsoft AJAX libraries and Visual Studio wizard scripts (clustered ActiveX/XMLHTTP words + "modified 5 days ago"); Azure VM agent `.wsf` scripts | In admin-only install folders (Windows: SystemRoot and Program Files minus the user-writable folders inside Windows; POSIX: a system root AND root-owned, not group/other-writable), weak heuristics flag for review (score capped at 69) but never quarantine. A decisive finding (hash, EICAR) or two strong independent signals (YARA, co-located behaviours) still do. |
| A data file read as a script | `Microsoft.PowerShell.Management.psd1` (7 copies): its export list names New-Service and Clear-EventLog | `.psd1` is no longer analysed as a script: PowerShell data files are a restricted language and cannot run commands. |

Trade-offs, stated plainly:
- The protected-location rule means malware that an attacker with admin rights drops into Program Files or
  /usr, and that only trips weak heuristics, is flagged at 69 (review) instead of quarantined.
- Co-location means a dropper padded with more than 2 KB between its download and its run is not
  "download and execute". Padding is cheap, so this costs real detection.
- Disabling every YARA rule that matches any clean system file is the brief's rule. It removes rules that
  would catch real malware too (the LockBit rule on MRT.exe is a real rule matching Microsoft's own
  signature data).

### Final run (dede8930, all three OSes)

| | Linux (Ubuntu) | Windows (Server 2025) | macOS (26, arm64) |
|---|---:|---:|---:|
| files scanned | 716,360 | 951,867 | 1,455,468 |
| scan time | 1,309 s (547 files/s) | 3,469 s (274 files/s) | 2,845 s (512 files/s) |
| files with any score | 456,491 | 134,825 | 80,262 |
| would be quarantined before the full-scan gate | 2 | 1 | 2 |
| **would be quarantined after it (must be 0)** | **0** | **0** | **0** |
| rules disabled for the platform (sampled gates + full scan) | 5 | 7 | 3 |

- Linux, the 2 left: `_pydantic_core*.so` (aws-sam-cli and the Python toolcache) matched the community rule
  `FVEY_ShadowBroker_Auct_Dez16_Strings`; the full-scan gate disabled it with that evidence.
- Windows, the 1 left: `C:\Windows\System32\MRT.exe` (Microsoft's Malicious Software Removal Tool, which
  carries other malware's signatures) matched `MAL_RANSOM_LockBit_Apr23_1`; disabled with that evidence.
- Noisiest checks, Windows: `high_entropy` 92,429 files, `recent_executable` 45,247, `type_mismatch`
  8,467, `archive:executable_member` 2,963, `dropper_markers` 342; behaviours: download-execute 15,
  persistence 13, backup deletion 1 (all below the threshold after co-location and the protected-location
  cap). Linux: `recent_executable` 437k (runner image days old), `high_entropy` 54k.
- **The first macOS "pass" was invalid**: 369 before the gate, 0 after, but 706 rules disabled. `/System`
  contains `/System/Volumes/Data`, the whole data volume, so the scan reached the job's own ruleset folder
  (rule source text and `rules_index.json`) and the checkout. Every rule matched its own source and was
  disabled. Fixed (c2d6781d): skip folders are compared by device and inode, so a folder is skipped under
  any name that reaches it, and the tool skips its data folder, the checkout and `/System/Volumes/Data`
  (on macOS, `/Applications` and `/Library` are still scanned through their own paths). A real user on a Mac
  who scans `/` would have hit this too: their own Sentinel data folder would be scanned twice.

Shipped per-platform lists: `sentinel/data/clean_system_disabled.json`, each rule with up to 5 clean files
as evidence:
- Linux: PowerShell_Download_Cradle (starter), FVEY_ShadowBroker_Auct_Dez16_Strings, two Log4j rules
  (`EXPL_Log4j_CVE_2021_44228_Dec21_Soft`, `EXPL_Log4j_CallBackDomain_IOCs_Dec21_1`: CodeQL's own Log4j test
  queries), Suspicious_PowerShell_WebDownload_1.
- Windows: PowerShell_Download_Cradle (17 clean scripts: vcpkg-init.ps1, PowerShell 7 help), Known_Bad_Tool_Strings
  (`C:\Windows\Panther\WaSetup.xml`), Packed_UPX_Executable (ImageMagick's `PathTool.exe`),
  SUSP_certificate_payload (an OpenSSL test certificate), the same two Log4j rules (CodeQL), and
  MAL_RANSOM_LockBit_Apr23_1 (MRT.exe).
- macOS: PowerShell_Download_Cradle (starter; 10 files in Microsoft's PowerShell 7 install),
  CobaltStrike_C2_Host_Indicator (Apple's own `Foundation.framework/.../URL.loctable` and a Tcl `Dav.xotcl`:
  the 2 files that would have been quarantined before the gate), SUSP_Claude_Refusal_Magic_String_Jan26
  (a Homebrew pkgconf `CONTRIBUTING.md`).
- The macOS file count (1.46 million) is half the invalid run's 3 million: that run walked the data volume
  twice. Noisiest on macOS: `recent_executable` 42,374, `high_entropy` 37,872, `archive:executable_member` 487,
  `dropper_markers` 47, behaviour persistence 7, download-execute 2.

**The cost of the shipped lists, measured** (`tests/test_clean_system_3d.py`, same synthetic corpus, Linux
list): TRAIN quarantines fall **26 -> 23 of 31**. Three one-line PowerShell download-and-run samples
(`cradle.ps1`, `run.bat`, a `.tar.gz` holding one) drop from 95 to 55 (flagged for review, not
quarantined), because the starter rule PowerShell_Download_Cradle is switched off: it matched Microsoft's own
PowerShell modules on all three clean OSes. Held-out: 24 of 32 either way; one held-out clean sample drops
from 40 to 0. This is the brief's rule (a rule that hits clean system files is disabled) and it costs real
detection of the most common PowerShell dropper shape. `[rules] clean_system_list = false` turns the list off.
`sentinel eval` measures rules as written (the list differs per OS) and says so in its report.

CI check: the `clean-system FP` job fails if any clean system file would still be quarantined after the
gate, or if fewer than 1,000 files were scanned. It runs on every push.

## Item 3: real network paths

### Website monitor against the real internet (`real network / <os>`, `tools/webmon_live.py`)
example.com, github.com and cloudflare.com, with only the monitor's own read-only checks: GET/HEAD of `/`, a
TLS handshake, and DNS TXT/SOA lookups. It asserts stable facts: each site is up, the certificate is valid
and not about to expire, HTTP redirects to HTTPS where it should, HSTS is present where expected, SPF and
DMARC are the known values, and (since the fix below) no DKIM key is claimed for example.com, which sends no
email.

Result on the first real run (c8ae79ea): all three domains passed on all three OSes. Measured, not just mocked:

| | Linux | Windows | macOS |
|---|---|---|---|
| example.com | up, 33 ms, cert 79 days, no security headers, SPF -all, DMARC reject | up, 204 ms, same | up, 31 ms, same |
| github.com | up, HTTPS redirect, HSTS, cert 53 days, SPF ~all, DMARC reject | same | same, but 46 s for the DNS checks |
| cloudflare.com | up, 1 redirect, all 6 headers, cert 58 days, SPF -all, DMARC reject | same | same, 31 s for the DNS checks |
| DNS servers used | 127.0.0.100, 127.0.0.53, 168.63.129.16, then 1.1.1.1, 8.8.8.8 | 168.63.129.16 (read from PowerShell), 1.1.1.1, 8.8.8.8 | 192.168.64.1, 1.1.1.1, 8.8.8.8 |

What the real internet showed that the mocks missed, and the fixes:
1. **A filtering resolver looks like a missing record.** The build sandbox's DNS answered NOERROR with no
   records for every TXT query, so the monitor told the owner their domain was "not protected" (false
   alarm). Mocks always answered truthfully. Now an empty answer is trusted only if the zone's SOA is
   visible; otherwise the verdict is "unknown: the DNS server in use is filtering".
2. **Windows DNS servers were never found.** There is no resolv.conf on Windows, so the monitor used only
   the public fallbacks. They are now read from PowerShell (`Get-DnsClientServerAddress`, in `netinfo.py`;
   webmon itself still runs no subprocess).
3. **DKIM wildcards.** example.com answered a DKIM record for every selector name tried (about 20), and the
   monitor reported them all as keys. Any TXT containing `p=` counted. Now records are parsed: an empty `p=`
   is a revoked key (RFC 6376), and one random selector name is probed; if it answers too, the domain
   publishes a wildcard and no key is claimed.
4. **macOS DNS is slow for these lookups** (31-46 s per domain against about 1 s elsewhere). The checks are
   sequential, about 25 TXT queries per domain. Not fixed: it is correct, just slow; noted as weak.

### Real SMTP and real fleet TLS on localhost (`tests/test_real_tls_3d.py`, every test job, all OSes)
- A real SMTP server (socketserver) offering STARTTLS with a throwaway certificate from a throwaway CA, and
  the real transport with `[alerts] smtp_ca_file` (new; verification stays on). Tests: delivery; TLS on
  before AUTH and before any message; an untrusted certificate refused; a server without STARTTLS gets
  nothing in clear; a missing CA file is a delivery error.
- The real fleet server under uvicorn over HTTPS with a throwaway certificate (`[fleet] ca_file`, new).
  Tests: a check-in; an untrusted certificate refused; a wrong host name refused; a proxy that refuses
  CONNECT; a dead proxy; a check-in through a working CONNECT proxy.
- Twilio stays mocked, as the brief says.

What real machines showed here:
1. **Python 3.13 rejects certificates without Authority/Subject Key Identifiers**
   ("Missing Authority Key Identifier"). The throwaway CA now adds them. A client using a private CA made by
   an older tool would hit the same error; the message is passed through unchanged.
2. **Python 3.11 sends `CONNECT … HTTP/1.0`**, 3.12+ sends HTTP/1.1. The test proxy accepts both.
3. **macOS: the SMTP server never received EHLO within 10 s.** smtplib's default EHLO name is
   `socket.getfqdn()`, a reverse DNS lookup made after the server's greeting, and it stalled on the macOS
   runners. On a real Mac with slow reverse DNS that drops alert email at any server with a short greeting
   timeout. **Fixed in the product**: the transport sends the plain host name (no DNS), and falls back to
   `[127.0.0.1]` if the host name is not a valid EHLO name.

## Item 4: updates and the audit chain

### Installed builds update and roll back (`update path / <os>`, `packaging/update_e2e.py`)
- The installers' layout is the update layout: the base release in the install folder, `releases/<version>/`
  next to it, and a `current` pointer that the base executable follows (only folders under `releases/` are
  followed). A bundle install needs no update config.
- `update apply` and `update rollback` restart the services on the active release (`service reinstall`);
  rollback can return to the base release.
- The CI job, on each OS, as root / Administrator:
  1. makes a throwaway Ed25519 release key and a throwaway TLS CA inside the job (the private key never
     leaves the runner and is never committed);
  2. builds and installs the OLD build (0.1.0) with its services;
  3. builds the NEW build (0.1.1), signs a manifest for it and serves it on https://localhost;
  4. drives the installed build: `update check` -> `update apply` -> the base executable, the launcher on
     PATH and all services run the new release -> `doctor` -> `update rollback` -> the old version runs and
     the services are back on it -> a manifest changed after signing is refused -> a server whose
     certificate is not trusted is refused.
- `docs/RELEASE_PROCESS.md`: making the real offline release key (on an offline machine, never in the
  repository or CI), signing with `tools/sign_manifest.py`, publishing, rotating the key. Nothing was signed
  with a real key and nothing was published.

What the real installed builds showed, run by run:

| Run | Linux | Windows | macOS | Cause, fix |
|---|---|---|---|---|
| 0aa7edce .. c8ae79ea | fail | fail | fail | The job's own `ls` glob under pipefail (CI bug). Fixed with a Python glob. |
| c2d6781d | fail | fail | fail | Setup exits non-zero while a step is TODO; the job set no dashboard password (CI bug). The same runs showed **setup's closing doctor reporting FAIL for services it had started seconds earlier** (no first heartbeat yet): fixed in the product, setup now gives just-installed services up to 45 s. |
| 9ab17361 | fail | **pass** | fail | **Product bug: the updater refused every link in a release archive.** PyInstaller bundles on Linux (shared-library aliases) and macOS (the `Python` framework link) contain symlinks, so no real Linux or macOS release could ever be applied. Windows zips have none. Fixed: links whose target stays inside the release folder are kept (checked on the text and again after resolving, so a chain of links cannot leave); absolute, escaping and device entries are still refused; hard links become copies; links are made after every file. |
| fd7ef139 | **pass** | pass | fail | **Product bug: macOS services stayed down after `update apply`, and it still exited 0.** `launchctl bootout` returns before launchd has removed the job, and the immediate `bootstrap` failed with 5 (Input/output error). Fixed: bootstrap retries codes 5 and 37 for up to 20 s; apply and rollback exit non-zero if the services did not all restart. |
| 6019dcd2 | **pass** | **pass** | **pass** | On macOS the log shows 10 bootstrap retries before launchd accepted the job, so the retry is needed on a real Mac. |

Steps passed on each OS in the last run: installed 0.1.0 found 0.1.1 (signed manifest over TLS), applied it;
the base executable, the launcher on PATH and all three services ran 0.1.1; doctor had no FAIL; rollback;
0.1.0 and its services ran again; a manifest changed after signing was refused; a server with an untrusted
certificate was refused; uninstall left nothing behind.

None of these three product bugs could be seen by the mocked tests: they need a real PyInstaller bundle, a
real launchd and a real setup run against real services.

### The audit chain head leaves the machine
- Every fleet check-in carries the chain head (id and hash) plus the hashes at the ids recently reported.
- The fleet server stores the heads per machine and raises a CRITICAL alert when a machine's head:
  - goes backwards (lower id than stored);
  - repeats an id with a different hash;
  - moves forward but the new chain no longer has the stored hash at the stored id (cannot be reconciled).
- Test (`tests/test_audit_anchor_3d.py`): the whole local chain is rewritten and validly re-signed, so local
  `audit verify` PASSES, and the fleet server still raises the critical alert at the next check-in.
- `sentinel audit anchor [--send]`: prints the head, or emails it to `[audit] anchor_to`; the scheduler
  sends it weekly when that is set. `sentinel audit verify --anchor ID:HASH` checks the chain against a head
  kept elsewhere (the email, or the fleet server).
- Limits, plainly: someone with admin rights on a machine that has no fleet server and no anchor email can
  still rewrite the whole chain undetected. The anchor email only helps if someone reads it or keeps it
  somewhere the attacker cannot reach. The fleet server only sees what the machine reports: an attacker who
  controls the machine before its first check-in, or who stops it checking in, is not caught by this
  (a silent machine is a separate "missed check-in" alert).

## Item 5: long-run stability

### The memory creep (117 -> 133 MB in the 3C 30-minute soak): what it was
Method, in order:
1. **tracemalloc** (`soak.py --tracemalloc`, baseline after warm-up): Python's own heap grew about 2.3 MB,
   of which 1.9 MB was a single block, the interned-string table resizing once (pathlib interns path
   parts; checked: the strings are freed, refcount 3, so not a leak). The rest of Python's heap was flat.
   So most of the RSS growth was not Python objects.
2. **glibc**: `MALLOC_ARENA_MAX=2` changed nothing. `malloc_trim(0)` before each sample (`--trim`) lowered
   the level by about 18 MB (allocator retention) but not the slope: still about 1 MB per 100 rounds, all
   anonymous memory (`RssAnon`).
3. **Component runs** (`--skip scan|web|fleet|audit`): every variant still grew; none alone explained it.
4. **Micro-loops**: the scanner alone was flat; `run_scan` plateaued at about 3 MB (SQLite page cache).
   `fleet.build_payload` and the alert health check both called `audit.verify`, which loaded the whole,
   never-trimmed audit log into a list of dicts on every call.
5. **Per-part timing** (`ms_per_round` in every sample) showed scan time per round rising 42 -> 245 ms. The
   soak's folder was growing: 20 -> 411 files in 8 minutes.

Causes found:
- **The soak harness's own bug (most of it).** Quarantine placeholders are 68 bytes, exactly the size of the
  EICAR string, so the soak's "tidy placeholders" test (size differs from EICAR) never matched. Placeholders
  piled up, and every round rescanned more files and stored more results. The 3C soak measured its own
  growing workload. Fixed (compare content), and the soak now fails if quarantine stops working or its folder
  keeps growing.
- **Product: audit verify held the whole log in memory**, on every fleet check-in and every health check.
  Fixed: it pages through 2,000 rows at a time, so memory is flat: 100,000 entries verify in 0.6 s at
  32 MB RSS. It also reads the head anchor before the entries, so an entry appended mid-check is not a false
  "truncated". The 3C tamper tests re-run with 2-row pages.
- **Product: the scan-history and quarantine pages rendered every row ever kept** (the vault only grows).
  Fixed: keyset pages of 200.
- Considered and rejected: verifying only the entries after a checkpoint (with a full walk every 6 hours).
  It made the per-check-in cost flat, but delayed the critical alert for an edited old entry by up to
  6 hours, weakening a 3C guarantee. At realistic log sizes (0.6 s per 100,000 entries) it is not needed.

Before and after (RSS in MB, local 4-CPU container, same harness settings except the fixes):

| minute | 0 | 2 | 4 | 6 | 8 | 10 | 12 | 14 | 16 | 18 | 20 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| before (3C code + 3D harness) | 86 | 96 | 104 | 108 | 109 | 114 | 115 | 116 | | | |
| after all fixes | 86 | 89 | 104 | 106 | 109 | 109 | 104 | 107 | 104 | 110 | 109 |

- In CI, the 30-minute soak with only the verify fix (the harness bug still in) went 88 -> 129 MB; 3C's went
  88 -> 140.
- The nightly runs below are the 2-hour curves on each OS.

Bound (stated in `tools/soak.py`, checked after a warm-up of the first quarter): RSS at most **48 MB** above
its end-of-warm-up level, and at most **24 MB** of rise within the second half. Also: open handles +16,
threads +8, database 64 MB, retention-bounded tables not growing, audit chain intact, quarantine still
working, soak folder bounded.

### Nightly 2-hour accelerated soak (`.github/workflows/gleyde-sentinel-nightly.yml`)
- Ubuntu, Windows and macOS.
- Each round advances a simulated clock one hour, so two real hours cover months of scans, alerts, fleet
  payloads, dashboard requests, audit records and retention purges.
- Scheduled at 02:17 UTC. GitHub runs schedules only from the default branch, so it also runs on a push to
  a phase-* branch that changes the workflow or `tools/soak.py`, and on demand (workflow_dispatch, once
  the file is on main).
- It prints the RSS curve as text in the log (artifacts are not downloadable from this environment).

First nightly run (c8ae79ea: audit paging in, the soak's placeholder bug still in, so its folder grew):
all three passed the bound. RSS in MB, sampled every 10 minutes:

| min | 0 | 10 | 20 | 30 | 40 | 50 | 60 | 70 | 80 | 90 | 100 | 110 | 120 | after warm-up (30 min) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Ubuntu (6,957 rounds) | 88 | 120 | 123 | 128 | 130 | 132 | 132 | 134 | 136 | 136 | 136 | 137 | 136 | +7 |
| Windows (2,702 rounds) | 70 | 58 | 61 | 62 | 62 | 63 | 63 | 64 | 64 | 64 | 65 | 65 | 66 | +4 |
| macOS (6,693 rounds) | 160 | 127 | 135 | 137 | 140 | 139 | 142 | 143 | 146 | 146 | 146 | 147 | 149 | +10 |

The curve flattens but keeps rising slowly. That matches the growing soak folder: more files to rescan and
more rows each round. Windows does fewer rounds per minute (slower file I/O) and so grows less.

Second nightly run (c2d6781d: all memory fixes and the fixed harness). **All three flat after warm-up.**

| min | 0 | 10 | 20 | 30 | 40 | 50 | 60 | 70 | 80 | 90 | 100 | 110 | 120 | max rise after warm-up | rise in 2nd hour |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Ubuntu (11,057 rounds) | 88 | 117 | 117 | 119 | 119 | 117 | 117 | 119 | 118 | 120 | 120 | 120 | 118 | +2.8 MB | +4.0 MB |
| Windows (6,129 rounds) | 72 | 60 | 61 | 60 | 61 | 60 | 61 | 61 | 61 | 62 | 61 | 61 | 61 | +2.5 MB | +0.8 MB |
| macOS (9,232 rounds) | 160 | 125 | 128 | 128 | 129 | 128 | 130 | 131 | 131 | 131 | 131 | 131 | 131 | +3.4 MB | +1.3 MB |

- Bound: 48 MB after warm-up, 24 MB within the second half. Actual: under 4 MB on every OS.
- The soak folder stayed at 110 files; quarantine kept working to the end.
- Rounds rose 59% on Ubuntu (6,957 -> 11,057) once the folder stopped growing, which confirms the "before"
  runs were partly measuring their own growing workload.
- The 30-minute soak in the main CI on the final code (dede8930, Ubuntu): 88 -> 116 MB in the first 6 minutes
  (warm-up: imports, SQLite page cache, rule compilation), then 116.0 -> 117.1 MB over the next 24 minutes.
  For comparison, 3C's soak went 88 -> 140 MB.

**Not a leak, but a cost that grows: the fleet check-in verifies the whole audit chain.** Per-round fleet
time rose with the audit log: 40 ms at 7 entries, 281 ms at 13,700, about 530 ms at 23,000-41,000. Memory is
flat (paged), but time is linear in the log, which is never trimmed (it is the tamper evidence). At one
check-in every 15 minutes (the default) and the local measurement of 0.6 s per 100,000 entries, a check-in
stays under a few seconds until the log holds several hundred thousand entries. How fast a real client's log
grows was not measured; a busy machine would see check-ins slow down over months. Not changed in 3D: the faster
option (verify only new entries) delays detection of an edited old entry, which item 4 depends on.

# Phase 3C

Branch `phase-3c`, from `phase-3b` (604c6b1b). Not merged to main. Unattended run: decisions are logged here.

## SUMMARY

**CI:** run 47477059873 on 483b8f1b is **all green**: 11 jobs. They are tests on Linux, Windows and macOS × Python
3.11/3.12, three builds, `security` (bandit, the secrets scan, pip-audit `--strict`, and the CycloneDX SBOM
artifact), and the **30-minute soak**. The local suite passed 3 times in a row: 888 passed, 1 skipped each
time; 889 after the last fix. Not every commit on the branch was green, though:
- the Item 3 commit failed `security`, because of a literal soak password I wrote;
- two commits failed a Windows test, because of a real Windows audit bug and a test that did not wait out the
  new delivery state;
- several soak runs were cancelled by my next push.

All are fixed and described below.

**Security findings:**
- 12 fixed (docs/SECURITY_FINDINGS.md): 7 from fuzzing, 5 from bandit. Among them:
  - a non-UTF-8 file name stopped a whole scan, so a planted file could hide everything after it;
  - an open redirect after login;
  - NaN and huge timestamps on the fleet server;
  - type confusion in the config;
  - unescaped line separators in reports;
  - trojan-source characters in the source;
  - asserts used as checks;
  - `urlopen` accepting `file://`;
  - silently swallowed loop errors.
- Not fixed, each with a written reason (all reviewed false positives, no blanket suppression):
  - B608 SQL fragments ×12, constants only;
  - B105 env-var names ×6;
  - B108 ×1;
  - B406 ×3;
  - B311 seeded randomness ×5;
  - B404/B603 fixed-argv subprocess ×4;
  - B110 deliberate cleanups ×7;
  - 26 reviewed secrets-scan hits.
- pip-audit found no known vulnerabilities.
- Found later and fixed:
  - Windows: replacing `audit.head` while another process held it open stopped that writer mid-chain;
  - the soak found a thread leak (one per scan), audit writes wedged by an open transaction, and unbounded
    scan history.

**Chaos results:**

| Fault | Result |
|---|---|
| Kill mid-scan | Scan marked interrupted, not counted as complete |
| Kill mid-quarantine (3 points) | Recovered, no quarantined file lost, half-done records rolled back |
| Kill mid-alert-send | Never sent twice. Doctor warns about a delivery whose outcome is unknown |
| Kill mid-DB-write | All-or-nothing |
| Disk full | Original kept, doctor FAIL |
| Clock back / forward | No skipped run, a single catch-up run |
| Corrupt database | Doctor FAIL with a clear message |
| Vault key removed | Clear refusal, works again when the key is back |

Every case either recovered or failed clearly. None is BLOCKED.

**What shipped:**
- docs/THREAT_MODEL.md and SECURITY.md;
- the static analysis and SBOM CI job, and hypothesis fuzzing of the hostile-input surfaces;
- the keyed hash-chain audit log, with `audit verify`, a doctor check and a critical alert;
- the config integrity check;
- per-user dashboard and fleet accounts (admin / read-only), TOTP 2FA, single-use hashed recovery codes, and a
  login lockout that persists across restarts;
- chaos tests and their fixes;
- encrypted backups (no vault key inside);
- retention and purge, with the chain kept intact;
- docs/DATA_STORED.md and the 30-minute CI soak;
- Ed25519-signed update manifests: `check`, `apply` and `rollback`;
- CI code-signing steps that skip without secrets, and docs/SIGNING.md;
- scheduled ruleset updates through the false-positive gate;
- the in-memory-loading signal, and nested archives to depth 5 (cap 8) with shared limits;
- a new held-out set (TEST 3C: 0/10 before, 7/10 after, 0 false positives);
- docs/DATA_HANDLING.md.

**BLOCKED:** nothing.

**Still weak (do not oversell):**
- **Updates are not live.** No release signing key exists, and the bundled key file is empty, so `update
  check` says "not configured". `update apply` stages a release and switches a pointer that the installers and
  services do not read yet.
- **Nothing is code-signed.** There are no certificates. SmartScreen and Gatekeeper will still warn.
- **Admin-level attackers.** The audit chain detects database-only tampering. Anyone with the data folder's
  owner account can also read `local.key` and rewrite the whole chain. The fleet server stores the chain head
  but never compares successive heads.
- **Detection is synthetic-measured only**, by the same author who wrote the logic.
  - TEST is no longer blind for the two gap samples that were fixed.
  - One behaviour alone still only flags, and so do in-memory loaders with an embedded payload.
  - Code that never touches disk is invisible.
- **Soak memory.** RSS rose from 117 to 133 MB over 30 minutes after warm-up. That is within the bound, but
  still a slow creep, and a multi-day run has never been measured. The audit log grows for ever, by design.
- **Never tested on a real client machine:** TOTP, backups and retention included.

**Shield promises:** 3C changed no row (docs/SHIELD_OPERATIONS.md section 7).
- Real: email and SMS alerts, scheduled scans, the monthly report (mostly real), and the
  uptime/SSL/SPF/DKIM/DMARC/header checks.
- Not real: outdated-software and plugin alerts, website malware scanning, a letter grade.

3C adds trust around those rows (audit log, 2FA, backups, an honest data-handling page). It makes no new
promise real, and DATA_HANDLING.md makes **no compliance claim**.

## Item 1: self-audit

Decisions:
- **Bandit findings fixed:**
  - trojan-source characters (B613);
  - asserts used as invariants (B101 → explicit raises);
  - `urlopen` without a scheme check at the call (B310);
  - SHA-1 used for a cache name (`usedforsecurity=False`);
  - 12 silent `except: pass` handlers in background loops. These now log through
    `sentinel.logutil.swallowed`, which is rate-limited and redacted.
- **Bandit findings kept, each with a per-line `# nosec <ID> - <reason>`:** 38 findings, listed with
  reasons in `docs/SECURITY_FINDINGS.md`. No file-wide or test-wide skips.
- **Secrets scan:** `detect-secrets` found 26 hits, all false positives (environment-variable names, pinned
  commit IDs, the EICAR hash, fake test credentials), reviewed into `.secrets.baseline`. CI runs
  `tools/check_secrets.py`, which compares (file, secret hash) pairs rather than line numbers. I chose that
  because `detect-secrets-hook` rewrites the baseline whenever lines move, which makes a CI gate flaky.
- **pip-audit:** clean. CI audits the frozen runtime environment with `--strict`. The SBOM is a CycloneDX 1.6
  JSON of a clean venv with only the runtime extras (`yara`, `pdf`), kept 90 days as the
  `gleyde-sentinel-sbom` artifact.
- **Fuzzing:** hypothesis tests in `tests/test_fuzz.py` (27 properties and regressions, derandomised so CI is
  stable; `GLEYDE_FUZZ_EXAMPLES=2000` for a deeper local run, and I ran it at 600 here). Real bugs found and
  fixed:
  - a non-UTF-8 file name stopped the whole scan. This was the most serious: on Linux it let one planted
    file blind the rest of a scan;
  - an open redirect after login via `next=/\t/host`;
  - fleet timestamps of NaN or huge integers;
  - NaN or Infinity in fleet payload counts, which gave a 500;
  - config values of the wrong type, which caused a later TypeError;
  - line separators passing through report text.

  Each one is pinned as a regression test.
- Quarantine now keeps the exact name bytes for non-UTF-8 names (new column `original_path_raw`), so a
  restore goes back to the real name.
- Docs: `docs/THREAT_MODEL.md`, `docs/SECURITY_FINDINGS.md`, `SECURITY.md`.

## Item 2: tamper evidence and dashboard access

- **Audit log** (`sentinel/audit.py`, table `audit_log`). Each entry's hash is an HMAC-SHA256 over the
  previous hash and the entry's own fields, including its id, so reordering also breaks it.
  - Key: `local.key`, 32 random bytes beside the database (0600), never in the database. Decision: a keyed
    chain rather than plain SHA-256. With plain SHA-256, anyone who can edit the database could recompute
    every hash. The test `test_tamper_edit_with_recomputed_plain_hash_detected` covers this.
  - A chain cannot show truncation (deleting the newest rows). So a MAC-protected head anchor (`audit.head`)
    is kept, and fleet check-ins now carry the chain head, which puts a copy off the machine.
  - Writers use `BEGIN IMMEDIATE`, so the three services and the CLI writing at once still make one chain.
    Tested with two connections.
  - Events recorded:
    - alert;
    - quarantine and restore;
    - config accepted or changed;
    - login, failed login and logout (dashboard and fleet server);
    - acknowledgement;
    - service start and stop (canary watcher, file watcher, scheduler);
    - user add, remove and change;
    - TOTP enrolment;
    - recovery code used;
    - audit_broken.
  - A broken chain gives a doctor FAIL, a **critical** `audit_broken` alert (with the usual reminders), and
    `sentinel audit verify` exits 1.
  - Honest limit: whoever owns the data folder can read `local.key` and rewrite everything. Logged in the
    threat model.
- **Config integrity** (`sentinel/config_integrity.py`): an HMAC of the accepted file, using the same local key.
  - On first use the baseline is adopted automatically and audited. Decision: this avoids a false alarm on
    every upgrade. The cost is that a change made before the first check is not caught.
  - `sentinel setup` accepts the file it writes. `sentinel config accept` accepts a deliberate edit.
  - An unaccepted change gives a doctor FAIL and a high `config_changed` alert.
- **Accounts:** a `users` table with `admin` and `readonly` roles. The old single shared password becomes the
  `admin` account on first use. `--set-password` still works and sets `admin`.
  - Read-only users can see everything. Every POST except login and logout is refused, in the global CSRF
    dependency, so new routes are covered automatically. The test finds every POST route from the app itself.
  - The last admin cannot be removed or demoted. A role or password change signs that user out.
- **TOTP:** RFC 6238 in the standard library (`sentinel/totp.py`).
  - Decision: no TOTP library is in the dependency tree, and the algorithm is about 30 lines. It is checked
    against the RFC's Appendix B test vectors.
  - The secret is encrypted at rest (Fernet, key derived from `local.key`).
  - Accepted window: ±1 step. A code cannot be used twice (`totp_last`, compare-and-set).
  - 10 recovery codes, shown once, stored as keyed hashes, each usable once.
  - A correct password without the code counts as a failed login, so the code step cannot be used to test
    passwords for free.
- **Lockout** now lives in the database (`settings.login_throttle`), so it survives a restart.
  - It uses wall-clock time. A lockout can never exceed `max_lockout` (1 h) from now, whatever the clock does.
  - A damaged state fails closed.
  - Lockout, CSRF and Host checks are unchanged otherwise.
- **Process slip, then a fix:** the item 2 commit (1a5bf573) went in after a suite run with 1 failure. My
  commit command did not stop on a failing test. The failure was real, not flaky:
  `test_concurrent_writers_keep_one_chain` caught a race where a second process could read `local.key` after
  it was created but before it was written, and fail its first audit write. Fixed in the next commit: the key
  is now written to a temporary file and hard-linked into place, which is atomic. From then on every commit
  is gated on the suite's exit code.
- Tests: `tests/test_audit_auth_3c.py`, 29 tests:
  - edit, plain-hash recompute, delete, reorder, truncate, wipe with anchor removal, anchor edit, missing key;
  - concurrent writers;
  - redaction;
  - the alert and the doctor check;
  - config change, accept, and baseline forgery;
  - RFC vectors, window and replay;
  - 2FA success and failure;
  - recovery code single use;
  - unknown user indistinguishable from a wrong password;
  - read-only refused on every POST route of the dashboard and the fleet server;
  - lockout across a restart and under clock jumps;
  - last admin; legacy migration; CLI.
- **Late fix (483b8f1b), found by the Windows CI runner:**
  - Windows refuses to replace a file that another process has open, so `audit.head` could not always be
    replaced, and the PermissionError stopped a concurrent writer mid-chain.
  - Anchor reads and replaces now retry briefly. If the file stays locked, the older anchor is kept (it still
    verifies) and the next entry moves it on. Entries are never lost.
  - Regression test: `test_head_anchor_survives_windows_sharing_violations`.

## Item 3: reliability and recovery

### Chaos tests (`tests/test_chaos.py`, 20 tests)

A real child process is killed with SIGKILL (`os._exit`) at named points. The points are
`sentinel/chaos.py`, which is inert unless `GLEYDE_CHAOS_POINT` is set.

| Fault | Before | Fix / result |
|---|---|---|
| Kill mid-scan | The scan row stayed "running" for ever; status counted it as the last complete scan | Scans record pid and host. The next run marks dead ones `interrupted`. Status and doctor say so |
| Kill mid-quarantine (after the vault write, after the record, after the unlink) | Could leave a vault blob plus a record with the original still in place, or stray temp files | `vault.recover()` at the next quarantine run rolls back records whose original is intact (`rolled_back`, audited) and removes temp files older than 5 min. No quarantined file lost in any of the 3 points |
| Kill mid-alert-send | A crash between "sending" and the transport call resent on restart, and could double-send | New `in_flight` state, set just before the transport call. Stale `sending` rows are re-queued (never reached the transport). Stale `in_flight` rows become `unknown` and are **never resent**: a possible missed alert beats a certain duplicate. Doctor shows a WARN for them |
| Kill mid-DB-write | n/a | SQLite rolls back: integrity ok, all-or-nothing (tested) |
| Disk full | n/a | Quarantine keeps the original when the vault write fails. Doctor disk check FAILs. A DB write error closes the scan as interrupted |
| Clock back | The scheduler waited until the old "next due" time came round again (days) | `tick` resets a next-due that lies beyond one interval from now |
| Clock forward | n/a | One catch-up run, not one per missed interval. Alert dedup and the audit chain do not depend on the clock |
| Corrupt DB (garbage, damaged pages) | n/a | Doctor FAILs with a clear message. Restore from backup is the remedy |
| Vault key removed | n/a | Quarantine refuses with a clear doctor-visible error. Works again when the key is back. No file lost |

### Backup (`sentinel backup create|verify|restore`)
- Format: magic, a JSON header line, then a Fernet token over a tar. Key: scrypt(n=2^15, r=8, p=1).
- The passphrase comes from `GLEYDE_BACKUP_PASSPHRASE` and must be 12+ characters. It is never stored.
- The tar holds:
  - the config;
  - DB snapshots, taken with the SQLite backup API, so they are consistent while running;
  - `local.key` and `audit.head`, so the restored chain still verifies;
  - a vault index;
  - the vault files, still encrypted, only with `--with-vault`.
- The vault key is never in a backup. Decision: a stolen backup plus a guessed passphrase must not open
  quarantined files.
- `local.key` is inside the backup, encrypted. Without it, a restored audit chain could not be verified.
- Restore refuses while a Sentinel service is running unless `--force`. It moves the current files to
  `pre-restore-<time>/` first, then audits the restore.
- Tests: roundtrip; no plaintext secret or config value in the file; wrong passphrase; a flipped byte; refused
  while running; the CLI.

### Retention (`[retention]`, `sentinel purge [--dry-run]`, daily from the scheduler)
- Per-kind days, with defaults of 180 to 730. `0` means keep for ever.
- Kept regardless:
  - quarantine records;
  - unacknowledged non-info alerts;
  - each schedule's newest run;
  - the audit log.
- Each purge writes an audit `purge` entry with counts and cutoffs, so the chain stays intact and the purge
  itself is evidence.
- What is stored where, and how to remove everything: `docs/DATA_STORED.md`.

### Soak (`tools/soak.py`, CI job `soak / 30 minutes`)
- One process runs everything on fast loops:
  - the real-time watcher thread, on a churning folder (EICAR every 3rd round);
  - a full scan with quarantine every round;
  - alerts through the outbox worker with a mock transport;
  - a fleet payload, built and signed;
  - four dashboard pages;
  - an audit entry;
  - the retention purge on a simulated clock (+1 hour per round, 2-day retention).
- It samples RSS, open fds, threads, DB+WAL size and row counts.
- It fails on any of:
  - RSS growth over 64 MB after warm-up, or over 32 MB within the second half;
  - fd growth over 16;
  - thread growth over 8;
  - a DB over 64 MB;
  - a retention-bounded table still growing in the second half;
  - a broken audit chain.
- **It found three real bugs on its first run**, all fixed with regression tests:
  1. **Thread leak**: every scanner started a `sentinel-read` thread that never exited. The service builds a
     scanner per scan, so this was one leaked thread per scan: 310 threads after 2 minutes. Read threads now
     exit after 2 s idle and restart on demand.
  2. **Wedged audit writes**: a failed `INSERT` left sqlite3's implicit transaction open, and the next audit
     `BEGIN IMMEDIATE` failed with "transaction within a transaction". The audit entry was lost, though
     `record` never raises. `Database.execute` now rolls back on error, and `audit.append` clears a leftover
     transaction.
  3. **Unbounded history**: a scan kept because it quarantined a file also kept every clean-file result. On a
     machine that catches things, history grew for ever. Now only the flagged results of such a scan are
     kept.
- After the fixes, a 3-minute local run held flat at about 86 MB RSS, 14 fds and 14 threads, with a DB under
  1 MB. The 30-minute result is the CI job's.
- Decision: the audit log and quarantine records are exempt from the size bound. They grow with events, on
  purpose.
- **Slip:** the Item 3 commit (2916fb97) had the soak test's dashboard password as a literal. The secrets
  scan flags it, so that commit's `security` job fails. I also found that the soak posted only a password, so
  since Item 2 it had been exercising the login page, not the dashboard. Both were fixed in 2cc6d33b: the
  password is now generated per run, and the soak logs in as the admin user and stops if the login fails.

## Item 4: safe updates and detection upkeep

### Signed update manifests (`sentinel update check|apply|rollback`, `sentinel/update.py`)
- Ed25519 signature over the manifest's exact bytes, in `<manifest_url>.sig`. It is verified against the
  public keys in `sentinel/data/update_keys.txt`, which ship inside the app.
- **That file ships empty.** No release key exists, and creating one (or committing any key) is the
  maintainer's job (docs/SIGNING.md). So today `update check` says "not configured", and does so *before*
  any network request. This is the honest state: the mechanism is tested, nothing is live.
- `check` only reports and never downloads the release. `apply` repeats every check on a fresh download:
  1. the signature;
  2. the schema and product;
  3. `expires`: a replayed, expired manifest is rejected;
  4. a strictly newer version: no downgrade, and no reinstall of the same version. Versions are compared
     against the installed release recorded in `update-state.json`, not only the code's own version;
  5. the size and SHA-256 against the signed manifest.
- Release archives are unpacked with every entry checked first: no absolute paths, no `..`, no links or
  devices, and a total size cap. This holds even for a validly signed archive.
- `apply` installs to `install_dir/releases/<version>`, then switches `install_dir/current` (a one-line
  pointer) and `update-state.json`. The previous release stays on disk; `rollback` switches back. Both are
  audited.
- HTTPS only, including after redirects. Downloads are streamed with a hard size cap.
- **Weak spot:** the installers and service files do not yet read the `current` pointer. They still point
  at the installed folder. `apply` therefore stages and switches the pointer, but making the service run the
  new release needs installer work that was out of scope for one night. Logged rather than faked.
- Tests (`tests/test_update_3c.py`, 19, network mocked, keys generated per test and never saved):
  - the empty bundled key file;
  - check reports without downloading;
  - a tampered manifest, a wrong key, malformed signatures;
  - a downgrade, also after an update;
  - an expired manifest;
  - a corrupted and a truncated download;
  - hostile archives: `..`, absolute paths, symlinks;
  - apply and rollback, a zip release, http refused, the CLI.

### CI signing-ready (`build` job, docs/SIGNING.md)
- `packaging/build.py` now has `--no-archive` and `--archive-only`, so CI can sign between PyInstaller and
  packaging. The SHA-256 then covers the signed files.
- Optional steps:
  - Windows Authenticode with `signtool`, plus a timestamp and a verify;
  - macOS `codesign` with the hardened runtime, in a temporary keychain, then a verify;
  - macOS notarisation with `notarytool`.

  Each runs only when its secrets exist. A job-level `HAVE_*` flag exposes only true or false, never the
  value. Without secrets the steps are skipped and a "Signing status" step says so. Nothing was signed or
  published.
- SIGNING.md covers:
  - OV vs EV certificates;
  - the 2023 hardware-key rule, which means a `.pfx` secret only works for older certificates and cloud
    signing is the realistic route;
  - the Apple Developer ID and notarisation steps;
  - offline generation of the update key, manifest signing, expiry, and key rotation.

### Scheduled ruleset updates (`[rules] auto_update_hours`, `sentinel/ruleset/auto.py`)
- The scheduler runs `sync --update`, `fpcheck` and `promote` in a background thread every N hours.
- Promote happens only if the gate passed, and it keeps `active.prev`. Any failure leaves the active (last
  good) set untouched:
  - a source failed to fetch;
  - the gate failed;
  - promote raised;
  - a crash.

  It then records `ruleset_sync_status` = failed, which the existing alert source turns into a "Ruleset
  update failed" alert, once per failure.
- Every attempt is audited (`ruleset_update`). The last-attempt time is written *before* the run, so a
  crashing update does not retry on every tick. A last-attempt time in the future (clock moved back) counts
  as due.
- **Off by default.** It needs git, network access to the rule sources, and minutes of CPU for the gate. 7
  tests, with sync, gate and promote stubbed.

### Detection gaps (general logic, no per-sample tuning)
1. **In-memory loading:** a new `memory_load` behaviour. It covers:
   - .NET `Assembly::Load(...)` and `CurrentDomain.Load(...)`, only when the argument is not a string
     literal. Loading by name, `LoadWithPartialName`, `LoadFile` and `Add-Type` stay quiet.
   - `VirtualAlloc` together with CreateThread, CreateRemoteThread, GetDelegateForFunctionPointer,
     RtlMoveMemory or QueueUserAPC;
   - BinaryFormatter `Deserialize_2` (DotNetToJScript);
   - `memfd_create` plus exec;
   - Invoke-ReflectivePEInjection.

   Loading into memory also counts as "runs code" for `download_execute`.
   - *Judgement call:* download plus memory-load therefore gives two behaviour kinds, which is decisive. A
     legitimate script that downloads a DLL and reflection-loads it would be quarantined. That is rare in
     admin scripts and is how loaders work; restoring is one command.
   - A memory loader with an *embedded* payload and no download is still flagged only, because one
     behaviour never quarantines on its own.
2. **Nested archives:**
   - Default depth goes from 2 to 5, with a hard cap of 8 even if configured higher.
   - Safe because the entry count, decompressed-byte budget and deadline are shared totals across all levels
     (tested: a 5-level, 6-wide archive stops at the entry cap, peak memory bounded).
   - Nesting beyond the limit is now a 20-point signal (`archive_too_deep`), not a 0-point note. It flags,
     and never quarantines alone.
   - Cost: a clean 7-level zip is now flagged, not quarantined.

### Held-out numbers (synthetic, same author, NOT a real-world rate)
- New `test3c` split (`sentinel/evaluation_heldout_3c.py`, 10 threats and 7 clean lookalikes). It was
  written *before* the changes and scored with the Phase 3B logic first.

| Set | Before (3B logic) | After (3C logic) |
|---|---|---|
| TEST 3C (new, held out) | 0/10 quarantined, 7 flagged; 0 FP; 3 clean flagged | **7/10**, 10 flagged; **0 FP**; 4 clean flagged |
| TEST (3B held-out) | 22/32; 1 FP; 28 clean flagged | 24/32; 1 FP; 28 clean flagged |
| TRAIN | 26/31; 0 FP; 21 clean flagged | 26/31; 0 FP; 21 clean flagged |

- The two new TEST catches are `loader.ps1` and `archives/deep.zip`: exactly the two named gaps. TEST is no
  longer blind for those two, so the honest held-out figure for the new logic is TEST 3C's 7/10.
- Still missed in TEST 3C, by design:
  - `embedded.ps1` (one behaviour);
  - `four.zip` (inspected now, but one behaviour inside);
  - `seven.zip` (deeper than the cap; flagged at 20).
- No baseline got worse. `eval_baseline.json` was regenerated with the improved TEST and the new `test3c`
  section, which `test_eval` now also guards.
- `tests/test_detection_3c.py` (22): positive and lookalike cases, linear-time matching on a 2 MB input,
  depth 5, the cap of 8, shared limits, and that the held-out set is separate and inert.

## Item 5: client-facing trust docs

- `docs/DATA_HANDLING.md` is a plain-language page for dental, medical, law and accounting offices. It covers:
  - what is collected and what is never collected;
  - where data lives;
  - a table of everything that can leave the machine (what, to whom, contents, when);
  - retention;
  - how to remove everything.

  The technical inventory is `docs/DATA_STORED.md` (Item 3).
- No compliance claims. It says Sentinel is a security tool, not a compliance product, is not certified,
  gives no guarantee, and that compliance is the office's own responsibility with advice from its own
  counsel. `tests/test_docs_3c.py` fails on phrases such as "HIPAA compliant" or "guaranteed", and on any
  mention of HIPAA outside the "does not make an office compliant" sentence. It also checks the defaults the
  page states (fleet off, monthly e-mail off, ruleset auto-update off, retention days).
- Two uncomfortable facts are stated up front rather than buried:
  1. **File names often contain client or patient names.** Sentinel stores paths and shows them in alerts,
     reports and the dashboard, so its data folder and alert mailbox can hold protected information.
  2. **Quarantine keeps an encrypted copy of the flagged file.** A false positive on a client document puts
     that document, encrypted, in the vault.

  "Never collects file contents or patient data" is therefore worded as "never keeps, copies or sends file
  contents, and never extracts records". It is not worded as "no patient data", which would be false for
  file names.
- The README links both documents and the reviewer documents, and its title and badge now say Phase 3C.

# Phase 3B

Branch `phase-3b`, from `phase-3a`. Not merged to main.

## SUMMARY

**CI: green.** Run 47455324780 on 5e3075bb: all 6 test jobs (Linux, Windows and macOS × Python 3.11 and 3.12),
plus the 3 build jobs. Each build job builds the bundle and smoke-tests it (`--version`, `doctor --json`, EICAR
scan and quarantine). It then installs it with the platform's install script, smoke-tests the installed copy,
checks that a tampered archive is refused, and uninstalls. Locally: 752 passed and 1 skipped, three runs in a row.
Not merged to main. Nothing signed or published.

**Shipped**
1. `sentinel setup` (guided and `--non-interactive`) and `sentinel doctor` (PASS/WARN/FAIL with a fix for each
   line, `--json`). Doctor now also explains a missing or broken config instead of crashing.
2. Standalone PyInstaller bundles for Windows, macOS and Linux, each with a `.sha256` file. `install.sh` and
   `install.ps1` verify the checksum before extracting and support a clean uninstall. `docs/INSTALL.md` covers
   the front-desk steps, SmartScreen and Gatekeeper.
3. Script behaviour signals, a two-independent-signals rule, archives judged by their strongest member,
   and archive recency. The eval now has a TRAIN set and a held-out TEST set (63 threats and 65 clean in all),
   and the regression test covers held-out detection and both false-positive rates.
4. Fleet check-in (off by default; HMAC, timestamp and nonce; whitelisted payload) and `sentinel fleet-server`
   (login, CSRF and Host checks, Fleet page, stale-machine alerts).

**BLOCKED:** nothing.

**Held-out eval (synthetic material only, NOT a real-world catch rate):** TEST 22 of 32 threats quarantined
(68.8%), 1 of 33 clean files quarantined (3.0%). TRAIN 26 of 31 (83.9%), 0 of 32. Phase 3A was 13 of 21 on the
old corpus. The same person wrote the TEST samples and the logic: "held out" only means they were not looked at
while the logic changed.

**Still weak (blunt)**
- The bundle has never run as an installed SYSTEM/root service. CI installs with `--no-services`. The first
  client install is the first real run of the services from the bundle.
- Unsigned binaries: SmartScreen and Gatekeeper will warn, and some antivirus products may flag a PyInstaller
  bundle.
- Detection: one behaviour alone never quarantines (Defender switch-off, LSASS dump, base64-and-run are only
  flagged). In-memory loaders are missed, and so is VBScript `.Run` without parentheses. Archives nested more
  than 2 deep are not inspected, which is a cheap evasion. Packed binaries are flagged, never quarantined, on
  purpose. The new rule quarantines a fresh vendor `curl | sh` installer that also enables a service: the
  held-out false positive.
- Fleet: never tested over the real internet (TLS, proxies, NAT, clock drift). It keeps the latest check-in
  only, and the Fleet page has one shared password.
- On Windows, doctor's "service installed" means the task XML was written, not that Task Scheduler accepted
  it. The heartbeat is the real proof.
- Process: Item 2 needed a second, workflow-only commit (my CI step wrote into a root-owned folder). The Item 1
  Windows test fix landed inside the Item 2 commit. The workflow-only commit and the docs-only commit were not
  preceded by a fresh full suite run, though the suite was green before and after both.

**Shield promises:** no "Not real" row became real in 3B. Unchanged real ones: alerts by email and SMS,
scheduled scans, monthly report, uptime/SSL/SPF/DKIM/DMARC/header checks. Still not real: outdated-software and
plugin alerts, website malware scanning, a letter grade. 3B makes delivery real: an installer and wizard a
technician can run at a front desk, a doctor check, and a basic (untested-on-internet) fleet view.

## Decisions made without asking

- **Setup never stores or prints a secret in a scripted install.** The dashboard password comes from
  `GLEYDE_DASHBOARD_PASSWORD`; the answers file refuses unknown keys (so `smtp_password = ...` is an error).
  The quarantine key goes to the OS keychain when there is one. Without a keychain, interactive setup
  generates a key and shows it ONCE on screen with the exact commands to store it as an environment
  variable (setx / launchctl / systemd drop-in); non-interactive setup refuses to print a key (it would end
  up in a deployment log) and reports a TODO instead.
- **Mail/SMS credentials are not asked for.** The wizard asks for server, sender and recipients and tells
  the operator which environment variables to set. Its live test then shows "dry-run" honestly until they
  are set.
- **Schedules**: one nightly quick scan and one weekly full scan per protected folder (`nightly-<folder>`,
  `weekly-<folder>`). Decoy files go in the first protected folder unless told otherwise.
- **Re-running setup is safe** with `--force`: the old config is kept as `.bak`, existing decoys and
  schedules are left alone.
- **Doctor is read-only** and never raises: a check that crashes is reported as FAIL with the error.
  "Service installed" = the service definition file exists where `service install` writes it; "running"
  = a fresh heartbeat. On Windows the task XML lives in the data folder, so "installed" there means
  "written", not "registered with Task Scheduler" (the heartbeat is the real proof).
- Doctor reports dry-run alerting as WARN, not PASS: a client with no working alerts is not healthy.

## Item 1: setup wizard and doctor

`sentinel/setup.py`, `sentinel/doctor.py`, `sentinel setup`, `sentinel doctor [--json]`,
`tests/test_setup_doctor.py` (21). The broken-install test damages one thing per check (wrong vault key,
stale heartbeats, overdue and failed schedule, failed delivery with a password in the server error,
world-writable config, 50 MB free disk, a heartbeat from the future, no dashboard password, a non-loopback
dashboard host) and checks each gives FAIL/WARN with a fix and that the password is redacted. A separate
test corrupts real database pages: `PRAGMA integrity_check` finds it.

CI on the Item 1 commit: Linux and macOS green; both Windows jobs failed in the corrupt-database test
(Windows refused to delete the -wal file while a leaked connection held it). Fix: collect garbage first,
and tolerate the WAL staying, because it is empty after `wal_checkpoint(TRUNCATE)`. Landed with Item 2.

## Item 2: packaging

**Why PyInstaller (one folder, not one file).** It is the most widely used tool for this and handles
`cryptography`, `yara-python` (a C extension) and `keyring` without custom code, and it builds on all three CI
runners from the same spec. Nuitka would compile to C. That means a C toolchain on every runner and much longer
builds, for no gain here. Briefcase and an MSI need WiX/installer plumbing that the task does not need. One-folder
mode: the services start the executable often, so one-file mode would unpack into a temp folder on every start.
Unsigned self-extracting one-file executables are also flagged by antivirus heuristics more often.

What shipped:
- `packaging/sentinel.spec`, `entry.py`, `build.py` (bundle + `.tar.gz`/`.zip` + `.sha256`), `smoke.py`
  (`--version`, `doctor --json`, a scan that must find **and quarantine** EICAR written at run time, `key status`).
- `packaging/install.sh` (Linux/macOS) and `packaging/install.ps1` (Windows). Each one checks SHA-256 against the
  `.sha256` file **before extracting** and refuses if it is missing, malformed or mismatched. Each installs
  into a fixed folder with a marker file, then runs setup (interactive, or `--answers`). On upgrade it
  reinstalls the canary and scheduler services. Windows services are Task Scheduler tasks: `sentinel setup` /
  `service install --system` create them. Uninstall removes the services (both scopes, all three kinds),
  the program folder and the launcher/PATH entry. It refuses to delete a folder without the marker.
- `docs/INSTALL.md`: front-desk steps, SmartScreen (More info, then Run anyway, only after the checksum
  matches; never turn SmartScreen off), Gatekeeper, the quarantine key for SYSTEM/root services, scripted
  installs, upgrade and uninstall.
- CI job `build` on each OS: build, print the checksum, smoke-test the bundle as built, then run the
  install script for real (into the runner's temp folder, `--no-services`). It smoke-tests the installed
  copy, checks that a tampered archive is refused and leaves nothing behind, and then uninstalls.
  Archives are kept as 14-day run artifacts. Nothing is signed or published.

Decisions:
- **Config and state live together**: Linux `/var/lib/gleyde-sentinel`, macOS `/Library/Application Support/Gleyde
  Sentinel`, Windows `C:\ProgramData\Gleyde Sentinel` (SYSTEM and Administrators only). One folder to back
  up. The installer points `GLEYDE_SENTINEL_CONFIG` at it: through a launcher script on POSIX, and as a machine
  variable on Windows. Running `sentinel doctor` from any folder therefore finds the config.
- **Uninstall keeps the state folder and the key.** The vault holds quarantined client files, and deleting
  them is the client's decision. The docs say how to remove both.
- **The installers strip the download mark only after the checksum matches** (`Unblock-File`, `xattr -d
  com.apple.quarantine`). That avoids repeated SmartScreen/Gatekeeper prompts for the services. It is not a
  way around signing: the docs say signing is the real fix.
- **CI installs with `--no-services`.** Real Task Scheduler/systemd/launchd registration on throw-away
  runners would prove little, and would leave runners in odd states. The service plans themselves are
  unit-tested through the fake runner. Not verified as a result: the bundled executable running as an
  installed SYSTEM/root service. The first client install is the first real run, which is why the docs
  insist on `sentinel doctor`.
- Frozen builds put their own executable into the service definitions (no `-m sentinel`). `sys.frozen` decides.

Bugs found by building:
- The editable install hid the package from PyInstaller's analysis: the bundle had no `sentinel.cli`. The spec
  now puts the project root on `pathex`.
- `eval_baseline.json` was missing from `package-data`, so `sentinel eval` would have failed from a wheel.
  A test now checks that every data file in the source tree is covered by `package-data`.
- `sentinel doctor` crashed with a traceback when `GLEYDE_SENTINEL_CONFIG` named a file that did not exist
  yet. That is exactly the state right after install. It now prints a config FAIL with the fix
  (`sentinel setup`) and creates nothing.
- `sentinel setup` now defaults to `$GLEYDE_SENTINEL_CONFIG` when `--config` is not given.

CI on the Item 2 commit: all 6 test jobs and the Windows build passed. The Linux and macOS build jobs failed
in my own CI step: it copied the tampered archive into the install folder, which is root-owned after a real
install. The installer and both smoke tests had passed. Fixed in 91501918 (workflow only, so the suite was not
re-run for that commit; the last full run was green). That run is green: 6 test jobs plus 3 build jobs.

## Item 3: closing the quarantine gap

### The 8 Phase 3A misses, one by one (threshold 70)

| Sample | Score | What held it back | Verdict |
|---|---|---|---|
| `scripts/cradle.ps1` | 60 | one suspicious YARA rule (40) + recent script (20) | **gap**: download-and-run is a behaviour, not just a string |
| `scripts/run.bat` | 60 | one suspicious YARA rule + recency | **gap** (encoded launch) |
| `scripts/cleanup.bat` | 65 | one suspicious YARA rule (45) + recency | **gap**: two backup-destruction commands |
| `scripts/tools.ps1` | 65 | one suspicious YARA rule (45) + recency | **gap**: credential-dumping commands |
| `archives/scripts.zip` | 69 | dropper markers + YARA, both "content": capped at 69; the archive got no recency | **gap**: the same script loose is quarantined |
| `disguised/statement.pdf.exe.gz` | 60 | double extension inside gzip; no recency for the archive | **gap**: the loose file is quarantined |
| `packed/setup_x64.exe` | 45 | entropy + recency only | **correct**: legitimate installers are compressed and new too |
| `packed/helper` | 45 | entropy + recency only | **correct**, same reason |

### General logic changes (no rule or score was fitted to a sample)

1. **Behaviour signals for scripts** (`sentinel/scanner/behavior.py`): download-and-execute,
   encoded launch, persistence, backup or shadow-copy deletion, credential theft and defence evasion. Each one
   found is its own signal worth 35 points, category `behavior`. They run on script files only (PowerShell,
   batch, WSH, HTA, Unix shells, or a `#!` line). Python, Ruby and Perl are left out because ordinary programs in
   those languages download and run things all the time. Before matching, the text is lightly de-obfuscated:
   `^` and back-tick escapes and `"a"+"b"` concatenation are removed, and UTF-16 is decoded.
2. **Two independent strong signals are decisive** (`checks.independent_signals`, used by `gate_score`).
   A strong signal is a HIGH or SUSPICIOUS YARA match or a behaviour. Independence works like this: all YARA
   matches together count as ONE source (several generic rules on a file are not several pieces of evidence),
   and each behaviour kind is its own source. When two or more sources fire, the score is raised to at least
   the threshold. The report explains it with a `[combined]` line.
3. **Archives carry their strongest member** (`archive.inspect`). Each member is judged by itself with the same
   checks, tiers and gate. The archive takes that member's findings, and other flagged members are listed at
   0 points. Signals from *different* members no longer add up: two weak files are not one strong archive.
4. **Recently delivered executables in archives** (`checks.check_recent_delivery`). An archive changed within
   `recent_exec_days` that carries an executable or script gets the same "recent executable" signal the loose
   file would get.

**Behaviour change in existing tests (deliberate).** In the detection matrix, `mail.zip` (a disguised PE in a fresh
zip) is now quarantined, consistent with the loose `invoice.pdf`. A zip with two differently disguised members now
carries one of them, not both.

**FP check on real files, not on the eval corpus.** The behaviour analyser ran over the 7,478 scripts on this
machine (/usr, /etc, /opt, /workspace). Three patterns fired on legitimate code: JavaScript `regex.exec(`, the
shell `& $`, and `crontab .` in `deluser`. I removed or narrowed them. After that: 14 single download-execute hits
(vendor `curl | sh` lines, nvm, Go's build scripts), 2 single persistence hits, and **0 scripts with two behaviours**.
The full scanner over 32,149 real files (/usr, site-packages, nvm): **0 at quarantine level, 0 combined-signal
hits.** Those files are old, so recency did not apply. A freshly installed vendor script would get +20.

### Corpus: TRAIN and held-out TEST

- TRAIN (`evaluation.py`, may be looked at): the 37 Phase 3A samples plus 10 threats and 16 clean lookalikes.
  Total 31 threats and 32 clean.
- TEST (`evaluation_heldout.py`): 32 threats and 33 clean, written **after the logic above was frozen** and run
  **once**. I made no logic change after seeing its result. The one later edit was a wrong tier *label* on a
  TRAIN sample, which does not change any detection. TEST uses other commands for the same behaviours (BITS,
  certutil, irm, DownloadData plus Assembly.Load, WMI shadow deletion, procdump, LaunchAgents, cron.d, AMSI,
  tmutil), other obfuscation (carets, string concatenation, UTF-16), other languages (WSF, HTA, zsh, .command),
  other wrappers (tar.gz, zip in gzip, three-level zip) and other clean lookalikes.
- Total: 63 threats and 65 clean.

### Result (synthetic material, NOT a real-world catch rate)

| | Threats quarantined | Clean quarantined (FP) | Clean flagged |
|---|---|---|---|
| Phase 3A (old 21/16 corpus) | 13/21 (61.9%) | 0/16 | 8/16 |
| TRAIN now | 26/31 (83.9%) | 0/32 (0.0%) | 21/32 |
| **TEST (held out)** | **22/32 (68.8%)** | **1/33 (3.0%)** | 28/33 |

The held-out false positive is `heldout/clean/docker.sh`: a vendor `curl | sh` installer that then runs
`systemctl enable`. That is two behaviours, so it is decisive under rule 2. This is the real cost of the rule:
a fresh admin script that downloads-and-runs *and* sets up a service will be quarantined, and the technician
restores it. I left it in the TEST set and did not tune around it.

Held-out misses and why (no fixes after the fact):
- `loader.ps1`: DownloadData plus `Assembly.Load(...).Invoke`. In-memory loading is not in the "execute" list.
- `wipe.ps1`, `creds.ps1`, `comsvcs.ps1`, `b64.sh`: one behaviour kind each (two commands of the *same* kind count
  once). By design one behaviour only flags.
- `job.wsf`, `launch.hta`: the WSH objects sit in `CreateObject("...")` lines inside markup, and the starter
  dropper rule's `.Run(` needs a parenthesis that VBScript does not use. Only the dropper-marker heuristic fired.
- `archives/deep.zip`: a three-level zip is deeper than `archive_max_depth` (2). Not inspected, and only a
  0-point note was given. Real weakness: nesting is a cheap evasion.
- `packed/helper.dll`, `packed/agent.bin`: entropy only, held back on purpose.

`tests/test_eval.py` fails if held-out detection (count or rate) falls, or if either split's clean false-positive
rate rises, against `sentinel/data/eval_baseline.json`. It also requires at least 60 threats and 60 clean files
across both sets, and no sample in both sets (the shared minimal PE stub of name-trick samples excepted).

CI on the Item 3 commit (eed16ef3): green, 6 test jobs plus 3 build jobs.

## Item 4: fleet check-in (lean)

Shipped: `sentinel/fleet.py` (payload, signing, sender), `sentinel/fleet_server.py` (verification, storage,
stale sweep, Fleet page), `[fleet]` and `[fleet_server]` config, `sentinel fleet checkin [--print]`,
`sentinel fleet new-secret`, `sentinel fleet-server`, a doctor line "Fleet check-in", `docs/FLEET.md`,
and `tests/test_fleet.py` (35 tests).

Decisions:
- **Off by default.** `[fleet] enabled = false` sends nothing. Doctor reports PASS "off (the default)".
- **Payload by whitelist, not by filtering.** `status --json` contains the last scan's target path and alert
  titles with paths, so the check-in is rebuilt field by field from states, counts, versions and doctor
  check *ids*. The server runs the same whitelist on what it receives, so neither side can add a field.
  A test puts a patient-file path into a scan and an alert, and checks that none of it reaches the payload.
- **Signature over the raw body; client id in a header.** The server finds the secret, verifies the HMAC
  and only then parses JSON. The header must match the signed `client_id`. Unknown client and bad signature
  give the same 401, so client ids can't be enumerated.
- **Replay.** The timestamp (±300 s) and a 24-byte random nonce are covered by the HMAC. Nonces are stored
  per client for twice the skew window. After that, the timestamp check refuses the old message anyway.
- **Secrets.** Per client from env only: `GLEYDE_FLEET_SECRET` on PCs, `GLEYDE_FLEET_SECRET_<ID>` on the
  server, at least 32 characters. The config loader already refuses any key named like a secret. Delivery
  errors are redacted before they are stored.
- **HTTPS** is required for the URL except localhost/127.0.0.1/::1. The server refuses to listen beyond
  loopback without TLS. The intended set-up is 127.0.0.1 behind a TLS reverse proxy named in `allowed_hosts`.
- **Same protections as the dashboard.** The fleet server reuses `dashboard.auth` (argon2, sessions,
  throttle, CSRF, Host check) and the dashboard's security headers. `/api/checkin` is the only route
  without a session or CSRF token: it carries no cookies and is authenticated by its HMAC.
- **Machine labels** are reduced to letters, digits and `. _ ( ) ' -`. All text has control and bidi
  characters stripped and its length capped. The Jinja template escapes as well, and a test feeds it a row
  that skipped the sanitiser.
- **Stale machines** turn red after `stale_minutes` (45, three missed check-ins). A sweep thread raises one
  `fleet_stale` alert (high) per silence through the normal AlertEngine. The next check-in clears it and
  raises a `recovered` (info) alert.
- The PC sends from the scheduler service's tick, in a background thread, so a slow server never blocks
  scheduled scans.

Verified: 35 tests with a mocked network, covering signature failure, unknown client, header/body mismatch,
replay, clock skew both ways, a nonce after the window, an oversized body (declared and streamed), garbage
bodies, hostile values, login, CSRF, Host, stale and recovery alerts, doctor and CLI. One manual run over
real HTTP on 127.0.0.1 with uvicorn: a check-in was stored, a wrong secret was refused, the page sat behind
login and a bad Host was refused.
**Not verified on the real internet:** TLS, reverse proxies, NAT and proxies at client sites, real clock drift.

# Phase 3A

Branch `phase-3a`, from `phase-2b2`. Not merged to main.

## SUMMARY

**CI matrix: green.** All 6 jobs pass on the Item 4 commit (run 47446092704, `ef353056`). Skips are explicit,
with reasons printed by `-rs`; no failure is hidden.

| Platform | Python | Passed | Skipped | Failed | PDF engine |
|---|---|---|---|---|---|
| ubuntu-latest | 3.11 | 661 | 7 | 0 | WeasyPrint |
| ubuntu-latest | 3.12 | 661 | 7 | 0 | WeasyPrint |
| macos-latest | 3.11 | 655 | 13 | 0 | WeasyPrint |
| macos-latest | 3.12 | 655 | 13 | 0 | WeasyPrint |
| windows-latest | 3.11 | 648 | 20 | 0 | ReportLab (automatic fallback) |
| windows-latest | 3.12 | 648 | 20 | 0 | ReportLab (automatic fallback) |
| local Linux (root) | 3.13 | 667 | 1 | 0 | WeasyPrint (3 runs in a row, ~54 s each) |

Skips: Ubuntu 7 = fanotify tests (CI is not root). macOS adds inotify-only and /proc tests. Windows adds
POSIX mode bits, chmod-000, symlinks, `cat`/`chown`, the ctime cache test (Windows ctime is creation
time) and the WeasyPrint-specific tests (the ReportLab fallback is tested on all three).

**Shipped (4 of 4 items, nothing BLOCKED)**
1. CI on Linux/Windows/macOS x 3.11/3.12 with pip cache and a README badge. CI found **real bugs**, all
   fixed: Windows allowlist globs never matched (no drive letter); the scan cache crashed on 64-bit
   Windows file ids (most of the 69 first Windows failures); `service install --dry-run` hid the task
   XML on Windows; **macOS raised false canary alerts** right after deploy (FSEvents replay). PDF falls
   back to ReportLab automatically (Windows by default, anywhere WeasyPrint fails).
2. Unique files per month + total checks in the report; `sentinel alerts ack` + dashboard Acknowledge
   (CSRF); open alerts = unacknowledged; alerts go through a persistent outbox with a worker, per-send
   timeout and retries (a hung mail server no longer delays anything: tested with a transport that
   never returns); clean-stop markers so planned restarts are not outages.
3. `sentinel eval` + `EVAL_REPORT.md` + regression test. Synthetic corpus, starter rules:
   **13/21 synthetic threats would be quarantined (21/21 flagged), 0/16 clean lookalikes quarantined
   (8/16 flagged).** This is NOT a real-world catch rate and must not be quoted as one.
4. Website and email-domain monitor: `sentinel web add|remove|list|check`, uptime + response time,
   HTTPS redirect, certificate expiry (30/14/7 days), security headers, SPF/DKIM/DMARC with a plain
   verdict, alerts with dedupe, Websites dashboard page, monthly report section. Only GET/HEAD, TLS
   handshake and DNS TXT; a test runs the real network code against fake sockets to prove it.

**BLOCKED**: nothing.

**Still weak (be honest with clients)**
- **Detection**: a lone suspicious-tier rule (PowerShell cradle, shadow-copy wiping, credential tools),
  a packed-looking new executable and a dropper inside a zip are flagged but **not quarantined**. Real
  malware is harder than the synthetic corpus; the real catch rate is unknown.
- **Website monitor was never run against the live internet** (sandbox proxy; brief said mock). One
  vantage point (the client's own machine): a local outage looks like a site outage. DKIM is only
  checked under ~30 common selector names. On Windows, DNS lookups go to 1.1.1.1/8.8.8.8 unless
  `[web] dns_servers` is set.
- fanotify (process attribution with a pid) is only tested locally as root, never in CI.
- "Unique files" misses files that only the real-time watcher saw and that were clean (they are not
  stored unless `record_clean` is on); they still count in "checks".
- Windows: PDFs use the plainer ReportLab layout; scan cache can miss a same-size, same-mtime rewrite
  (ctime is creation time there); chmod-based tests can't run.
- The alert outbox worker lives in the process that queued the message. Short CLI commands wait up to
  2 x timeout + 5 s; anything still queued is sent by the next process that runs the alert engine
  (scheduler service, watchers), not lost.
- Item 1 took several commits (CI can only be tested by pushing). The rule was one commit per item.

**Shield page promises that are now real** (full table in docs/SHIELD_OPERATIONS.md section 7)
- Uptime and SSL alerts: real (basic, single vantage point, every 15 min).
- SPF / DKIM / DMARC watch: real (DKIM limited to common selectors).
- Website security-header check: real.
- Monthly report now covers websites and email domains as well as the machine.
- Still NOT real: outdated software / plugin alerts, website malware scanning, a letter grade.

## Decisions made without asking

- **Item 1 needs several commits.** "One commit per item" cannot hold for CI work: each fix has to be pushed
  to be tested on Windows/macOS. Item 1 is a series of small commits, each passing the full local suite.
- **CI runs cancel each other.** The workflow uses `concurrency: cancel-in-progress`, so a push cancels the
  run before it. Only the last run of a branch counts.
- **Artifacts can't be downloaded from this sandbox** (the proxy blocks the blob host), so failures are read
  from job logs; pytest runs with `-rfEs` so every failure and skip reason is in the log.
- **PDF on Windows: ReportLab by default.** WeasyPrint needs Pango, which Windows does not have.
  `GLEYDE_PDF_ENGINE=auto|weasyprint|reportlab`; auto = ReportLab on Windows, WeasyPrint elsewhere if it
  loads, ReportLab if WeasyPrint is missing or fails at render time. The ReportLab version is plainer
  (no dark/gold design) but has the same content and the SAMPLE DATA watermark.
- **Windows file ids are 64-bit unsigned**; SQLite integers are signed. The scan cache stores them as the
  same bits read as signed (no collisions, same equality).
- **macOS FSEvents replays recent writes** to a watched folder when the watcher starts, so canaries that
  were just deployed showed up as "modified" (a false critical alert on real Macs, not only in the test).
  Off Linux, a modified/attrib event for a canary whose mtime, ctime, size, inode and mode have not changed
  is ignored. A real write changes mtime/size and still alerts. Linux (inotify/fanotify) is unchanged.
- **Unique files**: counted as distinct paths in `scan_results` for the month. The real-time watcher does
  not store clean results unless `record_clean` is on, so files that only the real-time watcher saw are in
  "checks" but not in "unique files". The report says "Unique files checked (N checks in all)".
- **Alerts are queued by default.** `AlertEngine` sends inline only when a caller passes its own transports
  (tests that inspect what was sent). Every real path (watchers, scheduler, CLI, dashboard) queues.
- **Open alerts** = unacknowledged critical, high and medium. Info alerts are never "open". An acknowledged
  alert that happens again (same source and subject, collapsed by dedup) opens again.
- **Planned restart** = a clean stop followed by a restart within 1 hour: excluded from the uptime window.
  A clean stop longer than that counts as down time (it was not watching) but not as an outage. A gap
  with no clean-stop marker is an outage as before.

## Item 1: CI on Linux, Windows and macOS

Workflow `.github/workflows/gleyde-sentinel.yml`: ubuntu/windows/macos x Python 3.11/3.12, pip cache,
Pango from apt/brew, `GLEYDE_ALERTS_DRY_RUN=1`, junit artifact. Badge in README.

Real bugs CI found (not just test problems):
- Windows: allowlist globs that start with `/` or `\` never matched (no drive letter). Fixed.
- Windows: the scan cache crashed (`OverflowError`) on 64-bit file ids. Fixed. This one bug caused ~60 of
  the first Windows failures.
- Windows: `service install --dry-run` printed nothing for the task XML (UTF-16). Fixed. Service plans for
  another OS no longer get this machine's drive letter on the config path.
- macOS: replayed FSEvents gave false canary "modified" events. Fixed (above).
- macOS: WeasyPrint could not find Homebrew's Pango; CI sets `DYLD_FALLBACK_LIBRARY_PATH`.

Explicit skips (reason shown with `-rs`): fanotify tests (Linux + root only); inotify open/read events
(Linux only); /proc tests; POSIX mode bits and chmod-000 unreadable files (Windows); faked ctime (Windows
ctime is creation time); WeasyPrint tests where Pango is missing.

## Item 2: honest numbers and operational fixes

- Files checked: `files` = unique files in the month, `file_checks` = total file checks; report text
  "ran N scan(s) covering M different file(s)".
- `sentinel alerts ack ID... | --all-open`; dashboard Acknowledge button (POST + CSRF), "open (N)" filter,
  State column. `status --json` open_alerts = unacknowledged only, with its definition.
- Alert outbox (`sentinel/alerts/outbox.py`): persistent queue + worker thread, per-send timeout,
  retries 1/5/30 min, then digest. Test with a transport that hangs forever: raising + checking + a
  heartbeat take well under 1 s, the hung send times out, the channel is not retried while hung, the
  other channel is delivered, the alert returns to the digest.
- Uptime: watchers/scheduler write a clean-stop marker on shutdown; planned restarts are not outages.
- Tests: `tests/test_ops_3a.py` (12).
- The canary watcher now also turns SIGTERM (service stop) into a clean shutdown, like the file watcher and
  the scheduler already did, so its clean-stop marker is written.

## Item 3: measured detection (`sentinel eval`)

`sentinel/evaluation.py`, `sentinel eval`, `EVAL_REPORT.md`, `sentinel/data/eval_baseline.json`,
`tests/test_eval.py` (7).

Result (starter rules, no community ruleset, Linux): **13 of 21 synthetic threats would be quarantined,
21 of 21 flagged; 0 of 16 clean lookalikes would be quarantined, 8 of 16 flagged.** High tier fired on
every expected sample and on no clean file; suspicious tier the same.

What it shows honestly:
- EICAR in every delivery (plain, renamed, padded, zip, nested zip, gzip, tar) is caught.
- Disguised names are caught (they score name + "recently changed executable").
- **Missed by design**: a lone suspicious-tier rule (PowerShell cradle, shadow-copy wiping, credential
  tools) scores 60-65 and is only flagged. A packed-looking executable (entropy + new) scores 45. A dropper
  inside a zip is capped at 69 (one kind of signal). A gzip holding a double-extension stub scores 60.
  These are real gaps for a "set and forget" client: they would be reported, not quarantined.
- Clean lookalikes are never quarantined, but half are flagged (20-25 points from "recently changed
  executable" or entropy). That is noise in reports, not quarantine.

Decisions:
- No AMTSO PUA test file: its exact content could not be verified offline, and a guessed string measures
  nothing. Said so in the report.
- The location signal is off for the run (the corpus sits in a temp folder, which would inflate scores).
- The regression gate compares counts AND names (a newly missed sample fails even if another one is now
  caught), plus clean "flagged" count, against the committed baseline.
- The generator's own source must not match any rule (the FP gate scans the project); patterns are split
  and joined at run time, and a test checks it.
- I did not tune any rule or score to make the numbers look better.

## Item 4: website and email-domain monitor

`sentinel/webmon.py`, `sentinel web add|remove|list|check`, `[web]` config, `websites` + `web_checks`
tables, dashboard Websites page (add / check now / remove, all POST + CSRF), monthly report section
(HTML and the ReportLab fallback), problems/actions in the report, scheduler hook (background thread).
Tests: `tests/test_webmon.py` (45), every network call mocked.

Decisions:
- **Standard library only.** No DNS library is a dependency, so TXT lookups use a ~100-line RFC 1035
  client (UDP, TCP when truncated). DNS servers: `[web] dns_servers`, else /etc/resolv.conf, else
  1.1.1.1 and 8.8.8.8. On Windows there is no resolv.conf, so the public resolvers are used: the
  monitored domain names go to Cloudflare/Google DNS there. Documented; set dns_servers to avoid it.
- **Up = any HTTP answer below 500.** A 403 from a firewall that dislikes our User-Agent is not "down".
  "Down" needs 2 failures in a row (one blip is not an outage).
- **Redirects are only followed within the added domain** (www and subdomains included), max 5. A
  redirect to another site is reported, not followed: we only contact domains the user added.
- **Requests are GET only** (HEAD allowed by the code, not used): plain URL, no query, no body, no
  cookies, no credentials, a User-Agent that says what it is. The `Net` class refuses anything else.
- **Alert severities**: down / cert invalid / expired / <= 7 days: high. 30 and 14 days, no HTTPS
  redirect, email partial/poor: medium. Missing headers, back up: info. One alert per cert threshold;
  email alerts re-open only when the set of issues changes.
- **DKIM can't be proven absent** (selectors are arbitrary names): ~30 common selectors are checked and
  the verdict says "not found under common names", never "no DKIM".
- **Not tested against the live internet.** This sandbox's network goes through an HTTP proxy, so raw
  DNS/TLS from here would not show anything real, and the brief says to mock all network calls. The
  network code is covered by tests against fake sockets (including the safety test). First real use
  should be a `sentinel web check` on a domain the operator owns, checked by eye.

Safety test (`test_only_get_head_tls_and_dns_leave_the_machine`): the REAL `Net` class runs a full deep
check with `http.client`, `ssl`, `socket.create_connection` and `socket.socket` replaced by recorders.
It fails if any HTTP method other than GET/HEAD is used, a request carries a body, a query, cookies or
credentials, anything is written over the TLS socket, any TCP connection goes to a port other than 443,
or any DNS packet is not a standard TXT query. Plus: `Net.request` refuses POST/PUT/DELETE/OPTIONS/PATCH/
TRACE/CONNECT and URLs with credentials or queries, and the module source contains no other methods.

# Phase 2B-2

Branch `phase-2b2`, from `phase-2b-alerts`. Not merged to main.

## SUMMARY

**Shipped (5 of 5 items, 5 commits, nothing BLOCKED).** Suite: 597 passed, 1 skipped (fanotify-as-non-root),
three runs in a row (51.9 s, 51.2 s, 51.5 s) and once with 6 busy-loop processes on 4 CPUs (83.9 s), all green.

1. **Rate limits**: the hourly per-channel cap stays (overflow -> digest). Critical alerts have their own
   bucket (sms 20 / email 60 per hour) and don't consume the normal one. "N more alert(s) suppressed"
   message: one per channel per hour, by severity.
2. **Monthly security report**: `report generate --month [--client] [--sample]`, WeasyPrint PDF + HTML,
   dark/gold, config logo. Status Protected / Needs attention, plain-English summary, real uptime
   (new heartbeat history table), trend vs last month, actions from findings. Empty month = "No threats
   detected". Sample mode watermarked. `report schedule` + scheduler hook writes on the 1st and emails
   the PDF (new attachment support in SMTP / SendGrid / dry-run). Hostile names escaped, shortened,
   control/bidi chars made visible; the PDF renderer can only load data: URIs.
3. **Client profile** `[client]` (name, machines, contacts, plan, email_to, sms_to, routes) in alerts,
   digest, reports, dashboard header; `sentinel status --json`.
4. **Dashboard**: Alerts (delivery + suppressed counts, Send test alert: POST + CSRF + 1/min, 5/h),
   Schedules (+ monthly report schedule), Reports (download saved files, build any month).
5. **Verification**: end-to-end mock simulation (canary -> scan fails -> watcher stops -> recovers ->
   report -> emailed PDF) with a full redaction sweep. **It found a real leak**: canary events stored the
   intruder's command line raw (credentials included) in the DB and canary log. Fixed (redacted).

**BLOCKED**: nothing.

**Weak / be aware**
- Uptime history starts with this build. Every earlier month reports "no data" for uptime.
  A gap over 5 minutes = outage; short restarts under that count as up.
- "Open alerts" in status --json is a heuristic (digest-pending, or critical/high/medium in 24 h):
  there is no acknowledge feature.
- `--client` / `machines` are labels. No multi-machine aggregation: one report per machine.
- "Files checked" sums files per scan, so a file scanned nightly counts 30 times a month.
- The suppressed summary, digest and monthly email only happen while a Sentinel service runs
  (scheduler, or a watcher for alerts). If nothing runs, nothing is sent; status/dashboard still show it.
- Report email retries 3 times, 6 h apart, then a medium alert, which itself needs working delivery.
- The test-alert button sends **real** messages once real transports are configured (rate-limited).
- Sample report numbers are fixed, not derived from anything.
- WeasyPrint warns that HarfBuzz-Subset will be required in future versions (filtered in tests).
- Redaction of third-party command lines catches our env secrets and common shapes only.

**Untested on macOS and Windows** (all testing was on Linux, as root, in a container)
- WeasyPrint on Windows needs the GTK/Pango runtime; on macOS `brew install pango`. The ReportLab fallback
  is tested only by code path, not by uninstalling WeasyPrint.
- Uptime recording under launchd / Windows scheduled tasks (sleep/wake, service restarts).
- Report file mode 0600 has no effect on Windows ACLs. The symlink-refusal test is skipped there.
- SMTP/SendGrid attachments against real servers: tested only against mocks (by design: no real email).
- Dashboard pages in real browsers (tested with TestClient only).

**Shield page promises** (details in docs/SHIELD_OPERATIONS.md section 7)
- **Real**: instant email alerts; alerts by email and text (need credentials, dry-run until set).
- **Partly real**: monthly security report (what changed + recommendations, but no letter grade, and it
  covers machine files, not a website); weekly/daily scans and "20+ checks" (file scans, not website scans).
- **Not real**: website monitoring, uptime/SSL alerts for a site, SPF/DKIM/DMARC watch, outdated
  software/plugin alerts. Sentinel is an endpoint file scanner; the page describes a website monitor.
- **Not software**: owner-verified deeper checks, priority response, hands-on help, review calls.

## Decisions made without asking
- Item 1: "critical alerts bypass the cap but have their own higher limit" is a second bucket,
  `[alerts.critical_rate_limit_per_hour]`, defaulting to sms 20 / email 60 (4x / 3x the normal caps).
  Criticals do not count against the normal cap and normal alerts do not count against the critical cap.
- Item 1: the "N more alerts suppressed" message is its own bucket, at most one per channel per hour,
  so a flood cannot make the summary itself spam. It is sent from `alerts check` (every check_interval),
  counts every rate-limited delivery since the last summary, and breaks the count down by severity.
- Item 2: PDF engine is **WeasyPrint** (70.0 installed and renders here). It is an optional extra
  (`pip install gleyde-sentinel[pdf]`) because it needs Pango, which Windows does not ship. Without it,
  the same facts go into a plainer ReportLab PDF (ReportLab is already a hard dependency).
- Item 2: `report generate` is a new client-facing report next to the existing `report monthly`
  (technical audit, unchanged). The scheduler hook now writes the client report (the old
  `monthly.maybe_generate` hook is gone); the audit is still on the CLI and the dashboard.
- Item 2: uptime needed history, which did not exist (heartbeats kept only the latest row). New `uptime`
  table: one row per unbroken run of heartbeats; a gap over 5 minutes counts as down. Uptime is measured
  from the first heartbeat ever if that falls inside the month. No heartbeat at all = "no data", never 100%.
  Consequence: **uptime for any month before this build is "no data"**.
- Item 2: "Needs attention" when any of: decoy events, high-risk files not quarantined, failed or missed
  scheduled scans, no scans in a finished month, nothing ran at all, a component under
  `[reports] uptime_target` (95%), quarantine key blocked, alert deliveries failed. Quarantined threats
  alone stay "Protected" (they were handled) but get a "review them" action.
- Item 2: `report schedule` is a status / `--run-now` command; the actual monthly run is the scheduler
  daemon's tick (the 1st, or the first tick after it if the machine was off). Email is opt-in
  (`[reports] email_monthly`), recipients `[reports] email_to`, else client contacts, else `[alerts] email_to`.
  A failed email is retried every 6 h, 3 attempts, then a medium alert. Months that ended before Sentinel
  was installed are skipped, not reported as empty.
- Item 2: `--client NAME` only changes the name on the report and the file name. Each install reports on
  its own machine's database: there is no multi-machine aggregation.

- Item 3: client routing = `[client] email_to / sms_to` (override `[alerts]` recipients) and
  `[client.routes]` (per-severity override of `[alerts.routes]`). Transports, rate limits and
  credentials stay in `[alerts]` / env. `plan` is a label only: it does not change scan frequency or
  features. `machines` is informational: each machine runs its own Sentinel, nothing aggregates them.
- Item 3: "open alerts" in `status --json`: there is no acknowledge feature, so open = waiting for the
  digest, or critical/high/medium raised or repeated in the last 24 h. Stated in the JSON
  (`window_hours`) and in the module docstring.
- Item 3: the key's *source* (env / keyring / legacy-file) is reported, never the key.

- Item 4: the "Test alert" button is limited for everyone, CLI included (it counts `kind='test'`
  deliveries): one every 60 s, 5 per hour. Over the limit it redirects with a fixed message; the query
  string only selects one of three canned messages, so nothing user-supplied is reflected.
- Item 4: saved report files are served only as attachments, only for names matching
  `^[a-z0-9][a-z0-9-]*\.(pdf|html)$` directly inside the reports folder (symlinks refused), with a
  `sandbox` CSP that runs nothing. The on-demand client report HTML gets the same CSP.

## Item 1: rate limits
- `alert_deliveries.bucket` (normal | critical | summary) added by migration. The hourly count is per
  channel per bucket over sent and dry-run deliveries.
- Over the cap: status `rate_limited`, alert flagged for the daily digest (unchanged behaviour).
- `AlertEngine.send_suppressed_summaries()` runs inside `check()` before the digest. A failed summary
  is retried at the next check (the watermark only moves on success).
- Tests: `test_rate_limit_overflows_to_digest` now uses high severity (critical no longer shares the
  normal cap); new tests for the critical bucket, the summary message and config validation.
- Full suite: 543 passed, 1 skipped.

## Item 2: monthly security report
- `sentinel report generate --month YYYY-MM [--client NAME] [--sample] [--format] [--out]` writes
  `security-YYYY-MM[-client].{pdf,html}` (0600). Dark theme, gold accents, `[reports] brand_name` and
  `[reports] logo` (PNG/JPEG only, checked by magic bytes, <= 512 KB, embedded as a data: URI).
- Contents: status badge (Protected / Needs attention), headline ("No threats detected" when clean),
  plain-English summary, scans and files, threats quarantined (path, SHA-256, score), decoy events
  (process and user, never the command line), uptime per component with outages, alerts raised / sent /
  dry-run / rate-limited / failed, ruleset version, month-over-month table, recommended actions built
  only from the findings.
- Hostile data: Jinja autoescape, plus `safe_text` turns control, bidi and zero-width characters into
  visible `\uXXXX` and shortens values over 160 chars in the middle; CSS wraps anywhere. WeasyPrint gets
  a fetcher that only allows `data:` URIs (tested: file://, http(s) refused). The HTML has a CSP meta.
- `--sample`: fixed made-up data, `sample-` file prefix, a fixed-position "SAMPLE DATA" watermark that
  WeasyPrint repeats on every page, plus a banner. Writes nothing to the database.
- Email attachments: `Attachment` on `Message`; SMTP (MIME) and SendGrid (base64) send it; the dry-run
  outbox records name, type, size and SHA-256 only, never the bytes. 10 MB cap.
- Tests: tests/test_security_report.py (16) and `test_email_attachments`. Uptime, empty month, nothing
  ran, normal month (EICAR + canary + alerts), protected-with-quarantine, hostile names (HTML and PDF
  text), external fetch refusal, logo checks, sample watermark, CLI, schedule email once, retry then
  alert, skip before install, schedule without email, `report schedule` CLI.
- Full suite: 559 passed, 1 skipped.

## Item 3: client profile and status
- `[client]`: name, machines, contacts, plan, email_to, sms_to, `[client.routes]`. Validated (addresses,
  phone shape, known severities/channels, one-line name and plan, secret-looking keys refused).
- Client name in: SMS and email alert text and subjects (`Gleyde Sentinel · Acme Dental`), the digest, the
  "suppressed" summary, the monthly report (header, file name), `sentinel status`.
- `sentinel status --json`: schema 1; watchers (canary, file watcher, scheduler) with state and last beat,
  last scan, last scheduled run, overdue schedules, open alerts (count, by severity, suppressed in 24 h,
  latest 10), key (source, blocked, live blocker), ruleset (active version, rule count, FP-gate disabled,
  last sync), `ok` + `problems`. Exit 4 if a watcher is down, as before. Every string is redacted.
- Tests: tests/test_client_status.py (14): profile load, 7 rejections, alerts carry name and routing,
  client recipients satisfy the transport check, report shows the client, status JSON (fresh, busy with
  a secret in an alert title and a stale watcher), CLI.
- Full suite: 573 passed, 1 skipped.

## Item 4: dashboard pages
- Alerts: delivery cards (24 h: alerts, sent, dry-run, suppressed, failed), a 24 h / 7 d / all table,
  normal and critical hourly limits, suppressed count per channel, the "more alerts suppressed"
  messages, history with per-alert delivery status (unchanged), recent digests, and a
  **Send test alert** POST form (login + CSRF + same-origin + rate limit).
- Schedules: existing schedule table (next run, last run, status, MISSED) plus a Monthly report row
  (on/off, email on/off and recipient count, next run, last run with status and attempts).
- Reports: saved files (client reports, samples, technical audits) with size, time and Download;
  per month "Client report" PDF/HTML built on demand and the technical audit as before.
- Header shows the client name and plan when set. The dashboard is no longer strictly read-only: the
  module docstring says so.
- Tests: tests/test_dashboard_2b2.py (22): login required on every new route, test alert refused
  without login, without/with a bad CSRF token and cross-origin; rate limit (gap and hourly cap);
  failure shown; hostile titles, details, targets and client name escaped; downloads; 9 traversal
  names and a symlink refused.
- Full suite: 595 passed, 1 skipped.

## Item 5: verification
- New: tests/test_e2e_2b2.py. End-to-end on mock transports with client "Acme Dental": decoy file opened by
  a process whose command line carries the SMTP password, SendGrid key and Twilio token -> critical SMS +
  email; nightly scan target removed -> scheduled run failed -> high alert, email transport failing with
  the password in its error (stored redacted, alert kept for the digest); canary watcher stopped ->
  "Canary watcher is DOWN" email with the client name to the client's recipients; watcher back -> info
  "back up"; status --json; month report = Needs attention for the decoy and the failed scan; scheduled
  monthly email with the PDF attached.
- Redaction sweep after that run: the whole SQLite dump, every file under data_dir (outbox, canary log,
  report HTML, PDF text, WAL), 9 dashboard pages and exports, every sent message and attachment,
  status JSON, the engine/scheduler log and stderr. Checked for each secret in plain, URL-encoded and
  basic-auth base64 form. Plus a transport that raises with credentials in the exception.
- **Bug found and fixed**: canary events stored and logged the intruding process's command line raw,
  so a credential on that command line ended up in the database and canary log. The watcher now
  redacts `cmdline` before storing and logging (attribution kept: process, pid, user, exe).
- Rate limit tests (item 1), report tests for empty / normal / hostile data (item 2) are listed above.
- Docs: README (Phase 2B-2 title, env var table with the alert credentials, CLI rows, rate limits,
  monthly report, client profile, status --json, dashboard pages), sentinel.example.toml (critical cap,
  [reports] keys, [client]), new docs/SHIELD_OPERATIONS.md (onboarding, credentials, daily checks,
  alert runbook, monthly report, upgrades, Shield page promises vs reality).
- Full suite before commit: 597 passed, 1 skipped. Stress results (3 runs + CPU load) in the summary.

# Phase 2B: scheduled scans, alerts, monthly reports

Branch `phase-2b-alerts`, from `phase-2a-detection` at f0125f8. Not merged to main.

## SUMMARY

One commit per item (0, 1, 2, 3) plus one test-hardening commit. Full suite **540 passed, 1 skipped** (root-only
skip as before), three times in a row; the Phase 2B and real-time test files (121 tests) 5x under full CPU load: all
passed. One latent flake found by reading, fixed before the runs (a leftover background alert thread could hold
the in-process check lock in the immediate-canary test).

**Your message was cut off** mid item 2 ("...Rate limit"). Everything after that is my inference: per-channel hourly
rate limits overflowing into the digest, and an item 3 "monthly reports" built only from the title. Check both
against what you meant.

**Shipped**
0. Watcher/scan quarantine refusal is loud: one stderr line at start-up and one on the first refusal (no
   `--verbose` needed), recorded state, `sentinel status` QUARANTINE BLOCKED / KEY MISSING, dashboard banner.
   Starter rules went through an FP gate (20,417 clean files): 3 rules tightened, 4 hits -> 0. New
   `rules fpcheck --starter` with a disabled list honoured by the scanner and workers.
1. Scheduled scans: `sentinel schedule add|list|remove|run-now|runs|daemon`, daily/weekly/cron/interval, quick/full
   profiles on the incremental cache, third service (`service install --scheduler`), missed runs run once on wake,
   OS file lock against overlap, every run recorded, failed/partial/missed/skipped visible and alerted.
2. Alert engine: 7 source types as specified, critical/high/medium/info with per-severity routing to SMS, email or
   a daily digest; dedup with counts, burst grouping, per-channel hourly rate limits (overflow -> digest, nothing
   dropped), reminders and recoveries for conditions. Dry-run by default; SMTP (TLS only), SendGrid, Twilio with
   env-only credentials; secret-looking config keys refused; all stored/logged text redacted. Alerts page.
3. Monthly report (HTML/PDF, local only) written by the scheduler on the 1st, info alert with the path; CLI and
   dashboard Reports page.

**BLOCKED**: nothing.

**Never done, by rule**: no real email or SMS was sent; no SMTP server, SendGrid or Twilio endpoint was contacted.
Their request shapes are tested against mocked SMTP objects and `httpx.MockTransport` only. The first real send is
yours: `sentinel alerts test` after setting the transport and env credentials.

**Still weak (blunt)**
- **Alerts need a running Sentinel process.** The checks run in the scheduler daemon and in the two watchers'
  heartbeat threads. If none of these services is installed or all are dead, nothing alerts; only `sentinel
  status` and the dashboard show the state. Install at least the scheduler service.
- Canary alerts fire immediately unless an alert check is already running at that moment; then they go out on the
  next check (<= 30 s).
- Delivery runs inside the check (no queue): a hanging SMTP server delays the next checks by up to `timeout` per send.
- No acknowledge/resolve for alerts (the dashboard is read-only); dedup is time-window based only.
- Redaction is pattern + known-env-value based; a credential in an unexpected shape from a provider error could slip
  through. Errors are also truncated to 500 chars.
- Schedules use local time; a time-zone change shifts them. Months in reports are UTC.
- Starter rules: the cradle rule now ignores ELF/Mach-O and files over 2 MB; the UPX rule only looks at the first
  1 KB. Both are deliberate FP trades that lose some detections.
- The starter FP gate is manual (`rules fpcheck --starter`); nobody runs it on Windows corpora yet.
- Permission-denied scan targets are tested by monkeypatching (as root everything is readable).
- Phase 2A weaknesses not addressed here still stand (PE rules untested for FPs, catch rate unmeasured, post-write
  scanning only).

**Not tested on macOS or Windows (none of Phase 2B ran there)**
- The scheduler's launchd plist and Task Scheduler XML (generated and unit-checked only).
- `msvcrt.locking` for the schedule and alert locks (only the POSIX `flock` path ran, incl. cross-process).
- Local-time cron with DST on those platforms (`time.mktime` behaviour), and sleep/wake detection in practice
  (tested with a fake clock, not a real suspend).
- Dry-run outbox and report file permissions (0600 is POSIX; on Windows the mode is mostly ignored).

## Decisions made without asking

- **The spec was cut off** mid-sentence in item 2 ("Deduplication and throttling: ... Rate limit"). Everything after
  that point is inferred and marked as such: item 2 is finished with per-channel rate limits, a digest and
  delivery logging; item 3 "monthly reports" (from the title only) is a local report file, nothing sent unless a
  route explicitly asks for it. Final steps copy Phase 2A's: suite 3x, SUMMARY at the top of this section, push.
- Phase 2B is logged above Phase 2A in this file so the newest summary is the first thing you read.

## Item 0: Phase 2A gaps

**Quarantine refused for lack of a key.** New `keystore.quarantine_blocker()` (never creates a key) and a recorded
state (`settings.quarantine_blocked`: message, who reported it, since, last, files refused).
- `watch-files` checks at start-up and prints one line to stderr **without** `--verbose`, records the state, and
  prints one more line on the first actual refusal (not one per file; re-arms after a successful quarantine).
- `sentinel scan` records the same state; any successful vault open clears it.
- New `sentinel status` (alias of `canary status`): QUARANTINE BLOCKED (recorded by a scan or a watcher, which may run
  with a different environment than your shell) or QUARANTINE KEY MISSING (live check for this shell).
- Dashboard: a red QUARANTINE BLOCKED banner on every page.
- Decision: the warning goes to stderr. A service has stderr pointed at /dev/null, so for services the visible
  channels are status, the dashboard and (item 2) an alert.

**Starter rules through the FP gate.** Ran `sentinel/rules/starter.yar` over 20,417 clean files (default corpus
roots, no per-root cap): 4 hits, all fixed in the rules or the source rather than disabled:
| Rule | Clean file | Fix |
|---|---|---|
| PowerShell_Download_Cradle | /usr/bin/git-lfs (11 MB Go ELF, words MBs apart) | `filesize < 2MB`, not ELF/Mach-O |
| PowerShell_Download_Cradle | tests/test_yara.py (spelled-out fixture) | fixture assembled from pieces |
| Packed_UPX_Executable | /usr/lib/php/.../fileinfo.so (libmagic signature table) | UPX markers must be in the first 1 KB (headers) |
| Suspicious_Script_Dropper | sentinel/scanner/checks.py (its own marker list) | marker literals split |
After: 0 hits on 20,417 files; `rules fpcheck --starter` on the default capped corpus: 0 of 5 rules on 7,103 files.

New `sentinel rules fpcheck --starter [--path DIR]`: runs bundled + local (`<data_dir>/rules`) rules over the clean
corpus and writes `<data_dir>/rulesets/starter_disabled.json`; the scanner skips those rules' matches, the list
is in the cache fingerprint and in worker specs. A corpus below `fp_min_corpus_files` leaves the old list alone.
Decision: the gate is not run automatically at scan time (seconds to minutes of I/O); run it once per machine,
especially on Windows where the Linux corpus says nothing.

Tests: `tests/test_phase2b_gaps.py` (12). Suite: **446 passed, 1 skipped**.
Weak: the tightened cradle rule now misses cradles inside binaries over 2 MB or ELF/Mach-O files; the UPX rule
misses packers that rename sections (it always did for renamed ones).

## Item 1: scheduled scans

- `sentinel schedule add|list|remove|run-now|runs|daemon`; timing as `--daily HH:MM[,HH:MM]`, `--weekly DAYS@HH:MM`,
  `--cron` (5-field, own parser, local time, DST via `mktime`, dom/dow OR rule) or `--every N[m|h|d]` (anchored,
  minimum 5 minutes). Two different daily times are stored as two cron expressions, not a cross product.
- Profiles: **quick** (no archives, >64 MB skipped, own cache file because the cache key includes the config) and
  **full** (same as `sentinel scan`, shares its cache).
- Third service kind `scheduler` (`sentinel service install --scheduler`) on systemd / launchd / Task Scheduler, running
  `sentinel schedule daemon`: ticks every 30 s, heartbeat on its own thread so a long scan does not look like a dead
  daemon. SCHEDULER DOWN in `sentinel status` and the dashboard; overdue schedules listed as MISSED.
- Missed runs: due time + `missed_grace_seconds` (600) passed -> one run, trigger `missed`, `missed_count` recorded,
  next due = next occurrence after now. `run_missed = false` records them without running.
- Overlap: OS file lock (flock / msvcrt.locking) per data dir, shared by daemon and `run-now`; busy -> `skipped`
  row. Stale `running` rows (process died) become `failed (interrupted)` when the lock is next taken.
- `schedule_runs` table: start, end, seconds, status (ok / partial / failed / skipped / missed), message, scan id,
  files, flagged, quarantined, errors, cache hits. Crashes in the runner are caught and recorded, the daemon goes on.
- Dashboard: Schedules page and SCHEDULER badge/banner.
- Smoke test: `--cron "* * * * *"` with the real daemon: one run on the minute (9 files, 0.33 s), SCHEDULER DOWN after stop.

Decisions:
- A daemon loop, not OS-native timers (systemd timers, launchd StartCalendarInterval, schtasks triggers): one code
  path for missed-run, overlap and recording logic on all three platforms.
- "Raised as alerts": item 1 records failures and shows them in status and the dashboard; the alert engine (item 2)
  turns those rows into alerts. Kept apart so item 1 is complete and testable on its own.
- One lock for all schedules, not per schedule: two scheduled scans at once would compete for disk and CPU.
- Partial (some unreadable files) is its own status rather than ok or failed.

Tests: `tests/test_schedule.py` (39), incl. a cross-process lock test. Suite: **486 passed, 1 skipped**.
Weak: times are local; a machine that changes time zone fires at the new local time. Permission-denied on the
target is tested by monkeypatching (as root everything is readable). The Windows lock (msvcrt) and the launchd /
Task Scheduler definitions were only generated, not run.

## Item 2: alert engine

Pipeline (`sentinel/alerts/`): sources read SQLite state that any process wrote -> grouped (more than 5 from one
source in one check = one alert) -> deduplicated (same source + subject within 60 min = count + 1, nothing re-sent)
-> routed by severity -> per-channel hourly rate limit -> transport. Every alert row and every delivery attempt is
stored; dashboard Alerts page, `sentinel alerts list|check|test|digest`, critical/high count on the overview.

- Sources and default severities: canary (critical); quarantine, yara_high (HIGH tier, not already quarantined),
  watcher_down (canary watcher, file watcher, scheduler), scan_failed, key_missing (high); scan_partial,
  scan_missed, ruleset_sync_failed (medium); scan_skipped, recovered (info). `[alerts.severity_overrides]`.
- Event sources use watermarks; the first check starts 24 h back (recent events alert, an old history does not flood
  the channels on install). Condition sources alert on start, every `reminder_hours` (24), and once on recovery.
- Rate limit: sms 5/h, email 20/h by default. Over the limit or failed delivery -> `digest_pending`; the daily digest
  (08:00 local, only if something is waiting) carries them. A digest that fails to send is retried next check.
- Transports: dry-run outbox (`<data_dir>/alerts/outbox.jsonl`, 0600; the default), SMTP (STARTTLS/TLS only),
  SendGrid, Twilio. Real transports only when the config names them, recipients are set and credentials are in the
  environment; otherwise a `Misconfigured` transport records a failed delivery with the reason.
  `GLEYDE_ALERTS_DRY_RUN=1` forces dry-run; conftest sets it for every test and deletes the credential variables.
- Credentials: env only. Config keys that look like secrets (`*password*`, `*token*`, `*secret*`, `*api_key*`,
  `*account_sid*`) are refused at load. Redaction on every stored/logged string: env secret values (plain,
  URL-encoded, base64 basic-auth), Authorization headers, `user:pass@` URLs, `password=`/`token=` pairs,
  SendGrid key shape. `rules sync` failures are recorded redacted (git URLs can carry tokens).
- Who checks: the scheduler daemon after each tick, and the canary/file watchers from their heartbeat threads in a
  background thread (an SMTP timeout cannot stall a heartbeat). A canary event triggers a check immediately.
  Cross-process lock + `check_interval` keep it to one check at a time.
- Smoke test (dry-run, CLI): a failing schedule, an EICAR scan without a key, `alerts check` -> 4 HIGH alerts
  (YARA hit, scheduler down, scheduled scan failed, quarantine blocked), 4 dry-run emails in the outbox.

Decisions:
- **Spec truncated** at "Rate limit": per-channel hourly limits with overflow into the digest is my reading.
- Email API = SendGrid (v3 mail/send), the most common; another provider is a ~30-line transport.
- Canary alerts include process name, pid, user, executable path; **not** the command line (can contain passwords).
- A HIGH YARA hit on a file that was quarantined in the same window is not alerted twice.
- Delivery happens inside the check (no queue/worker). A slow SMTP server delays that check, not scans or heartbeats.
- `sentinel alerts test` is the only command that can send a real message on purpose; it says which transport it used.

Tests: `tests/test_alerts.py` (46): routing, overrides, dedup window, rate limit overflow, grouping, digest
schedule/retry, every source, first-check lookback, no command line, no file contents (unique marker in a flagged
file never reaches DB/outbox), secrets never in DB/outbox, redaction forms, mocked SMTP/SendGrid/Twilio requests and
redacted errors, forced dry-run, misconfiguration, config validation, CLI, dashboard escaping, immediate canary
alert. Suite: **532 passed, 1 skipped**.
Weak: nothing alerts if no Sentinel service runs at all. Real SMTP/SendGrid/Twilio were never contacted (by rule); only
their request shapes are tested against mocks. No acknowledge/resolve workflow for alerts (read-only dashboard).

## Item 3 (inferred from the title): monthly reports

The spec's item list was cut off before any item 3; the title promises "Monthly Reports". Built the conservative
version: a local report, nothing sent.
- `sentinel/monthly.py`, `sentinel report monthly [--month YYYY-MM | --current] [--format html|pdf|both] [--out DIR]`.
- One calendar month (UTC, matching stored timestamps): totals with change vs the previous month; health at report
  time (watchers, scheduler, quarantine key, ruleset, last sync); scheduled runs per schedule plus problem runs;
  top 50 flagged files (latest result per path); quarantine actions; canary events; alerts by severity/source;
  delivery stats. Reuses the existing HTML/PDF renderer (dark/gold theme, escaped).
- Scheduler daemon hook: on the first tick of a month, writes last month's report to
  `<data_dir>/reports/monthly-YYYY-MM.{html,pdf}` (0600) once, and raises an **info** alert with the path (default
  route: digest). A month with no activity (e.g. before install) is marked done silently.
- Dashboard: Reports page (months with activity, saved files, HTML/PDF built on demand).
- Smoke test on the scratch data dir: report shows 2 scans, 1 flagged EICAR file with reasons, the failed schedule,
  4 HIGH alerts, 4 dry-run deliveries, SCHEDULER DOWN and QUARANTINE BLOCKED.

Decisions: the report is never emailed (a notification alert only), canary rows omit command lines, months are UTC
(local-time months would need the stored timestamps converted; noted in the report itself). `[reports] monthly`,
`formats`.

Tests: `tests/test_monthly.py` (6): bounds, content, no file contents / command lines in HTML, PDF validity, 0600,
empty month, once-per-month hook + alert, CLI, dashboard export and bad month. Suite: **540 passed, 1 skipped**.
Weak: no retention/cleanup of old report files; the "change vs previous month" is raw counts with no trend over
longer periods.

---

# Phase 2A overnight log

## SUMMARY

Branch `phase-2a-detection` (pushed, not merged). One commit per item: baseline, items 1–7. Full suite **434 passed,
1 skipped** (the skip is an unreadable-file test that cannot work as root), three times in a row, plus the timing-sensitive
files 5x under full CPU load: no flakes found, none fixed.

**Shipped**
1. `sentinel rules sync`: signature-base (DRL 1.1) and ReversingLabs (MIT) by default; Yara-Rules (GPL) and Elastic
   (Elastic License 2.0) opt-in and flagged. Pinned to commit hashes, per-file compile, broken files kept aside,
   licences in `sentinel/rules/SOURCES.md`, synced rules land in staging only.
2. False-positive gate: `rules fpcheck` over system binaries, site-packages and Sentinel's own source; `rules promote`
   refuses anything that did not pass on that exact version. Default set: 1 of 6,799 rules disabled. Four sources:
   83 of 22,627. Regression test: no decisive hit on our own source.
3. Tiers (HIGH / SUSPICIOUS / INFORMATIONAL), family de-duplication, per-tier caps, config overrides, reasons with
   rule, tier, source.
4. Incremental cache (100 % / 99.99 % hits on rerun), worker pool that abandons hung or crashed workers, whole-file
   YARA via mmap in workers, match cap, lossless pruning by file type (four-source set 160.9 s → 27.8 s back to back).
   Default set scans the 7,100-file corpus in 9.7 s vs 21.3 s baseline.
5. Magic-byte typing, disguised-executable signal (60), in-memory zip/tar/gzip inspection with bomb limits, Office
   macro indicators (signal only).
6. `sentinel watch-files` (watchdog + fanotify), settle/debounce, bounded queue with rescan on overflow, loop-safe
   quarantine, FILE WATCHER DOWN, optional second service on all three platforms.
7. Detection matrix, `DETECTION_REPORT.md`, dashboard Rules page, README and example config.

On the clean corpus: **0 files would be quarantined**, before and after (178 flagged vs 177 at baseline).
`setup.exe` 60 → 60, `notes.txt.sh` 35 → 35 (nothing in them for a rule to match; scores come from recency + /tmp).

**BLOCKED**: nothing. No item needed the 3-attempt rule.

**Still weak (blunt)**
- **PE rules are essentially untested for false positives.** The clean corpus is a Linux container: zero Windows PE
  files, no Mach-O, 3 Office docs, 1 PDF. ~12,000 PE-only rules (many HIGH, i.e. allowed to quarantine on their own)
  passed the gate only because they had nothing to fire on. Run `rules fpcheck --path` over a clean Windows install
  before trusting HIGH auto-quarantine on Windows.
- **Detection quality on real malware is unmeasured**, by design (no samples). The matrix proves plumbing, not catch rate.
- Tiering is a name/metadata heuristic. Some rules will be in the wrong tier; overrides exist for that.
- Bundled starter rules skip the FP gate; `PowerShell_Download_Cradle` now matches `/usr/bin/git-lfs` (40 points,
  never quarantines alone).
- The old `recent_executable` check still treats any file starting with "MZ" as an executable (+20).
- A real-time watcher on a box without an OS keychain and without `GLEYDE_QUARANTINE_KEY` flags but cannot quarantine;
  only visible in `--verbose` / scan notices.
- The watcher scans after the write; a dropped file can execute before the settle delay (no exec blocking).
- fanotify mount marks see every write on the mount (filtered, but noisy on a busy root fs).
- Pool start-up (~1 s/worker, rules loaded per worker) on each large real-time batch; no persistent pool.
- 7z/RAR/xz/bzip2/zstd are typed but not opened; encrypted zip members are not inspected.
- Timings in this container varied ~1.7x between runs; treat absolute seconds as rough.

**Not tested on macOS or Windows (none of Phase 2A ran there)**
- watchdog backends: FSEvents (coalesced, directory-level events) and ReadDirectoryChangesW; the directory-walk path
  should cover FSEvents but is unverified.
- launchd plist and Task Scheduler XML for the second service (only generated and unit-checked).
- spawn worker pool, mmap reads and SIGBUS/abandon behaviour; the cache's ctime key (on Windows `st_ctime` is the
  creation time, so the cache relies on size + mtime there).
- fanotify is Linux-only by nature; macOS/Windows run watchdog only.
- git-based `rules sync` with Windows paths and line endings; rule file paths with backslashes.

---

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

## Item 3 — Rule tiers and calibrated scoring

What changed (`sentinel/ruleset/tiers.py`):
- Every rule gets a tier: **HIGH**, **SUSPICIOUS**, **INFORMATIONAL** (or DISABLED via config).
  Order: `[rules.tier_overrides]` (glob on `source/file:rule`, `source:rule` or `rule`) → explicit `tier` meta →
  heuristics on name prefix (`MAL_ APT_ CRIME_ WEBSHELL_` → HIGH, `SUSP_ GEN_ EXPL_` → SUSPICIOUS, `PUA_ HKTL_` →
  INFO), known offensive tools (Mimikatz, Cobalt Strike, Sliver, Rubeus, SharpHound, … → HIGH), a "Generic" token
  → SUSPICIOUS, PEiD/compiler signatures → INFO, an author's `category = INFO` → INFO, malware/ransomware/webshell
  words, file names and dirs (`apt_*.yar`, `malware/`) → HIGH. An author's own confidence (`score`/`severity` < 60 / < 40)
  can pull a rule down a tier, never up. Default: SUSPICIOUS.
- Scoring: HIGH = 80 points, **decisive** (`high_decisive`, can be turned off). SUSPICIOUS = 30 points, content
  signal: still needs a second, different kind of signal to quarantine. INFORMATIONAL = 0 points, category `info`.
- **Second-signal gate fix**: 0-point findings no longer count as a "kind of signal" (otherwise an INFO match could
  have unlocked quarantine for a single strong heuristic). Test added.
- Families: `family_of()` takes `malware_family`/`family`/`malware` meta, Elastic `threat_name`, else the first
  token of the rule name that is not a category/platform/date/hash word (`MAL_Emotet_Jan20_1`,
  `Windows_Trojan_Emotet_18df08a1`, `Win32_Trojan_Emotet` → `emotet`). Only the strongest match per family scores;
  the others are listed with 0 points and "same family … not counted again". Per-tier caps: HIGH 100, SUSPICIOUS 45.
- Every YARA finding's reason reads `YARA [TIER] <rule> (<source>): <description>`. Scan results store structured
  matches (`scan_results.matches` JSON: rule, tier, source, family, id, author, points, reason) and the scan report
  (HTML/PDF) has a "YARA rule matches" table. The rule author is kept with every match (DRL 1.1 requirement).
- Bundled starter rules now carry an explicit `tier` (their `score` is Sentinel points, not author confidence).
- Config: `[rules] high_points high_decisive high_cap suspicious_points suspicious_cap tier_overrides`. An unknown
  tier name in overrides is a config error.
- Also in this commit: fpcheck's process pool now uses **spawn** instead of fork (pytest flagged fork-in-a-threaded
  process, a real deadlock risk).

Tier counts:
| source | HIGH | SUSPICIOUS | INFO |
|---|---|---|---|
| signature-base | 3,063 | 690 | 1,806 |
| reversinglabs | 307 | 1 | 932 (cert blocklist rules are marked `category = INFO` by RL) |
| yara-rules (opt-in) | 2,345 | 2,149 | 8,254 (mostly PEiD packer/compiler signatures) |
| elastic (opt-in) | 1,294 | 1,626 | 160 |

Baseline comparison (default promoted ruleset active): corpus **0 would-quarantine (unchanged), 177 flagged
(unchanged)**, 28.1 s vs 21.3 s (**1.32x**; YARA still runs on the first 1 MB only, changed in item 4). Fixture changes:
`invoice.pdf.exe` 95 → 100 (signature-base `EXE_extension_cloaking` matched via the `filename` external), EICAR also
matches `SUSP_Just_EICAR` (same family `eicar`, counted once).

Decisions / caveats:
- Tiering is a **heuristic on names and metadata**, not on what a rule actually detects. Spot checks of 60 random
  rules looked right, but some will be wrong. That is why overrides exist. Examples I'd want a human to review:
  signature-base `EquationGroup_*` without MAL_/APT_ prefix → SUSPICIOUS default; RL `cert_blocklist_*`
  (certificates known to sign malware) → INFO because RL marks them INFO.
- "Known tools" (spec: HIGH) vs "hacktool-ish" (spec: INFO) is split by a curated list of well-known offensive tools.
  Everything else under HKTL_/hacktool → INFO.
- Exploit rules (`EXPL_`, CVE) → SUSPICIOUS, not HIGH: the spec does not list them and decisive auto-quarantine on
  an exploit heuristic seemed too aggressive.
- Family extraction is name-based; unrelated rules can share a token (e.g. all RL `cert_blocklist_*` → family `cert`,
  all PUA vulnerable drivers → `driver`). Effect: fewer points, never more.

Tests: 37 new (`tests/test_tiers.py`). Suite: **274 passed, 1 skipped**.

## Item 4 — Scan performance

What changed:
- **Incremental cache** (`sentinel/scanner/cache.py`, `<data_dir>/scan_cache.db`, SQLite WAL, 0600). Key: path +
  (dev, inode, size, mtime_ns, **ctime_ns**) + engine version. ctime is included because `touch -d` can fake an
  mtime but not a ctime (tested). The engine version hashes the scanner config, the threshold, Sentinel's version,
  every loaded rule file, the community ruleset version, its type groups, the disabled list, the tier policy and
  `max_matches`; any change drops the whole cache on the next scan. Blocklist/allowlist decisions and the
  "recently modified" check are recomputed on every hit (a blocklist update applies to cached files immediately,
  tested). Errors, YARA timeouts, partial reads and capped results are never cached.
- **Worker pool** (`sentinel/scanner/pool.py`): spawn-context processes, one file in flight per worker
  (backpressure). Each job has a deadline (read timeout + 3x YARA timeout + 5 s); a worker past it, or one that
  dies (e.g. SIGBUS on a file truncated under its mapping), is killed and replaced and the file is reported as an
  error. Used when there are ≥ 32 uncached files; `[scanner] workers = -1` (auto, up to 4) / `0` (in-process).
- **Bounded reads**: workers run YARA over a read-only mmap of up to `yara_max_bytes` (512 MB, also capped by
  `max_file_size`); in-process scanning never maps (a SIGBUS there would kill the scanner) and copies at most 64 MB.
  Before this item YARA only saw the first 1 MB of each file.
- **Per-file YARA timeout** (existing `yara_timeout`) and a **max-match cap** (`yara_max_matches = 64`, via a match
  callback that aborts): a capped file gets a 0-point `yara_max_matches` note and is not cached.
- **Rule pruning by file type** (`sentinel/ruleset/split.py`, `groups.py`; `[rules] prune_by_type = true`). At
  promote time each rule file is split into rules; a rule goes to a type group (pe, elf, macho, ole, pdf, zip, rtf)
  only if its condition is a top-level conjunction with an exact `uint16/uint32(0) == <magic>`, `pe.is_pe` or
  `$x at pe.entry_point` term. Each chunk is recompiled on its own; if any chunk of a file fails (cross-rule
  references), the whole file stays in `any`. A file runs `any` + the one group its first 4 bytes select. Rules
  disabled by the FP gate are left out when the file compiles without them.
  - Lossless check (not a unit test, a one-off script against the full four-source set): 7,088 corpus files plus
    1,500 corpus files with a forced PE/ELF/Mach-O/OLE/PDF/zip/RTF header, full compile vs grouped: **0 differences**
    (458 files matched something). Unit test `test_type_groups_are_lossless` covers or-conditions, private rules,
    cross-references and disabled rules.
  - Full set: any 10,104 / pe 12,306 / elf 85 / zip 28 / ole 10 / rtf 10 / pdf 2. Default set: any 2,979 / pe 3,698.
    Build time 8.3 s (full set).

Benchmarks (same ~7,090-file clean corpus, 4 CPUs; baseline = Phase 1.5 scanner, 21.25 s, first 1 MB only):
| configuration | cold scan | vs baseline | warm (cached) rerun |
|---|---|---|---|
| default set, in-process (workers=0), no pruning | 31.8 s | 1.50x | — |
| default set, 1 worker, no pruning | 30.4 s | 1.43x | — |
| default set, 4 workers, no pruning | 9.8 s | 0.46x | 0.12 s, 100 % hits |
| default set, 4 workers, pruned | **9.1 s** | **0.43x** | **0.11 s, 100 % hits** |
| all four sources, 4 workers, no pruning | 119.6 s | 5.63x wall-clock (~20x per core) | — |
| all four sources, 4 workers, pruned | **17.1 s** | **0.80x** | **0.11 s, 100 % hits** |
The >10x-per-core slowdown of the full set is what triggered pruning. Corpus results unchanged by pruning: 178
flagged, 0 would-quarantine for both sets. Fixture change vs baseline: `invoice.pdf.exe` 95 → 100 (item 3).

Surprising:
- Whole-file YARA (instead of the first 1 MB) makes `/usr/bin/git-lfs` match the bundled starter rule
  `PowerShell_Download_Cradle` (SUSPICIOUS, 40 points, not quarantine-capable on its own). Starter rules do not go
  through the FP gate. Flagged count 177 → 178 because of it. Left as is; logged as a weakness.
- yara-python prints a RuntimeWarning per string that hits YARA's internal per-string match limit; silenced (it keeps
  scanning, nothing actionable).
- The starter/local-rule path ignored the match cap flag (no note, so capped results were cached). Found by the new
  test, fixed.

Not done / caveats:
- Pruning uses magic bytes only, not extensions (extension routing would not be lossless). Script rules are not a
  separate group: script detection conditions are string-based, there is no magic to gate on.
- The pool's start-up cost (~1 s per worker, each loads the compiled rules) makes it slower than in-process for
  small scans, hence the 32-file minimum.
- macOS/Windows: spawn is the default there anyway; mmap and the ctime key are untested on those platforms
  (Windows `st_ctime` is creation time, so on Windows the cache relies on mtime + size).

Tests: 37 new (`tests/test_scan_perf.py`: cache hit/miss/ctime/rule change/config change/blocklist on hit, match cap,
bounded in-process read, pool abandon of hung and crashed workers, pool = in-process results, gate_group,
group_of_data, split_rules, lossless groups, promote builds groups). Suite: **311 passed, 1 skipped**.

## Item 5 — File-type-aware scanning

What changed:
- `sentinel/scanner/filetype.py`: magic-byte typing into **pe, elf, macho, script, office, pdf, archive, other**
  (Mach-O fat vs Java class disambiguated; tar by `ustar` at 257; OOXML refined from zip to office after looking
  inside). Every `FileResult` now has `filetype` (stored in the cache).
- **Routing**: (a) the type is passed to YARA as the `filetype` external, so community rules that test it work
  (tested); (b) the item-4 type groups route rule sets by magic bytes. Script rules are not a separate group:
  they gate on strings, not magic, so splitting them out would not be lossless.
- **Mismatch signal** (`type_mismatch`, new category `type`, so it counts as a distinct signal for the
  second-signal gate): executable content (PE/ELF/Mach-O) behind a document, media, archive or text extension =
  **60 points**; a shebang script behind a document/media extension = 30; other mismatches (PDF named .docx) are
  reported with 0 points. Text-ish extensions on binary data are ignored (too common).
- `sentinel/scanner/archive.py`: zip, tar and gzip (incl. .tar.gz) are read **in memory only** (zipfile/tarfile on a
  BytesIO; `extractfile` returns a file object; nothing is created on disk; links/devices in tars are skipped) and
  every member goes through EICAR, name tricks, type mismatch, Office macro and YARA checks. Member findings come
  back as `archive:<check>` with the member path; only the strongest finding per check counts (20 bad members do
  not add 20x). Limits (all in `[scanner]`): file ≤ 64 MB to be opened, depth 2, 1,000 entries, 16 MB per member,
  128 MB decompressed in total, ratio 100:1 (declared ratio refused up front, actual ratio noted), and a time limit
  of 2x the YARA timeout. Hitting a limit leaves a 0-point note; a timeout makes the result non-cacheable.
- **Office macros** (signal only): `vbaProject.bin` inside OOXML, or `_VBA_PROJECT`/`PROJECTwm` stream names in an
  OLE2 file (incl. OLE docs inside archives) → `office_macros`, 15 points (25 if the extension is a macro-free
  format such as .docx), category content. It cannot quarantine on its own (tested).
- Pool robustness fix found while testing: a worker that died during start-up raised `EOFError` out of the scan.
  Now it is a `PoolError`; the scan falls back to in-process, and a pool that cannot restart a worker mid-scan
  shrinks, and if empty, the rest of the files are scanned in-process (tested).

Results:
- Clean corpus (7,103 files: 1,385 ELF, 3,151 scripts, 2,451 other, 112 archives, 3 office, 1 pdf):
  **0 type mismatches, 0 archive findings, 0 macro findings**, 0 would-quarantine, 178 flagged (unchanged).
- Baseline compare (default promoted set): 9.8 s cold (0.46x baseline), warm rerun 0.13 s at 100 % hits. Fixture
  scores unchanged vs item 4 (`clean/archive.zip` stays at 5; its member is random noise).

Caveats:
- The clean corpus has almost no Office files or PDFs, so the FP rate of the macro and mismatch signals on real
  user documents is untested. Legit macro workbooks will get 15 points (never a quarantine by itself).
- 7z/RAR/xz/bzip2/zstd are typed but not opened (no stdlib readers without new dependencies).
- Encrypted zip members are noted, not inspected.
- On Windows `PurePath` suffix handling and the magic tables are platform-independent, but none of this ran there.

Tests: 63 new (`tests/test_filetype.py`, plus the pool fallback test). Suite: **374 passed, 1 skipped**.

## Item 6 — Real-time scanning (`sentinel watch-files`)

What changed:
- `sentinel/realtime.py` — `FileWatcher`:
  - **Sources**: watchdog (recursive; created / modified / closed-after-write / moved-in), plus on Linux as root a
    fanotify `FAN_CLOSE_WRITE` mark on the watched mounts (`[realtime] fanotify = "auto"`; falls back silently to
    watchdog only). Both only feed paths into the queue.
  - **Debounce + settle**: one pending entry per path; a file is scanned once no event arrived for `settle_delay`
    (2 s) AND its size/mtime did not change between two looks (a download still growing waits).
  - **Bounded queue with backpressure**: at most `max_pending` (10,000) files wait; further events are dropped,
    counted, and the watched root is rescanned once when the queue drains (unchanged files are cache hits).
    Directories created or moved in are walked once (their files raise no events). Walks capped at 20,000 files.
  - **Same engine**: `build_scanner` (rules, allowlist, cache, worker pool for ≥32-file batches) and the same
    `record_results` as `sentinel scan` (refactored out of `run_scan`: placeholder marking, storing, quarantine).
  - **Ignored**: data dir (DB, vault, cache, logs, rulesets), rules dirs, `[realtime] ignore_paths`, canary bait
    files (refreshed every heartbeat), anything outside the watched roots.
  - **Loop safety**: after a quarantine the placeholder's exact stat key (dev, inode, size, mtime, ctime) is
    remembered; events for it are skipped until the content changes. Placeholders are also recognised by
    `mark_placeholders` and the vault refuses them. A file whose SHA-256 matches a quarantine record the user
    **restored** is flagged but not quarantined again (otherwise restoring would fight the watcher).
  - **Crash safety**: the scan loop catches and counts every error and keeps going (tested with an injected
    exception); the heartbeat thread restarts a dead watchdog observer; SIGTERM stops cleanly.
  - One scan record per watcher session ("real-time: <roots>"), counts updated per batch. Only flagged files and
    errors are stored by default (`record_clean = false`), so a busy directory does not flood the DB.
- **Heartbeat / WATCHER DOWN**: separate heartbeat row `file-watcher`. `file_watcher_health`: OFF when it never ran
  or was stopped by hand with no `[realtime] paths` configured; **FILE WATCHER DOWN** when configured but stopped, or
  when the heartbeat is stale. Shown by `sentinel service status` / `canary status` (exit 4 if either watcher is
  down), after `sentinel scan`, and in the dashboard header, banner and overview card.
- **Second service**: `sentinel service install --file-watcher [--watch DIR ...]` → systemd
  `gleyde-sentinel-files`, launchd `com.gleyde.sentinel.files`, Task Scheduler `GleydeSentinelFiles`, running
  `python -m sentinel watch-files`. Same restart policy as the canary watcher.
- `[realtime]` config section (paths, settle_delay, max_pending, batch_size, quarantine, record_clean, fanotify,
  ignore_paths, heartbeat_interval, heartbeat_stale_after).
- Scan cache: SQLite connection may now be used from the watcher's scan thread (`check_same_thread=False`; one
  thread at a time).

Manual end-to-end check (CLI, default promoted ruleset, fanotify active): dropped EICAR, a PE named `invoice.pdf` and
a text file into the watched dir → both bad files quarantined within ~1 s of settling, the placeholders' own write
events were suppressed (3 files scanned in total), `service status` showed FILE WATCHER UP, SIGTERM stopped it cleanly.

Surprising:
- In this container there is no OS keychain, so the first smoke test flagged but **could not quarantine** (vault key
  missing; counted as errors, nothing lost). That is the intended Phase 1.5 behaviour, but it means a real-time
  service installed on a headless box without `GLEYDE_QUARANTINE_KEY` will only ever flag. Now logged to stderr in
  `--verbose` mode; worth surfacing more loudly later.
- fanotify mount marks work as root in this container (tested); the mark covers the whole mount, so the watcher
  sees (and discards) every write on it. Cheap per event, but noisy on a busy root filesystem.

Not done / caveats:
- macOS (FSEvents) and Windows (ReadDirectoryChangesW) paths through watchdog are untested. FSEvents coalesces
  events and can report directories instead of files; the directory-walk path should cover it, but unverified.
- The watcher scans **after** a file is written; it does not block execution (no fanotify permission events for
  exec). A dropped file can run before the settle delay elapses.
- Worker-pool start-up per large batch costs ~1 s (rules are loaded per worker); fine for bursts, wasteful for a
  steady stream of 32+-file batches. A persistent pool is a later optimisation.

Tests: 18 new (`tests/test_realtime.py`: settling, still-growing file, deleted before settle, ignore rules,
overflow + rescan, moved-in directory, quarantine loop safety, restored files, no-quarantine + clean results not
stored, scan loop survives errors, live watchdog run with heartbeat, fanotify source, health states, CLI status /
missing paths, second-service plans on all three platforms). Suite: **392 passed, 1 skipped**.

## Item 7 — Verification and reporting

What changed:
- `tests/test_detection_matrix.py`: a synthetic community ruleset (HIGH / SUSPICIOUS / INFORMATIONAL rules, plus one
  rule per file-type route gated on pe, elf, macho, ole, pdf, zip, rtf magic) is promoted with type groups and run
  through `build_scanner`. 20 positive fixtures (each tier, each route, a shebang script, a disguised PE, archives,
  an Office macro doc, EICAR plain / in zip / in gzip) with expected findings and quarantine decisions; 14 decoys
  that must score ≤ 5 with no detection finding; each route must match only its own rule; the whole matrix must be
  identical in-process, in the worker pool, and without type groups.
- **The matrix found a real false positive**: a text file starting with the letters "MZ" (e.g. a CSV with initials)
  was typed as PE and scored 60 as a "disguised executable". Fixed: PE typing now requires the PE signature at
  `e_lfanew`, or binary content. Archive members no longer emit 0-point mismatch notes.
  (Unfixed, pre-existing: the Phase 1 `recent_executable` check still treats any "MZ"-prefixed file as an
  executable, +20 recency points.)
- `DETECTION_REPORT.md` generated by `tools/detection_report.py` from `tools/baseline.py compare` outputs and the
  promoted rulesets: ruleset stats per source and tier, disabled list with evidence, per-source FP rates, scan time
  before/after, warm-cache hit rate, review fixtures before/after, the matrix, and measurement caveats.
- Dashboard **Rules** page (`/rules`, `sentinel/ruleset/overview.py`): active version, last sync, last FP check, staged
  but unpromoted set, counts per source and tier, FP check per source, disabled rules with evidence, sources with
  licences / commercial-use flag / pinned commit. Reads JSON only. Values are autoescaped; tested with hostile
  strings in disabled.json, the manifest version and a tier override.
- README (Phase 2A sections, CLI table, scoring table) and `sentinel.example.toml` (new `[scanner]` keys, `[rules]`,
  `[rules.tier_overrides]`, `[realtime]`; tested to load).
- Clarified "clean files hit" in fpcheck output as **before the gate** (for yara-rules it reads 99.9 % because its
  utility rules match almost every file; all of those rules are disabled).

Numbers (from DETECTION_REPORT.md):
- Default set: 6,799 rules (HIGH 3,369 / SUSPICIOUS 691 / INFO 2,738), 1 disabled; corpus scan 9.7 s vs 21.3 s
  baseline (0.46x), 178 flagged vs 177, **0 would-quarantine**, warm rerun 0.21 s at 99.99 % hits.
- Four sources: 22,627 rules, 83 disabled; 30.1 s (1.42x) in that run. Back-to-back: unpruned 160.9 s vs pruned 27.8 s.
- `setup.exe`: 60 → 60 (default set; the four-source set adds two 0-point INFO matches). `notes.txt.sh`: 35 → 35.
  Neither changed, because neither contains anything a rule should match: both scores come from recency + location
  heuristics, which is what the Phase 1.5 review asked for.

Surprising:
- Timing noise: the same code measured 17.1 s (item 4) and 24.8–30.1 s (now) for the pruned four-source set.
  Verified by running the item 4 commit back to back with the final code (26.1 s vs 24.8 s): no regression.
- The clean corpus has **no PE files**; ~12k PE-only rules were never really FP-tested. Biggest open risk.

Tests: 38 new (matrix 35, Rules page 3) + `/rules` in the dashboard render test + 2 typing cases. Suite: **434 passed,
1 skipped**.
