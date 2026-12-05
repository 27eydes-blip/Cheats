# Gleyde Sentinel — Phase 3D (release candidate, limited beta only)

[![Gleyde Sentinel CI](https://github.com/27eydes-blip/Cheats/actions/workflows/gleyde-sentinel.yml/badge.svg?branch=phase-3d)](https://github.com/27eydes-blip/Cheats/actions/workflows/gleyde-sentinel.yml?query=branch%3Aphase-3d)

Tested on Linux, Windows and macOS with Python 3.11 and 3.12 (see the workflow in `.github/workflows/`).

For clients and their advisers: [docs/DATA_HANDLING.md](docs/DATA_HANDLING.md) (what is collected, what leaves the
machine, retention, removal). Sentinel is a security tool, not a compliance product. For reviewers:
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md), [docs/SECURITY_FINDINGS.md](docs/SECURITY_FINDINGS.md),
[SECURITY.md](SECURITY.md), [docs/SIGNING.md](docs/SIGNING.md), [docs/DATA_STORED.md](docs/DATA_STORED.md).

Gleyde Sentinel is a defensive security agent for Gleyde Technologies. It does four things:

- scans a folder, or watches folders in real time, and gives each file a risk score from 0 to 100 with the reasons listed (heuristics, file-type checks, archive inspection, and tiered community YARA rules that passed a false-positive gate)
- quarantines high-risk files into an encrypted vault and leaves a harmless, tagged placeholder in their place
- deploys bait files (canaries), watches them from a background service, and silently logs who opened or copied them
- looks up sample hashes with VirusTotal or ANY.RUN (mock mode when no API key is set), and shows everything in a password-protected local dashboard with HTML/PDF audit exports

**Defensive use only.** It never runs, imports or interprets the files it scans: it only reads their bytes. All state stays on the machine. The only data that can leave it is a SHA-256 hash sent to the intel API, and the file itself only when you pass `--upload`.

---

## Setup

Requires Python 3.11 or newer.

```bash
cd gleyde-sentinel
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -e ".[dev]"                                # dev includes pytest and yara-python
pip install -e ".[yara]"                               # or: runtime + YARA only
pip install -e ".[pdf]"                                # branded PDF reports (WeasyPrint; needs Pango)
cp sentinel.example.toml sentinel.toml                 # optional: thresholds, paths
pytest                                                 # run the test suite
```

API keys and the vault key come from environment variables or the OS keychain, never from the config file. A key placed in the config file is rejected.

| Variable | Purpose |
|---|---|
| `GLEYDE_VT_API_KEY` | VirusTotal API key |
| `GLEYDE_ANYRUN_API_KEY` | ANY.RUN API key |
| `GLEYDE_QUARANTINE_KEY` | Vault key (Fernet). Overrides the OS keychain. Needed where no keychain exists, see [Vault key](#vault-key). |
| `GLEYDE_SMTP_USER`, `GLEYDE_SMTP_PASSWORD` | SMTP login for alert and report email (`[alerts] email_transport = "smtp"`) |
| `GLEYDE_SENDGRID_API_KEY` | SendGrid key (`email_transport = "sendgrid"`) |
| `GLEYDE_TWILIO_ACCOUNT_SID`, `GLEYDE_TWILIO_AUTH_TOKEN` | Twilio SMS (`sms_transport = "twilio"`) |
| `GLEYDE_ALERTS_DRY_RUN` | `1`: never send anything, whatever the config says (the test suite always sets it) |
| `GLEYDE_SENTINEL_CONFIG` | Optional path to the config file |

> **Back up the quarantine key.** If you lose it, the files in the vault cannot be restored.

## Try it with harmless sample data

```bash
python tools/generate_test_data.py test_data/samples
# in sentinel.toml:  [scanner] blocklist_path = "test_data/samples_blocklist.txt"
sentinel scan test_data/samples --no-quarantine   # dry run: report only
sentinel scan test_data/samples                   # quarantines files scoring 70 or more
sentinel quarantine list
sentinel quarantine restore 2
sentinel canary deploy test_data/share
sentinel service install --user                   # or: sentinel canary watch (foreground)
sentinel canary status                            # WATCHER UP / WATCHER DOWN
sentinel intel lookup test_data/samples/eicar.com # hash only (mock without a key)
sentinel dashboard                                # first run asks for a password
```

The generator creates only benign files: the EICAR test string, plain text with names like `invoice.pdf.exe` and `.scr`, a `.js` file whose only content is comments naming dropper APIs, random bytes, and a zero-filled file with an ELF header. It creates no real malware.

## CLI

`python -m sentinel ...` works the same as `sentinel ...`. Global option: `--config PATH`.

| Command | What it does |
|---|---|
| `sentinel scan <path> [--no-quarantine] [--json]` | Scans and scores files, then quarantines those at or above the threshold. Exit code 3 means threats were found. Prints skipped files, notices (e.g. a missing vault key) and a red WATCHER DOWN line when canaries are unwatched. |
| `sentinel rules list` | Shows the loaded YARA rule files, errors, and whether yara-python is installed. |
| `sentinel rules update --from <dir\|file.yar\|file.zip\|https://...>` | Replaces the local ruleset after compiling every file. The old set is kept as `rules.prev`. |
| `sentinel rules sync [--source NAME] [--update] [--verbose]` | Fetches the pinned community rulesets into **staging** (never active), compiling one file at a time. `--update` moves the pins to the latest commits (written to `<data_dir>/rulesets/sources.lock.json`). |
| `sentinel rules fpcheck [--path DIR] [--workers N]` | Runs every staged rule over the clean corpus and disables rules that match clean files (`disabled.json`, `fpcheck.md`). |
| `sentinel rules promote` | Activates the staged set, only if fpcheck ran on exactly that version and passed. Keeps the previous set as `active.prev`. Builds the file-type groups. |
| `[rules] auto_update_hours` | Scheduled ruleset updates (off by default): the scheduler runs sync --update, fpcheck and promote every N hours. A failed fetch, gate or promote keeps the last good set active and raises a "Ruleset update failed" alert; every attempt is in the audit log. |
| `sentinel watch-files [DIR ...] [--no-quarantine] [--verbose]` | Real-time scanning of the given directories (or `[realtime] paths`). Silent unless `--verbose`. |
| `sentinel rules fpcheck --starter [--path DIR]` | Runs the bundled starter rules and your local rules folder over the clean corpus; rules that hit clean files are switched off (`<data_dir>/rulesets/starter_disabled.json`). |
| `sentinel status [--json]` | Canary watcher, file watcher, scheduler, failed/missed scheduled scans, QUARANTINE BLOCKED. Exit 4 if a watcher or the scheduler is down. `--json`: watchers, last scan, open alerts, key state, ruleset version, client (see [Client profile](#client-profile-and-status-phase-2b-2-item-3)). |
| `sentinel schedule add NAME PATH (--daily HH:MM[,HH:MM] \| --weekly mon,thu@HH:MM \| --cron EXPR \| --every 6h) [--profile quick\|full]` | Adds a scheduled scan (local time). |
| `sentinel schedule list\|remove NAME\|run-now NAME\|runs [NAME]\|daemon` | Lists schedules (next run, last result), removes one, runs one now in the foreground, shows the run history, or runs due schedules forever. |
| `sentinel alerts list [--severity S] [--json]` | Recent alerts, their counts and how each was delivered. |
| `sentinel setup [--non-interactive --answers FILE] [--force] [--no-services] [--no-alert-test]` | Guided first run: client and machine name, folders to protect, schedule (nightly quick, weekly full), decoy files, alert channels with a live test, monthly report recipients, dashboard password, quarantine key. Writes the config, adds schedules, deploys decoys, installs the services and ends with `sentinel doctor`. Scripted installs read a `[setup]` table (see docs/INSTALL.md); the dashboard password comes from `GLEYDE_DASHBOARD_PASSWORD`, never a file. |
| `sentinel doctor [--json]` | Checks the install and prints PASS / WARN / FAIL with the exact fix: key, services and heartbeats, scheduler last run, rules age and sync, alert channels and last delivery, disk space, database integrity, file permissions, clock, dashboard binding and password. Exit 1 if anything FAILs. |
| `sentinel fleet checkin [--print] [--force]`, `sentinel fleet new-secret` | Fleet check-in (**off by default**). Every 15 min the scheduler service sends a signed status message to `[fleet] url`. It carries watcher states, last-scan counts, open-alert counts, key state, ruleset version and the doctor summary, and never file names, paths or contents. It is signed with HMAC-SHA256 using `GLEYDE_FLEET_SECRET`, with a timestamp and nonce against replay. HTTPS is required except for localhost. `--print` shows exactly what would be sent. See [docs/FLEET.md](docs/FLEET.md). |
| `sentinel fleet-server [--port N] [--set-password]` | Receives check-ins and serves the Fleet page (client, machine, last seen, watchers, last scan, open alerts, key, ruleset, doctor). Same login, CSRF and Host-header protection as the dashboard. A machine that stops checking in turns red after `[fleet_server] stale_minutes`, and a `fleet_stale` alert goes through the alert engine. Per-client secrets: `GLEYDE_FLEET_SECRET_<CLIENT_ID>`. |
| `install.sh` / `install.ps1` (in the standalone bundle) | Installs the PyInstaller bundle (no Python needed) after checking its SHA-256, then runs setup; `--uninstall` / `-Uninstall` removes it and keeps the state folder. CI builds, smoke-tests and installs it on each OS. Unsigned and unpublished. See [docs/INSTALL.md](docs/INSTALL.md). |
| `sentinel web add\|remove DOMAIN`, `sentinel web list [--json]`, `sentinel web check [DOMAIN] [--json]` | Website and email-domain monitor: uptime and response time, HTTP to HTTPS redirect, certificate expiry (alerts at 30/14/7 days), security headers, SPF/DKIM/DMARC with a plain-English verdict. Read-only public checks only (see [Website monitor](#website-and-email-domain-monitor-phase-3a)). |
| `sentinel eval [--report EVAL_REPORT.md] [--json] [--check-baseline]` | Scores the detection pipeline on three generated, harmless, labelled corpora: a TRAIN set used during development, a held-out TEST set written after the Phase 3B logic was frozen, and a TEST 3C set written before the Phase 3C changes (73 threats and 72 clean lookalikes in all). Each is reported separately. **Synthetic material only: not a real-world malware catch rate.** See [EVAL_REPORT.md](EVAL_REPORT.md). `--check-baseline` exits 1 if held-out detection fell or a false-positive rate rose. |
| `sentinel alerts ack ID [ID ...] \| --all-open` | Acknowledges alerts. "Open alerts" (status, dashboard) are unacknowledged critical/high/medium ones; an acknowledged alert that happens again opens again. |
| `sentinel alerts check` | Runs every alert source once now (the scheduler and the watchers do this every 30 s). |
| `sentinel alerts test [--channel email\|sms]` | Sends a test alert through the configured channels and says whether anything left the machine. |
| `sentinel alerts digest` | Sends the digest now. |
| `sentinel report generate --month YYYY-MM [--client NAME] [--sample] [--format html\|pdf\|both] [--out DIR]` | Writes the client-facing monthly security report (branded PDF + HTML). `--sample` writes made-up preview data watermarked SAMPLE DATA. |
| `sentinel report schedule [--run-now [--month YYYY-MM] [--force]]` | Shows the monthly report schedule (on/off, email, next run, last result), or does now what the scheduler does on the 1st. |
| `sentinel report monthly [--month YYYY-MM \| --current] [--format html\|pdf\|both] [--out DIR]` | Writes the detailed technical audit for a month (default: last month) as local files. |
| `sentinel quarantine list [--all] [--json]` | Lists vault items (`--all` includes restored items). |
| `sentinel quarantine restore <id> [--to PATH] [--force]` | Decrypts a file, checks its hash and puts it back with its original mode and mtime. |
| `sentinel canary deploy <dir>` | Writes `passwords.xlsx`, `wallet_backup.txt` and `client_list.docx`. It never overwrites existing files. |
| `sentinel canary watch [--verbose]` | Runs the watcher in the foreground. Silent unless `--verbose` (stderr only). |
| `sentinel canary status` | Health of both watchers from their heartbeats. Exit code 4 means WATCHER DOWN or FILE WATCHER DOWN. |
| `sentinel service install\|uninstall\|status [--user\|--system] [--dry-run] [--file-watcher [--watch DIR ...] \| --scheduler]` | Runs the canary watcher (or, with `--file-watcher`, the real-time scanner; with `--scheduler`, scheduled scans and alerts) as a systemd unit (Linux), launchd agent/daemon (macOS) or scheduled task (Windows). `--dry-run` prints the files and commands. |
| `sentinel key status` | Where the vault key comes from (env, keychain, legacy file) and its fingerprint. |
| `sentinel key generate [--store]` | Prints a new key for `GLEYDE_QUARANTINE_KEY`, or with `--store` creates one in the OS keychain. Never replaces an existing key. |
| `sentinel key migrate` | Moves a Phase 1 `quarantine.key` file into the OS keychain and deletes the file. |
| `sentinel intel lookup <sha256\|path> [--upload] [--provider P]` | Runs an intel lookup and saves a JSON report. Exits 1 with a one-line message on rate limits, timeouts or bad keys. |
| `sentinel dashboard [--port N] [--set-password]` | Starts the dashboard on `127.0.0.1`. The first run asks for a password (needs a terminal). |
| `sentinel users [--fleet] list\|add NAME [--role admin\|readonly] [--password-env VAR]\|remove NAME\|passwd NAME\|role NAME ROLE\|totp NAME\|totp-confirm NAME CODE\|totp-off NAME` | Per-user accounts for the dashboard (or, with `--fleet`, the fleet server). `readonly` users can see every page but every POST except login and logout is refused. `totp` turns on two-factor login (RFC 6238, any authenticator app) and prints 10 single-use recovery codes **once**. They are stored only as keyed hashes. `--set-password` still sets the `admin` account. |
| `sentinel audit verify [--json]`, `sentinel audit list [--limit N]` | The hash-chained audit log covers alerts, quarantine and restore, config changes, logins, acknowledgements, service start and stop, user changes and purges. `verify` exits 1 if any entry was edited, deleted, reordered or truncated. Doctor runs the same check, and a broken chain raises a **critical** alert. |
| `sentinel backup create [--out FILE] [--with-vault]`, `backup verify FILE`, `backup restore FILE [--force]` | Encrypted backup (scrypt + Fernet) of the config, database, audit anchor and vault index, plus the encrypted vault files with `--with-vault`. The passphrase comes from `GLEYDE_BACKUP_PASSPHRASE` (12+ characters). Vault keys are never included. Restore refuses while the service runs and moves the current files aside first. |
| `sentinel purge [--dry-run]` | Applies the `[retention]` limits now: old scan history, acknowledged alerts, canary events, schedule runs, uptime, web checks and reports. Quarantine records and the audit log are never purged, and each purge is recorded in the audit log. The scheduler runs it daily. What is stored where: [docs/DATA_STORED.md](docs/DATA_STORED.md). |
| `sentinel update check [--json]`, `update apply --yes`, `update rollback` | Signed update manifests. `check` fetches `[update] manifest_url` and its Ed25519 signature, verifies it against the public key(s) bundled in `sentinel/data/update_keys.txt`, and only reports. `apply` verifies everything again on a fresh download (signature, expiry, no downgrade, size, SHA-256), unpacks the release next to the current one, and keeps the previous one for `rollback`. **The bundled key file is empty**: no release key exists yet, so updates report "not configured" (docs/SIGNING.md). |
| `sentinel config check`, `sentinel config accept [--reason TEXT]` | Config integrity: a keyed hash of the accepted config file. An unaccepted change is a doctor FAIL and a high alert. `accept` records a deliberate edit in the audit log. |

## Modules

```
sentinel/
  config.py          TOML config + env-only secrets
  db.py              SQLite schema + additive migrations
  core.py            scan → score → quarantine pipeline shared by CLI/dashboard
  keystore.py        vault key: env var → OS keychain → legacy file (read-only)
  service.py         systemd / launchd / Task Scheduler definitions
  realtime.py        watch-files: watchdog/fanotify events → settle → scan → quarantine
  scanner/           checks.py (heuristics, second-signal gate, two-independent-signals rule, allowlist),
                     behavior.py (script behaviours: download-and-run, persistence, backup deletion, ...), engine.py (walker,
                     timed reads, deep checks), yara_rules.py (YARA engine, community set, type
                     groups), cache.py (incremental cache), pool.py (worker processes),
                     fileio.py (bounded/mmap reads), filetype.py (magic typing, mismatch),
                     archive.py (in-memory zip/tar/gzip inspection, Office macros)
  ruleset/           sync.py (pinned fetch, licences, per-file compile), corpus.py (clean corpus),
                     gate.py (fpcheck, promote), tiers.py (tiers, families, caps), split.py +
                     groups.py (lossless pruning by file type), overview.py (Rules page/report)
  rules/             starter.yar (bundled harmless starter rules), sources.lock.json (pins),
                     SOURCES.md (licences)
  quarantine/        vault.py (Fernet vault, restore), placeholder.py (tagged placeholders)
  canary/            baits.py, deploy.py, watcher.py, fanotify.py, attribution.py, health.py
  intel/             providers.py (VirusTotal, ANY.RUN, mock), http.py (retries/backoff),
                     service.py (hash-only policy, reports)
  dashboard/         app.py (FastAPI), auth.py (login, sessions, CSRF, Host checks),
                     reports.py (HTML/PDF export), templates/
  testdata.py        harmless sample generator (used by tests and tools/)
tools/generate_test_data.py, tools/baseline.py (record/compare), tools/detection_report.py
tests/
```

### Scanning safely (Phase 1.5 item 1)

- `/proc`, `/sys` and `/dev` are never entered, nor any mount of a virtual filesystem type (`proc`, `sysfs`, `devtmpfs`, `cgroup2`, `debugfs`, `fusectl`, … read from `/proc/mounts`). Both lists are configurable: `skip_paths`, `skip_fs_types`. Scanning a skipped path directly is refused with a message.
- Files above `max_file_size` (512 MB) are skipped entirely: not read, not hashed, listed as skipped.
- Each read has a deadline (`read_timeout`, 30 s). Reads run on a worker thread; if one blocks (a stuck network mount, a FIFO that appeared mid-scan), the file is reported as an error and the scan moves on.
- Files are opened `O_RDONLY | O_NONBLOCK | O_NOFOLLOW`, then checked with `fstat` to be regular files. Symlinks are never followed; FIFOs, sockets and devices are never read.
- The data directory, the rules directories and deployed canaries are never opened.

### Scanner scoring (item 3)

Each check adds points and belongs to a category. Every point added is listed as a reason.

| Check | Points | Category |
|---|---|---|
| SHA-256 on the blocklist (bundled `sentinel/data/blocklist.txt` plus `blocklist_path`) | 100 | decisive |
| EICAR test string | 100 | decisive |
| Double extension, e.g. `.pdf.exe`, including space padding | 60 | name |
| `.scr` screensaver | 50 | name |
| Dropper byte markers (`WScript.Shell`, `ActiveXObject`, `powershell`, …) | 20 each, up to 60 | content |
| High entropy (≥ `entropy_threshold`) | 25, or 5 for known compressed/media formats | content |
| Executable modified within `recent_exec_days` | 20 | recency |
| Executable in an odd location (`/tmp/`, `Downloads`, `AppData\Roaming`, Startup, …: `odd_locations`) | 15 | location |
| Executable content (PE/ELF/Mach-O) behind a document, media, archive or text extension | 60 | type |
| Shebang script behind a document or media extension | 30 | type |
| VBA macro project in an Office file (25 if the extension is a macro-free `.docx`/`.xlsx`/`.pptx`) | 15 | content |
| Something inside a zip/tar/gzip (`archive:<check>`, the strongest member per check) | as for a file | as for a file |
| YARA match, HIGH tier | 80 (`high_points`) | decisive (`high_decisive`) |
| YARA match, SUSPICIOUS tier | 30 (`suspicious_points`), starter rules use their `meta: score` | content |
| YARA match, INFORMATIONAL tier | 0, report only | info |

**Second signal required.** Unless a decisive finding fired, a file only reaches the quarantine threshold when findings from **at least two categories** fired. Otherwise the score is capped at threshold − 1 and the reasons say so (`[cap] only one kind of signal ...`). A `.js` or `.sh` file is no longer scored for its extension at all; a script only scores through content (dropper markers, YARA), and still needs a second kind of signal to be quarantined.

**Allowlist.** `<data_dir>/allowlist.txt` (or `allowlist_path`), one entry per line:

```
sha256:<64 hex>            trusted file content (a bare 64-hex string also works)
path:/opt/vendor/tool      exact file, or a glob such as path:/opt/vendor/*.so
path:/opt/vendor/          trailing slash: that directory and everything below it
```

Hash entries never override the blocklist. Path entries are not even opened, so anything dropped into an allowlisted path is ignored: prefer hashes.

### YARA (item 4)

YARA is optional: `pip install 'gleyde-sentinel[yara]'`. Without yara-python the scanner works as before and `sentinel rules list` says YARA is unavailable.

- Rules load from the bundled `sentinel/rules/starter.yar` (`yara_bundled_rules`) and the local rules folder (`<data_dir>/rules` or `yara_rules_dir`). A file that fails to compile is reported and skipped; the others still load.
- Starter rules: EICAR (decisive), UPX-packed executable, script dropper, PowerShell download cradle, and known-bad tool strings. They are written as hex or split strings so they are harmless text.
- `meta: score` (points), `meta: category` (`decisive` makes the match quarantine on its own) and `meta: description` (shown as the reason).
- `sentinel rules update --from ...` accepts a directory, one rule file, a zip (flattened) or an `https://` URL. Every file must compile before anything is replaced; the swap is atomic and the previous set is kept as `rules.prev`.
- **Self-matches.** Files that contain the rule strings themselves (the rules folders, which are excluded from scans; the test fixtures; `checks.py`, which lists dropper marker names) will match. `checks.py` only gets a content signal, so it stays below the threshold.

### Quarantine and placeholders (item 2)

1. The file is read as bytes and encrypted with Fernet (AES-128-CBC + HMAC).
2. It is written atomically to `<data_dir>/quarantine/<sha256>.bin` with mode `0600`.
3. The original path, hash, score, reasons, mode and timestamps are saved in SQLite.
4. The original is replaced by a **placeholder**: same name, size and timestamps, no execute bits. It starts with a 56-byte marker (magic + the original's SHA-256 + an HMAC tag keyed from the vault key) followed by zeros. The scanner recognises placeholders by content, not by mode bits, so it works on Windows where there are none. A valid placeholder is listed as such and **never quarantined again**; a forged marker (wrong HMAC) is scanned normally. Files under 56 bytes grow to 56 bytes as placeholders.
5. `restore` refuses to overwrite a placeholder that has changed unless you pass `--force`, verifies the SHA-256 of the decrypted content, and reports a wrong key or a tampered vault file.

### Vault key (item 8)

The key is no longer stored next to the vault. It is looked up in this order:

1. **`GLEYDE_QUARANTINE_KEY`** environment variable.
2. **The OS keychain** via `keyring`: macOS Keychain, Windows Credential Manager, Secret Service (GNOME Keyring/KWallet) on Linux desktops. One entry per data directory (service `gleyde-sentinel`).
3. A Phase 1 `<data_dir>/quarantine.key`, read-only and with a warning on every scan, until `sentinel key migrate` moves it into the keychain (the file is overwritten and deleted).

A new key is created automatically only in the keychain. With no keychain and no variable, Sentinel still scans but refuses to quarantine, and tells you to run `sentinel key generate` and set the variable. The vault stores the key's fingerprint, so a different key is refused up front instead of failing at restore time.

**Tradeoff.**

| | OS keychain | Environment variable |
|---|---|---|
| At rest | Encrypted by the OS, unlocked with the user's login | Wherever you put it: a unit file, a launchd plist, a secrets manager |
| Who can read it | That user's processes (macOS may prompt) | Any process that can read the service definition or `/proc/<pid>/environ` of the same user/root |
| Headless servers, root services, CI | Usually **not available** (no Secret Service, no logged-in session) | Works everywhere |
| Background services | Only if they run as the same user in a session that unlocks the keychain | Works; set it in the service environment |
| Recovery | Tied to that account and machine; export a backup | You hold the copy, so back it up offline |

Rule of thumb: desktops and laptops → keychain. Servers and the system-wide service → env var from a root-only file (`EnvironmentFile=` with mode 0600, or your secrets manager). In both cases keep an offline backup: losing the key loses the vault.

### Canaries (items 5 and 6)

- Office baits are valid OOXML zips, stored uncompressed so the token can be found with a byte search. Every name, host and password in them is fake (`.example` domains, random passwords).
- Events go to SQLite and `<data_dir>/canary_events.jsonl` (mode 0600). The watcher never prints, pops up or notifies.

**Event sources**, best first:

- **fanotify** (Linux, root): the kernel hands over the pid of whoever opened, read or wrote a canary. In the default `fanotify = "permission"` mode the opener is **paused while it is identified, then always allowed**: nothing is ever blocked, but the open waits for the watcher's reply (normally under a millisecond). That is what labels a fast `cat` or `cp` correctly. If the watcher hangs, opens of the canary files hang with it until the watcher dies; set `fanotify = "notify"` to never pause (fast processes may then show as exited) or `"off"`.
- **inotify** (Linux): delete, move, metadata changes, and copy detection (a new file in a watched folder that contains a bait token → `copy_detected`). Without fanotify (no root), it also reports opens and reads.
- **access-time polling** on macOS and Windows, which have no open events.

**Attribution without a pid** falls back to a process holding the canary open, then a rolling psutil snapshot (once a second) of processes whose command line names the canary. Every event records how it was attributed (`fanotify-permission`, `fanotify`, `open-files`, `snapshot`, `snapshot-cmdline`, `none`).

**Ignore list** (`ignore_processes`): search indexers and backup tools. Their events are stored with `suppressed=1`: kept for audit, shown under "Ignored" in the dashboard and the canary report, not counted as alerts. A bare name only counts when the executable is a trusted system binary (root-owned and not group/world-writable on POSIX; under `Windows` or `Program Files` on Windows), so a malicious binary named `updatedb` in a home folder is still an alert, and the event says why. Entries with a path separator match the executable path exactly.

**Background service and heartbeat.** `sentinel service install` writes and starts:

- Linux: systemd unit `gleyde-sentinel-watcher` (system, or `--user`), `Restart=always`.
- macOS: launchd `com.gleyde.sentinel.watcher` (LaunchDaemon with `--system`, LaunchAgent otherwise), `KeepAlive`.
- Windows: scheduled task `GleydeSentinelWatcher` at logon (or at startup with `--system`), hidden `pythonw`, restart on failure.

The watcher writes a heartbeat to the database every 30 s (`heartbeat_interval`). If it is older than 90 s (`heartbeat_stale_after`) while canaries are deployed, the CLI prints a red **WATCHER DOWN** and `canary status` exits 4, and every dashboard page shows a red banner.

### Intel (item 9)

- `provider = "auto"` uses VirusTotal if its key is set, then ANY.RUN, otherwise **mock** mode (offline, labelled as mock).
- Only the hash is sent by default. File bytes are sent only with `--upload` on a file path, with a warning on stderr.
- **Rate limits and failures.** Calls retry on HTTP 429, 502/503/504, timeouts and connection errors, up to `max_retries` (3) times, with exponential backoff `backoff_base × 2ⁿ` (jittered, capped at `backoff_max`, 60 s). `Retry-After` is honoured; a requested wait longer than `backoff_max` is reported instead of slept through. A used-up VirusTotal quota and rejected keys (401/403) are not retried. Uploads retry only when the bytes certainly did not arrive (429 or a failed connection), so a file is never sent twice by accident.
- Every failure becomes a one-line message (`VirusTotal rate limit hit and retries used up; it asked to wait 60s`, `cannot reach ANY.RUN (ConnectError); check the network or proxy`, …) saved in the report; the CLI exits 1 without a traceback.
- Each lookup writes `<data_dir>/reports/intel/<sha256>/<provider>-<timestamp>.json` and a database row.
- Both clients are tested against mocked HTTP. **Neither has been run against a live account.** ANY.RUN endpoint access depends on your plan; change `anyrun_url` if needed.

### Community rulesets (Phase 2A items 1–3)

```bash
sentinel rules sync        # signature-base + ReversingLabs, pinned commits → <data_dir>/rulesets/staging
sentinel rules fpcheck     # every staged rule over the clean corpus; noisy rules are disabled
sentinel rules promote     # staging → active (refused unless fpcheck passed on this exact version)
```

- **Sources and licences** (`sentinel/rules/SOURCES.md`): Neo23x0/signature-base (DRL 1.1, commercial use allowed, rule authors are kept in every match) and ReversingLabs (MIT) are the default. Yara-Rules (GPL) and Elastic protections-artifacts (Elastic License 2.0) are **opt-in** (`[rules] sources`) because they restrict commercial or hosted use; Gleyde may sell services using these rules, so get legal review first. Individual files with their own non-commercial or unknown licence meta are excluded unless `allow_restricted_rule_files = true`.
- Each file is compiled on its own; broken files go to `rulesets/broken/<source>/` with the error. The externals `filename`, `filepath`, `extension`, `filetype` and `owner` are declared and filled at scan time.
- **False-positive gate**: the clean corpus is system binaries and libraries, Python site-packages, `node_modules` where present, and Sentinel's own source (`corpus_paths` to change it). A rule matching more than `fp_max_hits_system` / `fp_max_hits_other` clean files (default 0) is disabled with the evidence paths in `disabled.json`. A regression test fails if the active set gives any decisive hit on Sentinel's own source.
- **Tiers**: HIGH (malware families, known offensive tools; may quarantine alone), SUSPICIOUS (needs a second kind of signal), INFORMATIONAL (packers, compilers, PUA, hacktool-ish; reported, never scored). The mapping is a heuristic on rule names, tags and metadata; override any rule with `[rules.tier_overrides]`. Matches from the same family count once; per-tier caps limit how much one tier can add.
- **Pruning by file type**: at promote, rules whose condition requires a magic number (`uint16(0) == 0x5A4D and …`, `pe.is_pe and …`) are moved to per-type groups (PE, ELF, Mach-O, OLE, PDF, zip, RTF). A file runs the type-independent rules plus its own type's group. Only provably lossless moves are made; verified on 8,588 files against the unpruned set with zero differences.

### Scan performance (item 4)

- **Incremental cache** (`<data_dir>/scan_cache.db`): a file is not read again while its path, device, inode, size, mtime and ctime are unchanged and the rules and config are the same. Any rule, tier, config or Sentinel version change empties it. Blocklist, allowlist and recency are re-evaluated on every hit. Delete the file any time.
- **Worker processes** (`workers`, default up to 4): each file has a deadline; a hung or crashed worker is killed and replaced and the file reported as an error. If workers cannot start, the scan continues in-process.
- YARA sees the whole file up to `yara_max_bytes` (memory-mapped, read-only, in a worker; at most 64 MB copied when in-process), with a per-file timeout and `yara_max_matches`.

### File types and archives (item 5)

- Files are typed by magic bytes: pe, elf, macho, script, office, pdf, archive, other. The type is shown in reports and passed to YARA as `filetype`.
- A mismatch between the extension and the content is a signal of its own (see the table). "MZ" at the start of a text file is not a PE: a PE header or binary content is required.
- zip, tar and gzip files up to `archive_max_bytes` are opened **in memory only** (nothing is extracted to disk, links in tars are never followed) and each member gets the full content checks. Limits: depth, entries, bytes per member, total bytes, compression ratio and time. Hitting one leaves a 0-point note. 7z/RAR/xz/bzip2/zstd are typed but not opened.

### Real-time scanning (item 6)

```bash
sentinel watch-files ~/Downloads ~/Desktop --verbose      # foreground
sentinel service install --file-watcher --watch ~/Downloads   # second background service
```

- watchdog events (plus fanotify close-after-write on Linux as root) are debounced: a file is scanned once no event arrived for `settle_delay` seconds and its size and mtime stopped changing. At most `max_pending` files wait; beyond that, events are dropped and the directory is rescanned once things calm down.
- Same engine, allowlist, cache and quarantine rules as `sentinel scan`. The data directory, vault, rules, logs, DB and canary baits are never scanned. Sentinel's own placeholder writes are recognised and not rescanned, and a file you restored from quarantine is not quarantined again.
- Its own heartbeat: **FILE WATCHER DOWN** in `sentinel service status`, after scans and in the dashboard when `[realtime] paths` are configured and the watcher is not running (or its heartbeat is stale).
- It scans after a file is written; it does not block a file from running.

### Scheduled scans (Phase 2B item 1)

```bash
sentinel schedule add home ~/ --daily 02:30 --profile quick
sentinel schedule add system / --weekly sun@03:00 --profile full
sentinel service install --scheduler          # third background service: runs due schedules
sentinel schedule list ; sentinel schedule runs
```

- **quick**: no archive inspection, files over 64 MB skipped, its own incremental cache. **full**: exactly `sentinel scan`, sharing its cache. Unchanged files are not re-read in either.
- **Missed runs** (machine asleep or off, daemon stopped): a run more than `missed_grace_seconds` late runs **once** when the daemon next looks, recorded as `missed` with the number of occurrences skipped. No backlog.
- **No overlap**: one scheduled scan at a time per data directory (an OS file lock shared by the daemon and `run-now`); a run that finds it busy is recorded as `skipped`. A scan process that dies releases the lock; its run is marked `failed (interrupted)`.
- Every run is recorded (start, end, seconds, files, flagged, quarantined, errors, cache hits). **failed** (target missing or unreadable, crash) and **partial** (some files unreadable) runs show in `sentinel status`, the dashboard Schedules page and as alerts (item 2). SCHEDULER DOWN when schedules exist and the daemon's heartbeat is stale; overdue schedules are listed as MISSED.

### Alerts (Phase 2B item 2)

Sources, default severity: canary opened (**critical**); file quarantined, HIGH-tier YARA hit not quarantined, canary watcher / file watcher / scheduler down, scheduled scan failed, quarantine blocked by a missing key (**high**); scheduled scan partial or missed, ruleset sync failed (**medium**); scan skipped for overlap, recoveries (**info**). Override per source in `[alerts.severity_overrides]`.

- **Routing** per severity (`[alerts.routes]`): `sms`, `email`, `digest` (daily summary at `digest_time`), or nothing (dashboard only). Every alert is stored and on the dashboard Alerts page whatever its route.
- **Dedup**: the same source and subject within `dedup_window_minutes` is one alert with a count; nothing is re-sent. **Grouping**: a burst (e.g. a full scan quarantining 40 files) becomes one alert listing them. **Conditions** (watcher down, key missing) alert when they start, every `reminder_hours` while they last, and once when they recover.
- **Rate limit** per channel per hour (`[alerts.rate_limit_per_hour]`, default sms 5 / email 20); alerts over the limit, and alerts whose delivery failed, go into the next digest instead of being dropped. **Critical** alerts do not count against that cap and have their own, higher one (`[alerts.critical_rate_limit_per_hour]`, default sms 20 / email 60). When alerts were held back, one "N more alerts suppressed" message per channel per hour says how many, by severity.
- **Delivery** is dry-run unless configured: SMTP (STARTTLS or TLS only), SendGrid or Twilio, with credentials from environment variables only. `GLEYDE_ALERTS_DRY_RUN=1` forces dry-run. Every delivery attempt is recorded; errors are redacted (env secret values in plain, URL-encoded and basic-auth form, `Authorization` headers, `user:pass@` URLs, `password=` pairs).
- **Content**: paths, hashes, scores, rule names, process name, pid, user and executable path. Never file contents, never process command lines.
- Who runs the checks: the scheduler service every 30 s, and the canary and file watchers from their heartbeat threads (so a dead scheduler is still reported). A canary event triggers a check at once. A cross-process lock keeps two checks from overlapping. If no Sentinel service runs at all, nothing alerts: `sentinel status` and the dashboard still show the state.

### Monthly security report (Phase 2B-2 item 2)

`sentinel report generate --month 2026-11` writes `<data_dir>/reports/security-2026-11[-client].pdf` and `.html` (mode 0600): a short report for the client, in plain English. Dark theme with gold accents; `[reports] brand_name` and `[reports] logo` (PNG or JPEG, up to 512 KB).

- **Status**: *Protected* or *Needs attention*, with the reasons: decoy files touched, high-risk files not quarantined, scheduled scans failed or missed, no scans in a finished month, nothing running at all, a component under `[reports] uptime_target` (95 %), the quarantine key blocked, alert deliveries failed. Quarantined threats on their own are *Protected* (they were handled) with a "review them" action.
- **Contents**: executive summary; scans run and files checked; threats quarantined (path, SHA-256, score); decoy-file events (process and user); watcher uptime per component, with outages; alerts raised, sent, dry-run, held back by the rate limit and failed; ruleset version; this month against last month; recommended actions built only from the findings.
- **Real numbers only.** Uptime comes from the heartbeat history (one row per unbroken run of heartbeats; a gap over 5 minutes is an outage), measured from the first heartbeat if Sentinel was installed mid-month. A component that never ran says "no data", not 100 %. A month with nothing found says **No threats detected** with its real counts and uptime. Uptime history starts with this version: earlier months show "no data".
- **Sample data**: `--sample` writes `sample-security-*.pdf/html` from fixed made-up numbers, watermarked SAMPLE DATA on every page. Nothing is read from or written to the database.
- **Safe with hostile file names**: every value is HTML-escaped; control, bidi and zero-width characters are shown as `\uXXXX`; values over 160 characters are shortened in the middle; tables wrap anywhere. The PDF renderer may load only inline `data:` URIs (no files, no URLs).
- **Schedule**: the scheduler service writes last month's report on the 1st (or the first time it runs after that) and raises an info alert. With `[reports] email_monthly = true` it emails the PDF through the alert email transport to `[reports] email_to` (else `[client] email_to`, else `[alerts] email_to`). Dry-run unless real email is configured. A failed email is retried every 6 hours, 3 attempts, then a medium alert. `sentinel report schedule` shows the state.
- **PDF engine**: WeasyPrint (`pip install -e ".[pdf]"`, needs Pango). Without it the same facts go into a plainer ReportLab PDF. `report generate` prints which one it used.
- `sentinel report monthly` is still there: the detailed technical audit (top 50 files, per-schedule runs, delivery by channel and status).

### Website and email-domain monitor (Phase 3A)

`sentinel web add example.com` (or the dashboard's Websites page). The scheduler service checks each
domain every `[web] interval_minutes` (15) and the certificate and DNS every `deep_interval_hours` (6):

- **Uptime**: `GET https://<domain>/`; up = any HTTP answer below 500. "Website down" (high) after
  `down_after` (2) failures in a row, "back up" (info) when it answers again. Redirects are followed
  only inside the same domain, at most 5.
- **HTTPS**: whether `http://<domain>/` redirects to `https://` (medium alert if not).
- **Certificate**: validity for the name and days left; alerts at 30 and 14 days (medium) and 7 days,
  expired or invalid (high). One alert per threshold.
- **Security headers** on the home page: HSTS, Content-Security-Policy, X-Content-Type-Options,
  clickjacking protection (X-Frame-Options or CSP frame-ancestors), Referrer-Policy, Permissions-Policy.
  Missing HSTS / nosniff / clickjacking protection raises an info alert.
- **Email protection** (DNS TXT): SPF (strict / soft / weak / missing / broken), DMARC (enforcing,
  monitoring only, missing), DKIM under about 30 common selector names. Verdict good / partial / poor
  in plain English; partial or poor raises a medium alert.

What it never does: only GET/HEAD requests (no body, no cookies, no credentials, no query strings),
a TLS handshake to port 443 and DNS TXT queries, only to the domains you added. No vulnerability
scanning, no port scanning, no path guessing, no brute forcing. IP addresses, single-label and local
names are refused. Standard library only (`http.client`, `ssl`, a small DNS client). Checks run from the
client's machine: one vantage point, so a local internet outage looks like a site outage.

## Alert outbox (Phase 3A)

Checks never talk to a mail server or SMS API. They decide what to send and queue it in
`alert_deliveries` (status `queued`); a worker thread in the same process sends it. Each send has
`[alerts] timeout + 5` seconds; a transport that hangs is abandoned and that channel is not tried again
while it is still hung. Failures are retried after 1, 5 and 30 minutes (4 attempts), then the alert goes
back to the daily digest. The queue is in SQLite, so it survives a restart; the queued message (already
redacted) is deleted once delivery is final. Short-lived commands (`alerts test`, `alerts check`,
`report schedule --run-now`) wait up to `2 x timeout + 5` s for their messages.

## Client profile and status (Phase 2B-2 item 3)

```toml
[client]
name = "Acme Dental"
machines = ["front-desk-pc", "office-mac"]
contacts = ["Jane Doe <jane@acme.example>", "+15551230000"]
plan = "Business"
email_to = ["it@acme.example"]      # alert recipients for this client
sms_to = ["+15551230000"]
[client.routes]
high = ["sms", "email"]             # per-severity override of [alerts.routes]
```

The name appears in alert subjects and texts (`Gleyde Sentinel · Acme Dental`), the digest, the report and its file name, `sentinel status` and the dashboard header. `plan` is a label: it changes nothing. `machines` is a list of labels: each machine runs its own Sentinel and its report covers that machine only.

`sentinel status --json` prints one JSON object (`schema: 1`): `watchers` (canary, file_watcher, scheduler: state, message, last beat), `last_scan`, `last_scheduled_run`, `overdue_schedules`, `open_alerts` (waiting for the digest, or critical/high/medium in the last 24 h; there is no acknowledge button), `key` (where it comes from, blocked or not; never the key), `ruleset` (active version, rules, FP-gate disabled, last sync), `ok` and `problems`. Exit 4 if a watcher is down.

### Dashboard (item 7)

Pages for the overview, scans, the quarantine vault, canary alerts (and ignored events), intel results and **Rules** (active ruleset version, sources and licences, rules per tier, disabled rules with evidence, last sync, last FP check), with HTML/PDF exports. Dark theme with gold accents.

- Binds to **127.0.0.1 only**; the config refuses any other host and the CLI has no `--host` option.
- Rejects requests whose `Host` header is not `127.0.0.1` or `localhost` (any port), which stops DNS-rebinding attacks.
- Login with a password chosen on first run (≥ 12 characters, argon2id hash in SQLite). Sessions are server-side (only a hash of the cookie is stored), `HttpOnly`, `SameSite=Strict`, expire after `session_hours`. Repeated wrong passwords lock the login out with a doubling delay. Changing the password signs every session out.
- Every POST needs a CSRF token tied to the session, and a cross-site `Origin`/`Referer` is refused.
- Security headers: a strict Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: same-origin`, `no-store`.
- File names and paths are escaped in HTML and PDF output. The dashboard is read-only (restores happen in the CLI) except for one button:
- **Alerts** page: history with per-alert delivery status, delivery counts for 24 h / 7 d / all (sent, dry-run, suppressed by the rate limit, failed), the hourly limits, the "more alerts suppressed" messages, digests, and **Send test alert** (POST with CSRF; one every 60 s and 5 per hour, CLI included).
- **Schedules** page: each schedule's next and last run and status, MISSED, recent runs, and the monthly report schedule.
- **Reports** page: saved reports to download (attachments only; names checked; symlinks refused; served with a CSP that runs nothing), and any month's client report or technical audit built on demand.

## Tests

```bash
pytest -q
```

About 600 tests (1 skipped when run as root). Every email and SMS goes to a mock or dry-run transport: the suite forces `GLEYDE_ALERTS_DRY_RUN=1` and removes the credential variables. All network calls go to mocked transports; the tests never touch a real keychain (an in-memory keyring is installed for every test). Linux-only tests (inotify, fanotify, systemd) run real watchers and real reader processes; fanotify tests are skipped without root.
