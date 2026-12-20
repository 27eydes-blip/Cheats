# Architecture

Gleyde Sentinel is a Python program installed on each office PC. It runs as up to three background services,
keeps its state in one SQLite database plus a few files in a data folder, and offers a local web dashboard. There
is no Gleyde cloud service in the loop: alerts go straight from the PC to the office's own email / SMS provider.

## Processes

| Process | Started by | What it does | Code |
|---|---|---|---|
| Decoy (canary) watcher | systemd / launchd / Task Scheduler, at boot | Watches decoy files; records who touched them when the OS says; runs the response engine if switched on | `sentinel/canary/watcher.py`, `sentinel/response/engine.py` |
| File watcher (optional) | same | Real-time scanning of chosen folders; quarantines on a high-confidence hit if auto-quarantine is on | `sentinel/realtime.py`, `sentinel/scanner/` |
| Scheduler | same | Scheduled scans, the alert engine, website/email-domain checks, the monthly report, retention, audit anchor email, fleet check-in, field-soak sampling | `sentinel/schedule.py` (`cmd_schedule_daemon` in `sentinel/cli.py` lists every hook) |
| Dashboard | a person, on demand | Read-mostly web UI on 127.0.0.1; admin actions need login (+ optional TOTP) | `sentinel/dashboard/` |
| CLI | a person | Everything else: setup, doctor, quarantine restore, key handling, test sends, soak, response restore | `sentinel/cli.py` |
| Fleet server (optional, off) | an MSP, on its own host | Receives signed check-ins from many PCs | `sentinel/fleet_server.py` |

Each service writes a heartbeat row every few seconds; `sentinel doctor`, the dashboard and the alert engine use
them to say loudly when a service is down.

## Data flow

```
 files on disk ──► scanner (hash + heuristics + YARA; bytes only, never executed) ──► scan_results
                                     │ high confidence + auto-quarantine on
                                     ▼
                 vault: encrypt (Fernet) ─► <data_dir>/quarantine/, placeholder left in place
 decoy files ──► fanotify / FSEvents / ReadDirectoryChangesW ──► canary_events ──► alert
                                     │ response on (off by default)
                                     ▼
                 response engine: corroborate (≥2 decoys or mass changes) ─► snapshot / stop / isolate
 alert sources ──► alert engine (dedup, severity routing, rate limits) ──► outbox ──► SMTP / SendGrid / Twilio
 everything security-relevant ──► audit_log (keyed hash chain) ──► weekly head email (optional), fleet check-in
```

## Where data lives

| Item | Location | Protection |
|---|---|---|
| Database (scans, alerts, decoy events, incidents, users, audit log) | `<data_dir>/sentinel.db` | data folder 0700 (root-owned for services) |
| Quarantined files | `<data_dir>/quarantine/` | Fernet-encrypted per file; key elsewhere |
| Audit HMAC key | `<data_dir>/local.key` | 0600, beside (not inside) the database |
| Vault key (services) | `/etc/gleyde-sentinel/quarantine.key`, `%ProgramData%\Gleyde Sentinel Keys\` | root / SYSTEM + Administrators only |
| Alert credentials (services) | `credentials.env` next to the vault key | same folder, same protection |
| Response snapshots | `<data_dir>/response/incidents/<time>/` | plain copies of files changed during an incident |
| Field-soak data | `<data_dir>/soak/` | plain JSON lines; local only |

The full list, with retention, is in [DATA_STORED.md](../../../gleyde-sentinel/docs/DATA_STORED.md).

## What talks to the network

Nothing, by default, except what the owner configures:

- **Alerts:** the office's SMTP server, or `api.sendgrid.com`, `api.twilio.com` (HTTPS).
- **Website checks:** the sites and domains the owner lists (HTTPS + DNS).
- **Rule updates** (off by default): pinned community YARA sources listed in `sentinel/rules/sources.lock.json`.
- **Sample lookups** (off by default; hash only): VirusTotal / ANY.RUN with the owner's API key.
- **Updates** (off until a release key exists): an https URL the owner sets; manifest must be Ed25519-signed.
- **Fleet check-in** (off by default): an MSP's fleet server, HMAC-signed.
- **Dashboard:** listens on loopback only; config and CLI both refuse anything else.

## Build and release

`packaging/build.py` makes a PyInstaller bundle per OS; CI signs it (Windows Authenticode, macOS codesign +
notarization) **only when the certificates are present as GitHub secrets**, otherwise it builds unsigned and says
so. Update manifests are signed offline with `tools/release_sign.py`, never in CI. See
[SIGNING.md](../../../gleyde-sentinel/docs/SIGNING.md) and [RELEASE_PROCESS.md](../../../gleyde-sentinel/docs/RELEASE_PROCESS.md).
