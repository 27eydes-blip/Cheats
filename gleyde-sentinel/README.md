# Gleyde Sentinel — Phase 1.5

Gleyde Sentinel is a defensive security agent for Gleyde Technologies. It does four things:

- scans a folder and gives each file a risk score from 0 to 100, with the reasons listed (heuristics plus optional YARA rules)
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
cp sentinel.example.toml sentinel.toml                 # optional: thresholds, paths
pytest                                                 # run the test suite
```

API keys and the vault key come from environment variables or the OS keychain, never from the config file. A key placed in the config file is rejected.

| Variable | Purpose |
|---|---|
| `GLEYDE_VT_API_KEY` | VirusTotal API key |
| `GLEYDE_ANYRUN_API_KEY` | ANY.RUN API key |
| `GLEYDE_QUARANTINE_KEY` | Vault key (Fernet). Overrides the OS keychain. Needed where no keychain exists, see [Vault key](#vault-key). |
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
| `sentinel quarantine list [--all] [--json]` | Lists vault items (`--all` includes restored items). |
| `sentinel quarantine restore <id> [--to PATH] [--force]` | Decrypts a file, checks its hash and puts it back with its original mode and mtime. |
| `sentinel canary deploy <dir>` | Writes `passwords.xlsx`, `wallet_backup.txt` and `client_list.docx`. It never overwrites existing files. |
| `sentinel canary watch [--verbose]` | Runs the watcher in the foreground. Silent unless `--verbose` (stderr only). |
| `sentinel canary status` | Watcher health from the heartbeat. Exit code 4 means WATCHER DOWN. |
| `sentinel service install\|uninstall\|status [--user\|--system] [--dry-run]` | Runs the watcher as a systemd unit (Linux), launchd agent/daemon (macOS) or scheduled task (Windows). `--dry-run` prints the files and commands. |
| `sentinel key status` | Where the vault key comes from (env, keychain, legacy file) and its fingerprint. |
| `sentinel key generate [--store]` | Prints a new key for `GLEYDE_QUARANTINE_KEY`, or with `--store` creates one in the OS keychain. Never replaces an existing key. |
| `sentinel key migrate` | Moves a Phase 1 `quarantine.key` file into the OS keychain and deletes the file. |
| `sentinel intel lookup <sha256\|path> [--upload] [--provider P]` | Runs an intel lookup and saves a JSON report. Exits 1 with a one-line message on rate limits, timeouts or bad keys. |
| `sentinel dashboard [--port N] [--set-password]` | Starts the dashboard on `127.0.0.1`. The first run asks for a password (needs a terminal). |

## Modules

```
sentinel/
  config.py          TOML config + env-only secrets
  db.py              SQLite schema + additive migrations
  core.py            scan → score → quarantine pipeline shared by CLI/dashboard
  keystore.py        vault key: env var → OS keychain → legacy file (read-only)
  service.py         systemd / launchd / Task Scheduler definitions
  scanner/           checks.py (heuristics, second-signal gate, allowlist), engine.py (walker,
                     timed reads), yara_rules.py (optional YARA engine + ruleset update)
  rules/starter.yar  bundled harmless starter rules
  quarantine/        vault.py (Fernet vault, restore), placeholder.py (tagged placeholders)
  canary/            baits.py, deploy.py, watcher.py, fanotify.py, attribution.py, health.py
  intel/             providers.py (VirusTotal, ANY.RUN, mock), http.py (retries/backoff),
                     service.py (hash-only policy, reports)
  dashboard/         app.py (FastAPI), auth.py (login, sessions, CSRF, Host checks),
                     reports.py (HTML/PDF export), templates/
  testdata.py        harmless sample generator (used by tests and tools/)
tools/generate_test_data.py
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
| YARA match | the rule's `meta: score` | the rule's `meta: category` (default content) |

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

### Dashboard (item 7)

Pages for the overview, scans, the quarantine vault, canary alerts (and ignored events) and intel results, with HTML/PDF exports. Dark theme with gold accents.

- Binds to **127.0.0.1 only**; the config refuses any other host and the CLI has no `--host` option.
- Rejects requests whose `Host` header is not `127.0.0.1` or `localhost` (any port), which stops DNS-rebinding attacks.
- Login with a password chosen on first run (≥ 12 characters, argon2id hash in SQLite). Sessions are server-side (only a hash of the cookie is stored), `HttpOnly`, `SameSite=Strict`, expire after `session_hours`. Repeated wrong passwords lock the login out with a doubling delay. Changing the password signs every session out.
- Every POST needs a CSRF token tied to the session, and a cross-site `Origin`/`Referer` is refused.
- Security headers: a strict Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: same-origin`, `no-store`.
- File names and paths are escaped in HTML and PDF output. The dashboard is read-only: restores happen in the CLI.

## Tests

```bash
pytest -q
```

205 tests (1 skipped when run as root). All network calls go to mocked transports; the tests never touch a real keychain (an in-memory keyring is installed for every test). Linux-only tests (inotify, fanotify, systemd) run real watchers and real reader processes; fanotify tests are skipped without root.
