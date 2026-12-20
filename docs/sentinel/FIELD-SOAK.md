# Field soak: two weeks on real office PCs

**Why:** Sentinel has passed 30-minute and 2-hour soaks on CI machines. Those machines never sleep, never reboot
mid-run, never install Windows updates and never have someone open "Payroll Master.xlsx" by accident. Before
anyone pays for Sentinel, it should run on **real office PCs for at least two weeks** with the results written down.
This page is the plan; `sentinel soak` is the tool that records it.

**Status:** the harness is built and tested (unit tests with a synthetic 15-day soak, and a live run in a Linux
container with real services and real crash tests). **No real office PC has run it yet.**

## What you need

- 3 PCs if you can: one **Windows 10/11**, one **Mac**, one **Linux** (or two Windows if that is what offices use).
  At least one laptop that sleeps.
- Each with Sentinel installed **as services** (`install.sh` / `install.ps1`, then `sentinel setup`), decoys deployed,
  and the **scheduler service** installed (`sentinel service install --scheduler`): it takes the samples.
- Someone who uses each PC normally for the two weeks, and 5 minutes a day to review alerts.
- Do not turn on the response engine's live levels (3-4) on soak PCs unless that is what you are testing; dry run
  is fine and useful (it logs what it *would* have done).

## Start (5 minutes per PC)

Linux / macOS, as root:

```
sudo sh tools/field-soak.sh "front desk PC"
```

Windows, in an Administrator PowerShell:

```
powershell -ExecutionPolicy Bypass -File tools\field-soak.ps1 -Label "front desk PC"
```

The script runs `sentinel doctor`, starts the soak (`sentinel soak start --label ... --days 14`), installs the
scheduler service if nothing is sampling, and prints the checklist below. Or do it by hand:

```
sentinel soak start --label "front desk PC"      # exit code 5 = started, but the scheduler service is not running
sentinel soak status
```

## Checklist during the two weeks

| When | Do | Why |
|---|---|---|
| Day 1 | `sentinel soak crash-test --service canary-watcher --yes` | Kills the decoy watcher hard; proves the service manager brings it back (and how fast) |
| Day 1 | `sentinel soak crash-test --service scheduler --yes` | Same for the scheduler |
| Day 2-3 | Restart the PC once | Reboot recovery: do all services come back without anyone logging in? |
| Day 2-5 | Let it sleep overnight once (close a laptop lid) | Sleep/wake: do services survive, do heartbeats resume? |
| Daily | `sentinel alerts list`, then `sentinel soak label <id> real` or `false --note "why"` | False-alarm rate is only as good as these labels |
| When it happens | `sentinel soak note "Windows Update installed"` (or antivirus scan, power cut, etc.) | Explains odd numbers in the report |
| Day 7 | `sentinel soak status` | Catch problems halfway, not at the end |
| Day 14+ | `sentinel soak stop` then `sentinel soak report` | Writes the results report |

Optional but valuable: on one PC, deliberately open and edit a decoy once (as an "attacker") and check the alert
arrives on your phone and names the file, the time and, where the OS allows, the program.

## What is measured (automatically, every 5 minutes)

- Boot time (reboots), wall clock vs monotonic clock (sleeps), gaps with no sample.
- For each Sentinel service: running or not, its process id (restarts), CPU time, memory, open handles/files.
- System CPU, memory, free disk; the size of Sentinel's data folder and database.
- Counts of alerts, decoy events, response incidents and scans.

Everything stays in `<data_dir>/soak/` on the PC (`samples.jsonl`, `events.jsonl`, `state.json`). Nothing is sent
anywhere. Starting, stopping, labels and crash tests also go into the tamper-evident audit log.

## The report

`sentinel soak report` writes `soak-report-<time>.md` and `.json` and exits non-zero on FAIL. Verdict is **PASS**,
**FAIL**, or **INCOMPLETE** (a check could not be judged yet, e.g. no reboot happened). The checks:

| Check | Pass when |
|---|---|
| Ran long enough | 14 days or more |
| Services stayed up | each service that ran was up in ≥ 99% of samples taken while the PC was awake |
| Came back after a crash | every crash test: a new process heartbeating within 180 s |
| Came back after a reboot | all services up within 180 s of the first sample after boot |
| CPU use (average) | Sentinel's processes together ≤ 2% of one core |
| CPU use (busy moments) | 95th percentile ≤ 15% of one core |
| Memory (peak) | ≤ 400 MB for all Sentinel processes together |
| Memory growth (leak check) | last day's median minus first day's median ≤ 60 MB |
| Disk growth | data folder grows ≤ 100 MB per week |
| False alarms | ≤ 1 per week (alerts labelled `false`; information-only notices like "report ready" don't count) |
| Every alert reviewed | 0 alerts without a label |
| No unexplained restarts | no service restarted except after a reboot or a crash test |

The thresholds live in `sentinel/fieldsoak.py` (`CRITERIA`) and are printed in every report. They are our first
guess at "acceptable on an office PC"; change them deliberately, not after seeing the numbers.

## What a soak does and does not show (also printed in the report)

- It shows how Sentinel behaved **on that machine**. Three PCs is a sample, not proof for every office.
- Sleep detection relies on the monotonic clock pausing during sleep (true on Linux and macOS). On **Windows** a
  sleep may be reported as a "gap" instead; the note you write (`soak note`) is what tells them apart.
- CPU and memory are Sentinel's own processes. Extra work it causes elsewhere (e.g. antivirus scanning Sentinel's
  database writes) is not counted; watch for complaints that "the PC feels slower".
- The crash test kills the process the way a crash would. It does not test a hung (alive but stuck) service; the
  heartbeat checks in `sentinel doctor` cover that separately.

## How the harness itself was checked

- `tests/test_release_p5.py`: a synthetic 15-day soak (a reboot, a 2-hour sleep, a crash test, labelled alerts) and
  failing variants (too short, CPU-hungry, a slow memory leak, an unexplained restart, downtime, a gap, a line cut
  short by a power cut). Each check's PASS/FAIL is asserted.
- A live run in a Linux container: real `canary watch` and `schedule daemon` processes under a shell restart loop
  standing in for systemd, samples every 60 s, two real `soak crash-test` kills (both back in 4.0 s), a real decoy
  edit (alert named the file and the program, `bash`), labels and notes. That run found two bugs, both fixed with
  tests: a running scheduler with no scans scheduled was reported as "not deployed", and a crash test of one service
  was counted against all of them.
- Not checked: a real reboot, a real sleep, Windows, macOS, or any machine for more than a few minutes.

## What to send back

From each PC: the `.md` and `.json` report, plus the whole `<data_dir>/soak/` folder (it contains no file contents,
only names of alerts and decoys). Add a line on anything people noticed (slowness, pop-ups, confusing alerts).
