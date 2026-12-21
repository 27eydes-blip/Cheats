# What Sentinel stores, and where

A technical inventory for whoever runs Sentinel. The plain-language version for clients is
[DATA_HANDLING.md](DATA_HANDLING.md).

All paths are under the **data folder**, `data_dir` in `sentinel.toml`. It defaults to `.sentinel` next to
the config; the installers use the platform's program-data location. Nothing is stored anywhere else, with
three exceptions:
- the OS keychain entry for the vault key;
- the config file itself;
- the service manager's own log, which holds whatever Sentinel prints.

| Path | What it holds | Sensitive? | Kept for |
|---|---|---|---|
| `sentinel.db` (+ `-wal`, `-shm`) | SQLite database; tables listed below | Yes: file paths and names, hashes, user accounts | See the table below |
| `quarantine/` | Quarantined files, **encrypted** (Fernet) with the vault key | Yes: the files themselves | Until restored or deleted by an operator. Never purged automatically |
| `quarantine.key` | Only on installs from Phase 1 that have not run `sentinel key migrate` (read-only, legacy) | **Secret** | Until migrated |
| `local.key` | 32-byte local HMAC key for the audit chain, config integrity and recovery-code hashes (mode 0600) | **Secret** (local) | For the life of the install |
| `audit.head` | MAC-protected pointer to the newest audit entry (detects truncation) | No | Rewritten on each entry |
| `scan_cache.db` | Path, size, mtime and hash of already-scanned files, so unchanged files are skipped | Paths | Rebuilt as needed; safe to delete |
| `rules/`, `rulesets/` | YARA rules and ruleset versions (the last good set is kept) | No | Current and previous versions |
| `reports/` | Generated security reports (PDF/HTML). Paths, hashes, counts; never file contents | Paths | `retention.reports_days` (730) |
| `canary_events.jsonl` | Canary (decoy file) events | Paths | Until deleted (small) |
| `alerts/outbox.jsonl` | Only in dry-run mode: alerts that *would* have been sent | Alert text | Until deleted |
| `backups/` | Encrypted backups from `sentinel backup create` (scrypt + Fernet; no keys inside) | Encrypted | Until deleted by an operator |
| `pre-restore-*/` | The files a `sentinel backup restore` replaced | Same as above | Until deleted by an operator |
| `soak/` | Only during a field soak (`sentinel soak start`): samples every few minutes (boot time, Sentinel's CPU/memory/handles, system CPU/memory/free disk, data-folder size, counts), crash tests, alert labels and notes, reports. No file contents | Alert titles, decoy names | Until deleted (`sentinel soak stop`, then remove the folder) |
| `<reports dir>/proof/` | Generated Proof Reports (JSON + PDF, shareable or internal) and `.tsq` timestamp requests. The **internal** edition contains paths, file names, the computer name and alert titles | Internal edition: yes | Until deleted by an operator |
| `fleet.db` | Fleet server only: check-ins from client machines (counts, statuses, versions) | Machine names | Until deleted |
| `*.lock` | Lock files | No | Transient |

The **report-signing key** (`report-signing.key`) and its public-key history (`report-keys.json`) are in the
admin-only key folder next to the service key, **outside** the data folder, so they are never in backups. Back the
key up with `sentinel proof key backup` (encrypted, to removable media).

The **vault key** is in the OS keychain (or `$GLEYDE_QUARANTINE_KEY`). It is never written into the data
folder by current versions, and it is never put into backups: a backup without the key cannot open
quarantined files, by design.

**Secrets** (SMTP and SMS credentials, intel API keys, fleet shared secret, backup passphrase) come from
environment variables only. They are never written to the config, the database, logs, reports or the
dashboard, and they are redacted where they could appear.

## Database tables

| Table | Contents | Purge (`[retention]`, days) |
|---|---|---|
| `scans`, `scan_results` | One row per scan; per-file path, hash, size, score, reasons | `scan_history_days` (365). A scan that quarantined a file keeps its row and the flagged results; its clean-file results are purged |
| `quarantine` | Record of each quarantined file (original path, hash, status) | Never: the record lives as long as the vault file |
| `alerts`, `alert_deliveries` | Alert title and detail lines (paths, hashes, counts), delivery status and the provider's redacted response | `alerts_days` (365); open, unacknowledged alerts are never purged |
| `alert_test_sends` | Real test sends (`sentinel alerts test-send`): channel, recipients, the provider's response (SMTP reply, message id / SID, delivery status; redacted, no secrets), the confirmation code and when a person confirmed it | `alerts_days` (365); the newest successful test per channel is always kept, as delivery proof |
| `response_incidents` | Automatic-response incidents: the triggering decoy event (no command line), the signals, the level, what was done or would have been done | kept (small); every incident is also in the audit log |
| `<data dir>/response/incidents/*/` | Level 2 snapshots: copies of the files that changed during an incident (may contain real office documents) and a SHA-256 manifest. Readable by root/Administrators only when the service runs as root/SYSTEM | not purged automatically: delete once the incident is closed |
| `<data dir>/response/isolation.json` | While the computer is isolated: when, and the commands that undo it | removed by `sentinel response restore-network` |
| `canaries`, `canary_events` | Decoy files and what touched them | `canary_events_days` (365) |
| `heartbeats`, `uptime` | Service liveness | `uptime_days` (400) |
| `websites`, `web_checks` | Monitored URLs and check results | `web_checks_days` (180) |
| `schedules`, `schedule_runs` | Scheduled jobs and their runs | `schedule_runs_days` (365); the newest run of each schedule is kept |
| `intel_reports` | Cached threat-intel answers per hash | `reports_days` (730) |
| `audit_log` | Hash-chained audit entries | **Never purged.** Each purge adds an entry with what was removed |
| `users`, `recovery_codes`, `sessions` | Dashboard accounts: argon2id password hashes, TOTP secrets, HMAC'd recovery codes, sessions | Until the account is removed. Sessions expire |
| `proof_chain` | Proof Report coverage records: one per day and per service start/stop. Machine ID (random), version, service states, doctor counts, alert-confirmation state, settings, counts and short events **without file names or paths**; each hash-chained and signed. See [PROOF-REPORT.md](../../docs/sentinel/PROOF-REPORT.md) | **Never purged** (the chain must stay whole; rows are small) |
| `settings` | Small internal state (login lockout, last purge time, config baseline hash) | Overwritten |

`sentinel purge --dry-run` shows what a purge would remove, and `sentinel purge` runs it now. With
`retention.enabled` (the default), the scheduler runs it once a day. A value of `0` keeps that kind of data
for ever.

The audit log grows by a few hundred bytes per security event. That is roughly 1 to 5 MB a year on a
typical office PC. It is append-only by design: purging it would defeat its purpose.

## Removing everything

1. Stop the service. Then uninstall with the platform's uninstall script (see INSTALL.md), or remove the
   service yourself.
2. **Restore or delete quarantined files first.** Without the vault key the vault cannot be opened, and once
   the key is deleted nobody can open it.
3. Delete the data folder.
4. Delete the config file.
5. Delete the services' key file (`/etc/gleyde-sentinel/quarantine.key`, or
   `C:\ProgramData\Gleyde Sentinel Keys\quarantine.key` on Windows; uninstall keeps it, like the vault) and
   any `GLEYDE_QUARANTINE_KEY` variable. Delete the vault key from the OS keychain. The entry is service `gleyde-sentinel`, account
   `quarantine-key:<first 16 hex of SHA-256 of the data folder's full path>`. `sentinel key status` shows the
   key source and fingerprint.
6. Unset the environment variables you set for Sentinel.
7. On a fleet server, also delete its data folder (with `fleet.db`).

Nothing is kept anywhere else by Sentinel. Copies that other parties hold are outside its control:
- e-mail and SMS alerts already delivered;
- answers held by intel services you enabled;
- the fleet server's copy of a client's check-ins.
