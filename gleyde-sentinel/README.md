# Gleyde Sentinel — Phase 1

Gleyde Sentinel is a defensive security agent for Gleyde Technologies. It does four things:

- scans a folder and gives each file a risk score from 0 to 100, with the reasons listed
- quietly quarantines high-risk files into an encrypted vault and leaves a harmless placeholder in their place
- deploys bait files (canaries) and silently logs anyone who opens or copies them
- looks up sample hashes with VirusTotal or ANY.RUN (mock mode when no API key is set), and shows everything in a local dashboard with HTML/PDF audit exports

**Defensive use only.** It never runs, imports or interprets the files it scans: it only reads their bytes. All state stays on the machine. The only data that can leave it is a SHA-256 hash sent to the intel API, and the file itself only when you pass `--upload`.

---

## Setup

Requires Python 3.11 or newer.

```bash
cd gleyde-sentinel
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
cp sentinel.example.toml sentinel.toml                 # optional: thresholds, paths
pytest                                                 # run the test suite
```

API keys come from environment variables only. A key placed in the config file is rejected.

| Variable | Purpose |
|---|---|
| `GLEYDE_VT_API_KEY` | VirusTotal API key |
| `GLEYDE_ANYRUN_API_KEY` | ANY.RUN API key |
| `GLEYDE_QUARANTINE_KEY` | Optional Fernet key for the vault. If unset, `<data_dir>/quarantine.key` is generated with mode 0600. |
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
sentinel canary watch                             # silent; Ctrl-C to stop
sentinel intel lookup test_data/samples/eicar.com # hash only (mock without a key)
sentinel dashboard                                # http://127.0.0.1:8765
```

The generator creates only benign files: the EICAR test string, plain text with names like `invoice.pdf.exe` and `.scr`, a `.js` file whose only content is comments naming dropper APIs, random bytes, and a zero-filled file with an ELF header. It creates no real malware.

## CLI

| Command | What it does |
|---|---|
| `sentinel scan <path> [--no-quarantine] [--json]` | Scans and scores files, then quarantines those at or above the threshold. Exit code 3 means threats were found. |
| `sentinel quarantine list [--all] [--json]` | Lists vault items (`--all` includes restored items). |
| `sentinel quarantine restore <id> [--to PATH] [--force]` | Decrypts a file, checks its hash and puts it back with its original mode and mtime. |
| `sentinel canary deploy <dir>` | Writes `passwords.xlsx`, `wallet_backup.txt` and `client_list.docx`. It never overwrites existing files. |
| `sentinel canary watch [--verbose]` | Watches the canaries silently. Output only with `--verbose`, and only to stderr. |
| `sentinel intel lookup <sha256\|path> [--upload] [--provider P]` | Runs an intel lookup and saves a JSON report for the sample. |
| `sentinel dashboard [--host H] [--port N]` | Starts the local dashboard. It is read-only. |

Global option: `--config PATH`.

## Modules

```
sentinel/
  config.py          TOML config + env-only secrets
  db.py              SQLite schema (scans, results, quarantine, canaries, events, intel)
  core.py            scan → score → quarantine pipeline shared by CLI/dashboard
  scanner/           checks.py (heuristics), engine.py (walker, hashing)
  quarantine/        vault.py (Fernet vault, placeholders, restore)
  canary/            baits.py (fake docs), deploy.py, watcher.py (silent monitor)
  intel/             providers.py (VirusTotal, ANY.RUN, mock), service.py (hash-only policy, reports)
  dashboard/         app.py (FastAPI), reports.py (HTML/PDF export), templates/
  testdata.py        harmless sample generator (used by tests and tools/)
tools/generate_test_data.py
tests/
```

### Scanner scoring

Each check adds points to a file's score, and the total is capped at 100. Every point added is listed as a reason.

| Check | Points |
|---|---|
| SHA-256 on the local blocklist (bundled `sentinel/data/blocklist.txt` plus `blocklist_path`) | 100 |
| EICAR test string in the file's first `sample_bytes` | 100 |
| Double extension: a decoy extension followed by an executable one, e.g. `.pdf.exe`, including space-padding tricks | 60 |
| `.scr` screensaver | 50 |
| Windows Script Host file (`.js .jse .vbs .vbe .wsf .hta`) | 15 |
| ...plus dropper byte markers (`WScript.Shell`, `ActiveXObject`, `powershell`, …) | 15 each, up to 60 |
| High entropy (≥ `entropy_threshold`) | 25, or 5 for known compressed/media formats |
| Executable modified within `recent_exec_days`. Detected by PE/ELF/Mach-O magic bytes, the execute bit or the extension. | 20 |

How the scanner stays safe:

- Every file is opened with `open(path, "rb")` and nothing else.
- Symlinks are never followed.
- Only regular files are read. FIFOs, sockets and devices are skipped.
- The data directory, deployed canaries and untouched placeholders are never opened. If a placeholder has been modified, it is scanned again like any other file.

### Quarantine

1. The file is read as bytes and encrypted with Fernet (AES-128-CBC + HMAC).
2. It is written atomically to `<data_dir>/quarantine/<sha256>.bin` with mode `0600`, so it has no execute bits.
3. The original path, hash, score, reasons, mode and timestamps are saved in SQLite.
4. The original file is deleted. A **placeholder** takes its place, with the same name, size and timestamps. The placeholder is a sparse, zero-filled file with its execute bits removed. It holds none of the original content and cannot run.
5. `restore` refuses to overwrite a placeholder that has changed since quarantine unless you pass `--force`. It checks the SHA-256 of the decrypted content, and it reports a wrong key or a tampered vault file.

### Canaries

- Office baits are real, valid OOXML zip files, stored uncompressed so the token can be found with a plain byte search. Every name, host and password in them is fake: hostnames use the reserved `.example` domain and the passwords are random.
- On Linux, inotify detects these events: `opened`, `read_closed` (a read, which may be a copy), `modified`, `deleted`, `moved` and `metadata_changed`. A new file in a watched folder that contains a bait token is logged as `copy_detected`. On macOS and Windows, an access-time poller replaces the open/read events.
- Each event is written to SQLite and to `<data_dir>/canary_events.jsonl` (mode 0600), with the time, pid, process, command line and user. The watcher never prints anything or shows popups or notifications.
- **Attribution limits.** The watcher fills in pid, process and user by finding a process that still has the bait file open when the event is handled. A tool that holds the file open is caught, for example an editor or a slow exfiltration script. A very fast reader such as `cat` or `cp` has usually closed the file already. Its event is still logged, but the process shows as unknown, and the users logged in at that moment are recorded instead. Without root, Sentinel cannot see processes owned by other users either. Reliable attribution would need fanotify or auditd. That would be a Phase 2 option.

### Intel

- `provider = "auto"` uses VirusTotal if its key is set, then ANY.RUN, otherwise **mock** mode. Mock mode works offline and labels every result as mock.
- By default only the hash is sent. File bytes are sent only with `--upload` on a file path, and the CLI prints a warning to stderr first.
- Each lookup writes `<data_dir>/reports/intel/<sha256>/<provider>-<timestamp>.json` and adds a database row.
- The VirusTotal v3 client is covered by tests against a mocked HTTP transport. The ANY.RUN client follows its documented API, but **it has not been tested against a live ANY.RUN account**. Endpoint access depends on your ANY.RUN plan, and the base URL can be changed with `anyrun_url`.

### Dashboard

The dashboard has pages for the overview, scan history and scan details, the quarantine vault, canary alerts and intel results. It uses a dark theme with gold accents. HTML and PDF exports are available for each scan, for the quarantine inventory, for canary alerts and for each intel sample. The dashboard binds to `127.0.0.1` by default. **It has no authentication**, so do not expose it on a network. It is read-only: restoring a file is done from the CLI. All file names and paths are escaped in both the HTML and the PDF output.

## Tests

```bash
pytest -q
```

The suite has 52 tests covering the scanner, quarantine, canaries, intel and the dashboard. The canary tests start a real inotify watcher on Linux and check that a separate reader process is attributed to the right pid. One scanner test is skipped when the suite runs as root, because root can read a file with mode 000.
