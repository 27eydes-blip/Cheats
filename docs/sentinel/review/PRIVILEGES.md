# What runs with administrator rights, and why

Sentinel's services must read every user's files and react to them, so they run as **root** (Linux, macOS) or
**SYSTEM** (Windows). That makes every code path in them a privilege boundary: input comes from files and folders
that ordinary users control. This page lists each privileged action so a reviewer can check each one.

## Services

| Service | Runs as | Needs it for | Could it need less? |
|---|---|---|---|
| Decoy watcher (+ response engine) | root / SYSTEM | fanotify on Linux needs `CAP_SYS_ADMIN`; naming the process that touched a decoy; responses (kill, firewall) | Linux: `CAP_SYS_ADMIN` (+ `CAP_KILL`, `CAP_NET_ADMIN` for responses) instead of full root. **Not done** |
| File watcher / scheduled scans | root / SYSTEM | Reading every user's files; moving them into the vault | Reading needs root (or `CAP_DAC_READ_SEARCH`); quarantine needs write. **Not reduced** |
| Scheduler | root / SYSTEM | Shares the database and vault key with the scanners | **Does not need root.** Web checks run as root today (finding #12b). **Not done** |
| Dashboard | whoever starts it | Reads the database | — |

## Privileged actions, one by one

| Action | Where | Guard rails |
|---|---|---|
| Quarantine a file (encrypt, unlink, leave a placeholder) | `sentinel/quarantine/vault.py` | Folder pinned with `O_NOFOLLOW` + `dir_fd` from `/`; device/inode compared; hash must equal the scanned hash; placeholder created `O_EXCL`; owner set with `fchown` on the descriptor. Windows: real-path re-check only (weaker; finding #6b) |
| Restore a file | same | Refused if the folder is no longer the canonical path; written via temp file + rename through the pinned folder; given back to the placeholder's owner, never root |
| Kill a process (response level 3) | `sentinel/response/engine.py` `default_killer` | Only after a decoy trip **and** corroboration (≥2 decoys, or ≥25 files changed in 60 s by default); never PIDs 0, 1 or 4, never itself or its parent process, never a system program by name or by path (`SYSTEM_NEVER_KILL`, `SYSTEM_DIRS`), never anything in `[response] never_kill`; the PID's name and start time are re-checked right before the kill (PID reuse); 30-minute cooldown; dry-run by default |
| Move the suspect program aside | `_quarantine_program` | Only after it was stopped, only outside system folders; it goes into the encrypted vault (restorable), like any quarantined file |
| Cut the machine off the network (level 4) | `sentinel/response/isolation.py` | Same corroboration; the alert is sent **first** and Sentinel waits up to 20 s for it; Linux: one nftables table, removed whole by `sentinel response restore-network`; Windows: two named netsh rules; macOS: a pf anchor + reference token. A failed apply is rolled back. Loopback stays open |
| Install / remove services | `sentinel/service.py` | Run by the installer with admin rights; services start with `python -P` and a fixed working directory so a planted package in the installer's folder is not imported (finding #5 fixed) |
| Write the service key / credentials file | `sentinel/keystore.py` | Folder and file locked to root / SYSTEM + Administrators; owner and mode checked at load on Linux/macOS **only** (finding #6b) |
| Install files | `packaging/install.sh`, `install.ps1` | SHA-256 checked first; files owned by root / Administrators (CI fails otherwise) |

## What an ordinary local user can influence

File names and contents (scanned, never executed), folder layout (including links and junctions), decoy files
(they can open, change or delete them), process names (a user can name a program `explorer.exe`; the response
engine also checks the program's path), and the timing of all of the above. They cannot change config,
database, keys or the services without admin rights; a config change nobody accepted raises a high alert.

## What an administrator can do

Everything, including reading every key and rewriting the audit log together with its anchor. Sentinel does not
defend against a malicious administrator on the same machine; the weekly audit-head email and fleet check-ins
give an off-machine record that makes quiet rewrites detectable after the fact.
