# Automatic response when a decoy trips

**This is a tripwire-based response, not full blocking.** Sentinel does not stop ransomware before
it starts. It acts after ransomware has already changed a decoy file and some real files. At best,
it limits how many more files are lost. It cannot undo encryption. Ransomware that never touches a
decoy is not seen by it at all. Backups are still what gets the office back.

It is **off by default**. When it is turned on, it starts in **dry-run mode**: it records what it
*would* have done and does nothing.

## Levels (the owner picks one in setup or in `[response]`)

| Level | What happens when an incident is confirmed |
|---|---|
| 0 | Off (the default). Decoy alerts still go out. |
| 1 | Alert only. The incident is recorded and a "Possible ransomware" alert is sent. |
| 2 | + copy the files that changed in the window to a snapshot folder (`<data dir>/response/incidents/<time>/`, with a SHA-256 manifest), up to 500 files / 500 MB by default |
| 3 | + stop the program that changed the decoy, if the operating system named it exactly. If its program file is outside the system and application folders, it is moved to the encrypted quarantine. |
| 4 | + cut this computer off the network (see "Isolation"). Undo with `sentinel response restore-network`. |

```toml
[response]
enabled = true
level = 3
dry_run = true          # leave on for a trial period, then turn off
window_seconds = 60
mass_change_files = 25
min_decoys = 2
cooldown_minutes = 30
never_kill = ["quickbooks.exe"]   # on top of the built-in list
```

## Safety rails

- **One weak signal never triggers anything.** Only a decoy being **changed, renamed or deleted**
  starts the watch. Reads, opens, metadata changes, copies and events from ignored programs (search
  indexers, backup tools) never do.
- **Corroboration is required.** A second, independent signal must arrive within `window_seconds`:
  at least `mass_change_files` files changed in the watched folders, or `min_decoys` different
  decoys changed. One person opening and saving one decoy causes an alert, not an action.
- **A program is stopped only if it is certain which one it was.** The OS must have named it
  exactly (Linux fanotify, or the program still had the decoy open). Guesses are never acted on.
  Before stopping, Sentinel checks that the process number has not been reused (same name, started
  before the event). It never stops Sentinel itself, its parent, the system processes (explorer,
  svchost, lsass, Finder, launchd, systemd and others), programs on the canary ignore list, or
  anything in `never_kill`.
- **Cooldown.** After an action, no new automatic action is taken for `cooldown_minutes`. Incidents
  are still recorded and alerted.
- **Dry run** records the full plan ("would stop locker.exe (process 4321)") and does nothing. It
  does not start a cooldown.
- **Everything is logged** in the `response_incidents` table and the tamper-evident audit log:
  `response_incident`, `response_action`, `network_isolated` and `network_restored` entries.
- **Undo:** `sentinel response restore-network` (as administrator) removes the isolation rules.
  `sentinel response status` lists recent incidents and what was done or would have been done.

## Isolation (level 4)

Sentinel first sends an alert ("Sentinel is cutting this computer off the network") and waits up
to 20 seconds for it to go out. Once the computer is isolated, **no alert can leave it**. Then it
adds firewall rules that only it owns and removes by name:

- Linux: an nftables table `inet gleyde_isolate` that drops everything except loopback.
- Windows: two Windows Firewall block rules ("Gleyde Sentinel isolation in/out"). Block rules win
  over allow rules.
- macOS: pf rules in the `com.apple/gleyde_isolate` anchor. pf is enabled with a reference token,
  which is released on restore.

Loopback stays open, so the local dashboard keeps working. The dashboard, `sentinel status` and
`sentinel doctor` all show **NETWORK ISOLATED** until the rules are removed. If a rule fails to
apply, the rules already applied are removed and the failure is reported.

## What needs administrator rights

Levels 3 and 4 need the canary watcher service to run as root (Linux/macOS) or SYSTEM/Administrator
(Windows). `sentinel doctor` warns when a live level 3 or 4 is set without those rights. Exact
program identification on Linux also needs root (fanotify).

## Per-OS reality

- **Linux (root):** fanotify names the program that wrote the decoy, so level 3 can act.
- **macOS and Windows:** the OS does not say which program changed a file (see `DECOYS.md`). A
  program can be stopped only if it still had the decoy open when Sentinel looked. Ransomware
  usually opens, writes and closes within milliseconds, so **on macOS and Windows, level 3 will
  usually find no program to stop.** Levels 2 and 4 do not depend on identifying the program.
- **Windows:** only changes to a decoy are seen, never reads. That is fine here, because only
  changes start a response.

## What was tested, and how

All tests ran in this repository on Linux (`tests/test_response_p3.py`, 36 tests):

- **Synthetic ransomware.** A Python program that XORs and renames every file in a temporary
  folder, decoys included. It was run against a real canary watcher with fanotify, three times in a
  row each way:
  - With several decoys, it was stopped after **8–9 of 153 files**.
  - With a single decoy, so only the mass-change signal could corroborate, it was stopped after
    **33 of 151 files**.
  - In dry run, it was allowed to finish and the planned stop was recorded.
- **Normal software was never stopped.** Three programs ran against the same watched folder:
  - a backup tool that reads every file, decoys included;
  - a program writing 400 files;
  - a bulk renamer that rewrites 120 files but no decoy.

  A person editing one decoy, with nothing else changing, also got an alert and no action.
- **Rules tested one at a time:**
  - reads, metadata changes, copies and ignored programs never start anything;
  - one decoy change alone is not enough;
  - guessed identities are never stopped;
  - the never-stop lists and Sentinel's own process are respected;
  - process-number reuse is detected;
  - cooldown, snapshot limits and dry run behave as described;
  - level 1 and level 2 never stop anything;
  - an isolation failure rolls back;
  - restore works, and the audit chain verifies after every action.
- **Isolation commands** were checked through a stand-in runner on all three platforms. The Linux
  ruleset was syntax-checked with `nft -c`. **No firewall rule was ever applied to a real
  machine.**

## Not proven

- It has never run against real ransomware. The test program is synthetic.
- It has never been run on real office PCs, Windows or macOS included. On those systems, level 3
  will usually not find a program to stop.
- The isolation commands have not been run for real on any platform.
- "Normal software is never stopped" was tested with three synthetic workloads and a person editing
  a decoy. A real office's sync clients, backup software and line-of-business apps have not been
  tried. Use a dry-run trial period before going live.
- The folder scan counts a file as changed if its modification or status-change time is recent.
  Software that changes permissions or ownership on many files (some backup or sync tools) counts
  too. Combined with a decoy *change* in the same minute, that could set off a response.
