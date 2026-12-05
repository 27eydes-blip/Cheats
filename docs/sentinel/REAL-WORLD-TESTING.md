# Gleyde Sentinel: real-world testing (release candidate)

What was tested, where, and what still needs a real computer. Code: `40e77b4a` on `sentinel/release-candidate`
unless a row says otherwise. "CI runner" means a fresh GitHub-hosted virtual machine (Windows Server 2022/2025,
macOS 14/15 on Apple silicon, Ubuntu 24.04): real operating systems with real service managers, but **not** an
office PC. Nobody uses them, they have no other security software, and they never sleep or reboot during a job.

## 1. Stability: the test suite, over and over

| Proof | Code | Result |
|---|---|---|
| Flaky-test hunt (earlier work): 55 full-suite runs in random order, 4 parallel workers, and under CPU load | `d19ca4c1` + test fixes | Found and fixed 3 causes: clock-dependent test names (7 of 20 parallel runs), a stopwatch memory test under load (1 of 15), and **a real bug** in naming the process that touched a decoy (it could name the wrong process when two had the same name) |
| 100 runs on the stability commit | `ad8882c6` | 14 of 14 clean, then stopped and restarted on newer code (below) |
| **100 full-suite runs on the final code**: 2 × 50 serial runs side by side on a 4-core machine (so each ran under load from the other) | `40e77b4a` | **100 of 100 passed** (1022 tests each, 1 skipped; 1 min 55 s to 2 min 27 s per run). 3 runs printed one pytest warning: the two parallel suites share pytest's temp folder and one could not delete the other's old directory. That is a side effect of running two at once, not a Sentinel issue. Linux only |
| Full CI on all 3 OSes, Python 3.11 and 3.12 | `40e77b4a`, run 47561410580 | **All 23 jobs passed**: tests on 3 OSes × 2 Pythons, static analysis, build, services, update path, real network, clean-system scan, 30-min soak |

**The "run 70" timing failure and the 2.4-second stall.**
- *What happened:* a test that required a step to finish within a fixed time failed once in about 70 runs; the step had stalled for 2.4 s.
- *Most likely cause:* a SQLite commit waiting on a saturated disk while another suite ran. That explanation is circumstantial: the stall was not reproduced.
- *Fix:* the test now checks the property it cares about directly (the stuck read is unblocked, and the scan does not time out) instead of a stopwatch limit. The other wall-clock tests were changed the same way:
  - the memory-pattern test now compares growth;
  - the archive-bomb and fuzz tests now check "did not time out" against a generous deadline;
  - the stuck-read test now records what was unblocked.
- *Two stopwatch limits remain, on purpose,* as generous backstops: a worker-pool abandon (< 60 s against a 3 s timeout) and an ops check (< 10 s).
- *Not explained:* the new decoy-attribution test failed once on a heavily loaded machine, and its output was lost. It was not reproduced in 40 runs under 6 CPU spinners or in 15 more runs.

## 2. Install, upgrade, uninstall and background services

| Test | Windows | macOS | Linux | Where |
|---|---|---|---|---|
| Build the standalone bundle; smoke test; EICAR found **and quarantined** by the built program | ✅ | ✅ | ✅ | CI runner |
| Installer refuses a tampered archive | ✅ | ✅ | ✅ | CI runner |
| Installed files owned by root (new check, security review #2) | owner reset ran without error, owner **not asserted** | ✅ asserted | ✅ asserted | CI runner |
| Install with real services (Task Scheduler as SYSTEM / launchd daemon / systemd), setup wizard from an answers file | ✅ | ✅ | ✅ | CI runner |
| Decoy file touched → event → alert | ✅ (writes only) | ✅ | ✅ (fanotify) | CI runner |
| EICAR dropped in a watched folder → quarantined by the file-watcher service | ✅ 6.0 s | ✅ 6.2 s | ✅ 6.0 s | CI runner |
| Services use the key the installer stored (not the user's) | ✅ | ✅ | ✅ | CI runner |
| Service killed → restarted automatically | ✅ 10 s | ✅ 5 s | ✅ 10 s | CI runner |
| `sentinel doctor` all PASS (except dry-run alerts) as the services see it | ✅ | ✅ | ✅ | CI runner |
| Uninstall leaves no service, process or program file (data and key kept on purpose) | ✅ | ✅ | ✅ | CI runner |
| Upgrade: signed update applied, rollback, tampered manifest refused, untrusted server refused | ✅ | ✅ | ✅ | CI runner, throwaway signing key |
| Upgrade by re-running the installer over an old version | ❌ not tested | ❌ | ❌ | needs testing |
| Install by a non-technical person following the guide | ❌ | ❌ | ❌ | **needs a real person** |
| Install next to another antivirus | ❌ not tested (whether Defender is active on the CI runner was not checked) | ❌ | ❌ | **needs a real PC** |

## 3. False positives on a clean system

| OS | Files scanned | Would be quarantined | Code |
|---|---|---|---|
| macOS runner image | 1,453,827 | **0** | `40e77b4a` (47 min; 0 also on `d19ca4c1`) |
| Windows runner image | 951,864 | **0** | `40e77b4a` (64 min) |
| Ubuntu runner image | 707,180 | **0** | `40e77b4a` (35 min) |

A runner image is a developer machine full of compilers and SDKs, not an office PC with practice-management
software, scanners and old installers. **False positives on real office PCs are unproven.** The beta plan
starts in report-only mode for that reason.

## 4. Performance

Measured in this Linux container: 15 minutes, all four Sentinel processes running and idle, one watched folder,
3 decoy files.

| Process | CPU (% of one core) | Memory (RSS) | Disk writes |
|---|---|---|---|
| Decoy watcher | 0.03% | 37 MB | 5.9 MB/hour |
| File watcher | 2.3% | 55 MB | 20 MB/hour |
| Scheduler | 0.01% | 95 MB | 3.6 MB/hour |
| Dashboard | 0.16% | 60 MB | 0 |
| **Total** | **about 2.5%** | **about 250 MB** | **about 30 MB/hour (~0.7 GB/day)** |

Notes:
- The file watcher's 20 MB/hour of idle writes is more than expected for an idle tool. It is likely heartbeats and SQLite journal traffic. **Not investigated further; worth fixing before wide use** (it is harmless on an SSD but noticeable).
- A full scan's cost depends on the machine. CI scanned 0.7 to 1.45 million files per runner in the clean-system job.
- **30-minute soak (CI, Linux, `40e77b4a`):** passed (3,680 rounds); memory flat at 117 MB.
  - Fleet check-in time grew from 5 to about 236 ms and purge time from 4 to 70 ms, because each check-in re-verifies the whole audit log (security review #16).
  - Harmless at this scale; fleet is off by default.
- **2-hour accelerated soak (CI, all 3 OSes; months of simulated time):** passed on `phase-3d` (run 47503669854). **Passed again on `40e77b4a`** on all 3 OSes (run 47561656368, 2 hours each). Note: GitHub only runs scheduled jobs from the default branch, so this "nightly" soak does not actually run nightly until the workflow is on `main`.
- **Not measured:** a real PC under office load, a laptop on battery, a large shared drive, or a network drive.

## 5. Offline and sleep

**Offline (tested here, `40e77b4a`):** with all network access cut off:
- Scanning, quarantine (EICAR), the audit log and alert recording all worked. (The dashboard was not opened in this test.)
- Alerts were queued in the outbox for later delivery (dry-run here; the retry logic is covered by tests).
- Website checks failed fast (about 1 s) with a clear reason ("the name does not resolve").
- A threat-intel lookup returned "unknown" without error, but only through the mock provider (no API key), so this says nothing about a real provider offline.
- **But after two failed checks Sentinel raised "Website example.com is DOWN"** when it was the *computer* that was offline. This is a known, documented limitation (one vantage point). The alert can't be delivered while offline anyway, but it goes out when the network returns, possibly after the site was never down. Customers are told to check their own internet first. **Not fixed.**

**Sleep, hibernation and reboot: not tested at all.** CI runners can't sleep, and this container can't either. The
scheduler's catch-up logic is tested with a simulated clock only. **This needs a real laptop and desktop**, on Windows and macOS.

## 6. What ran only in CI, and what needs a real computer from you

**Proven only on CI runners or in this container (not on any real office machine):**
- install, uninstall, services, restart-after-crash, decoy and EICAR detection, signed update and rollback, on all 3 OSes;
- 0 false positives on the three runner images;
- soak tests (30 minutes real; 2 hours accelerated);
- website checks against real public sites;
- offline behaviour (Linux container only).

**Needs a real physical machine (in this order):**
1. **A Windows 10/11 PC like the beta customers' own** (ideally one with another antivirus, e.g. the office's
   current one): install with the plain-language guide, then a week of normal use. Watch for false positives,
   slowdowns and SmartScreen/antivirus warnings about Sentinel itself.
2. **Sleep and reboot:** a Windows laptop and a Mac laptop. Put each to sleep over a scheduled scan time and
   reboot it. Confirm the services come back, the missed scan runs or is reported, and the uptime report is honest.
3. **Real alert delivery:** send a real email (SMTP and/or SendGrid) and, if text alerts will be offered, a real
   Twilio text to your own phone. Check spam folders. **No real alert has ever been delivered.**
4. **A Mac:** install, Gatekeeper prompts, decoy detection. Note which program is named when a decoy is touched;
   that is unproven on macOS and Windows.
5. **Windows decoy reads:** open (not edit) a decoy file and confirm whether an alert comes. On Windows only
   writes are detected today.
6. **A non-technical person** following the install and uninstall guide, with you watching.
7. **The OS keychain** (Windows Credential Manager / macOS Keychain) as the key store. Tested only with a stand-in.
8. If the fleet view will be used: a fleet server on the real internet behind TLS, with two machines.
