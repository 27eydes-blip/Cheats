# Gleyde Sentinel: limited beta plan

**Status:** proposal. Nothing here has started. Code: branch `sentinel/release-candidate` (not merged, not
deployed). Shield stays **"Launching soon"** on the website, offered through the early-access list only.

## Why a free beta, and why not paid customers yet

**Do not take money for Sentinel until an independent human security review has been done and its findings fixed.**

- Sentinel runs with **administrator/root rights** on a customer's computer and can **move their files**. A bug
  in that kind of software is a way to attack the very office it is meant to protect. The release-candidate
  review found exactly that: a Critical and two High issues that let an ordinary user take over the machine
  through Sentinel. They are fixed and tested, but they were found by the same AI team that wrote the code. An
  outside reviewer is needed to find what we can't see.
- Several features have **never been run for real**: email and text delivery through real providers, the OS
  keychain, Windows/macOS process naming, the fleet server over the internet, and reboots or sleep on a real PC.
  See [WHAT-IT-DOES.md](WHAT-IT-DOES.md).
- There is **no real-world detection rate**. All detection numbers come from synthetic samples.
- Builds are **not code-signed**, and signed updates are **not live** (no release key). Every fix means
  re-installing by hand.
- The customer terms are **drafts awaiting an attorney**. There is no insurance decision.
- A paying customer reasonably expects support hours, liability terms and a level of assurance that none of
  the above can back yet.

## Who: 3 to 5 friendly businesses

Pick businesses that:
- already trust Gleyde and will tell us when something is wrong;
- have **an existing antivirus and working backups** (Sentinel is an extra layer, never the only one);
- have **1 to 3 computers** each to start, Windows 10/11 or a recent Mac;
- are reachable by phone during business hours;
- ideally include **at least one Windows office and one Mac**, and one that leaves computers asleep at night,
  to cover the untested cases.

For the first beta, **avoid offices whose file names are full of patient data** (medical and dental), unless an
attorney has confirmed whether a business associate agreement is needed. Alerts contain file names.

## Written beta agreement (before installing anything)

Use [customer/TERMS-AND-PRIVACY-SUMMARY.md](customer/TERMS-AND-PRIVACY-SUMMARY.md) **after an attorney has rewritten
it**. It must cover at least:
- free, beta, no warranty, may miss threats or raise false alarms; not a compliance product;
- keep existing antivirus and backups;
- Sentinel runs as administrator and may quarantine files; how to get one back;
- what data stays on the machine, what is sent and to whom ([DATA-HANDLING-NOTE](customer/DATA-HANDLING-NOTE.md));
- the customer may stop at any time, and how ([install/uninstall guide](customer/INSTALL-AND-UNINSTALL-GUIDE.md));
- what metrics Gleyde collects during the beta (below) and that they contain no file names unless agreed;
- support hours and that nobody watches alerts 24/7 ([SUPPORT-AND-INCIDENTS](customer/SUPPORT-AND-INCIDENTS.md));
- liability limits, governing law, and the possibility that the product name changes.

## Installation rules for the beta

1. A Gleyde technician installs on every machine, in person or over screen-share.
2. Builds come only from the CI run of the tagged release-candidate commit. Check the SHA-256 against the CI log.
3. Start in **report-only mode** for the first week: set `auto_quarantine = false` under `[quarantine]` in the
   config, so scheduled and real-time scans flag files but move nothing. Turn it back on once a week has passed
   with no false positives.
4. Send a real test email (and text, if offered) to the customer and confirm it arrived. **Until this is done
   for a customer, alerts for that customer are unproven.**
5. Write down, per machine: OS version, other security software, whether it sleeps, and the `sentinel doctor`
   output.

## Rollback plan

| Situation | Action | Time |
|---|---|---|
| Sentinel quarantined a needed file | `sentinel quarantine restore <id>` (technician, screen-share) | Minutes |
| Sentinel slows or disrupts a machine | Turn it off: run the uninstall script. It keeps the vault, history and key | ~2 minutes on the machine |
| A bad release on several machines | Each machine: `sentinel update rollback` if it was installed through the update mechanism; otherwise reinstall the previous archive (config and data are kept) | Minutes per machine, by hand |
| Serious bug found (security or data loss) | Tell every beta customer within 2 business days; turn Sentinel off on all machines until a fix is installed | Same day, by phone/screen-share |
| Customer leaves the beta | Restore anything needed, uninstall, delete data folders and key, confirm in writing | One session |

## Turning it off remotely

**There is no remote off switch today.** The fleet view can *see* machines, but it cannot stop or uninstall
them, and it is untested over the internet. For the beta:
- every beta customer gets the two-minute "Turning it off" steps in writing;
- a Gleyde technician can do it over screen-share;
- the uninstall was tested in CI on all 3 OSes and leaves no service or program files behind (data and key are
  kept on purpose).

Building a signed remote "pause/uninstall" command is a **Planned** item. It must go through the independent
security review, because a remote off switch is also a remote attack surface.

## Metrics to track (weekly, per customer)

| Metric | Source | Target / tripwire |
|---|---|---|
| False positives (files quarantined or flagged that were fine) | Customer reports + `sentinel alerts list` | **Target 0.** Any false quarantine of a work file → review that rule before the next week |
| Real detections (true positives) | Alerts reviewed by a technician | Record each; no target (most weeks will be zero) |
| Alert delivery | Test send weekly; did every alert arrive? | 100%. Any lost alert → stop and investigate |
| Service uptime | Heartbeats / `sentinel status` / monthly report | > 99% while the PC is on. Note every gap after sleep or reboot |
| Missed scheduled scans | Scheduler history | Count; explain each (sleep, power off, bug) |
| CPU, memory, disk use | Task Manager / Activity Monitor, spot checks; customer complaints | No noticeable slowdown. Measured idle in a test container: under 3% of one core, under 100 MB per process, about 20 MB/hour of disk writes. Re-measure on real PCs |
| Install time and install problems | Technician notes | Under 30 minutes; list every problem |
| Support requests and time spent | Support log | Track; this sets the future price |
| Customer confidence | Short call at week 2 and at the end | "Would you keep it / pay for it, and what for?" |

Beta length: **6 to 8 weeks**, with a go/no-go review at week 4.

## Exit criteria before any paid sale

All of these, in order:
1. An **independent human security review** (a firm or a qualified reviewer outside this team) of the code,
   the installers and the update mechanism. Every Critical/High finding fixed and re-tested.
2. Real-machine tests done (see [REAL-WORLD-TESTING.md](REAL-WORLD-TESTING.md): reboot, sleep, other antivirus,
   real email/text delivery, non-technical install).
3. Beta ran 6+ weeks with **no false quarantine of a work file in the last 4 weeks**, and no lost alert.
4. **Code-signing certificates** obtained and builds signed; the **release key ceremony** done, so signed
   updates can go live.
5. Terms, privacy notice and data-handling note **reviewed by an attorney**; BAA question answered.
6. **Insurance** (professional / technology errors and omissions, and cyber) in place and checked against the
   customer terms.
7. **Trademark check** on the product name (SentinelOne is an existing security company with a similar name).
8. Lockfile, pinned CI actions, scheduled dependency audits (security review #13).
