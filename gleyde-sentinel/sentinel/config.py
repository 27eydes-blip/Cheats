"""Configuration loading.

Settings come from a TOML file (see ``sentinel.example.toml``). Secrets such as
API keys are never read from the file: they come from environment variables only.
"""

from __future__ import annotations

import math
import os
import re
import tomllib
from dataclasses import dataclass, field, fields, is_dataclass
from pathlib import Path
from typing import Any, get_args, get_origin, get_type_hints

DEFAULT_CONFIG_NAMES = ("sentinel.toml",)
CONFIG_ENV = "GLEYDE_SENTINEL_CONFIG"

# Environment variable names for secrets.
ENV_VT_KEY = "GLEYDE_VT_API_KEY"
ENV_ANYRUN_KEY = "GLEYDE_ANYRUN_API_KEY"
ENV_QUARANTINE_KEY = "GLEYDE_QUARANTINE_KEY"
# Alert delivery credentials (environment only; never in config, logs, DB, reports or dashboard).
ENV_SMTP_USER = "GLEYDE_SMTP_USER"
ENV_SMTP_PASSWORD = "GLEYDE_SMTP_PASSWORD"  # nosec B105 - name of an environment variable, not a secret
ENV_SENDGRID_KEY = "GLEYDE_SENDGRID_API_KEY"
ENV_TWILIO_SID = "GLEYDE_TWILIO_ACCOUNT_SID"
ENV_TWILIO_TOKEN = "GLEYDE_TWILIO_AUTH_TOKEN"  # nosec B105 - name of an environment variable, not a secret
# Set to 1 to force every alert transport into dry-run (tests, staging machines).
ENV_ALERTS_DRY_RUN = "GLEYDE_ALERTS_DRY_RUN"
SECRET_ENV_VARS = (ENV_VT_KEY, ENV_ANYRUN_KEY, ENV_QUARANTINE_KEY, ENV_SMTP_USER, ENV_SMTP_PASSWORD,
                   ENV_SENDGRID_KEY, ENV_TWILIO_SID, ENV_TWILIO_TOKEN)


# Kernel/pseudo filesystems: their "files" are views of kernel state. Some block
# forever when read (/proc/kmsg) or report absurd sizes (/proc/kcore).
VIRTUAL_FS_TYPES = (
    "proc", "sysfs", "devtmpfs", "devpts", "cgroup", "cgroup2", "debugfs", "tracefs",
    "securityfs", "pstore", "bpf", "configfs", "fusectl", "mqueue", "hugetlbfs", "autofs",
    "binfmt_misc", "efivarfs", "selinuxfs", "rpc_pipefs", "nsfs", "devfs", "fdescfs",
)


@dataclass
class ScannerConfig:
    # Shannon entropy (bits/byte, 0-8) above which a file counts as high-entropy.
    entropy_threshold: float = 7.2
    # Files smaller than this are not entropy-checked (too few bytes to be meaningful).
    entropy_min_size: int = 1024
    # Bytes sampled from the start of each file for entropy and pattern checks.
    sample_bytes: int = 1024 * 1024
    # An executable modified within this many days counts as "recently modified".
    recent_exec_days: int = 7
    # Files larger than this are skipped entirely: not read, not hashed (bytes).
    max_file_size: int = 512 * 1024 * 1024
    # Seconds allowed to read one file. A read that blocks or crawls past this is
    # abandoned and the file is reported as an error, so a scan can never hang.
    read_timeout: float = 30.0
    # Paths never entered (also any path below them).
    skip_paths: list[str] = field(default_factory=lambda: ["/proc", "/sys", "/dev"])
    # Mount points of these filesystem types are never entered (Linux, from /proc/mounts).
    skip_fs_types: list[str] = field(default_factory=lambda: list(VIRTUAL_FS_TYPES))
    # Optional path to an extra SHA-256 blocklist (one hash per line, # comments).
    blocklist_path: str = ""
    # Trusted hashes/paths (see README). Default: <data_dir>/allowlist.txt if it exists.
    allowlist_path: str = ""
    # Path fragments where an executable is suspicious (case-insensitive, / or \\).
    odd_locations: list[str] = field(default_factory=lambda: [
        "/tmp/", "/var/tmp/", "/dev/shm/", "/downloads/", "/appdata/local/temp/",  # nosec B108 - paths that are *flagged* as odd download locations; nothing is written there
        "/appdata/roaming/", "/windows/temp/", "/start menu/programs/startup/",
        "/users/public/", "/programdata/",
    ])
    # YARA (optional dependency). Local rules default to <data_dir>/rules.
    yara_enabled: bool = True
    yara_bundled_rules: bool = True
    yara_rules_dir: str = ""
    yara_timeout: int = 10
    # Worker processes for reading and YARA (-1 = auto: CPU count, max 4; 0 = in-process).
    workers: int = -1
    # YARA sees at most this many bytes of a file (memory-mapped in a worker process).
    yara_max_bytes: int = 512 * 1024 * 1024
    # Stop evaluating a file after this many rule matches.
    yara_max_matches: int = 64
    # Look inside zip/tar/gzip files (in memory only, never extracted to disk) and
    # Office documents (macro indicators). Archives larger than archive_max_bytes
    # are not opened. Zip-bomb limits: nesting depth, entries, decompressed bytes
    # per member and in total, and the compression ratio.
    archive_inspect: bool = True
    archive_max_bytes: int = 64 * 1024 * 1024
    archive_max_depth: int = 5      # levels of archives inside archives (capped at 8; limits below are shared)
    archive_max_entries: int = 1000
    archive_max_member: int = 16 * 1024 * 1024
    archive_max_total: int = 128 * 1024 * 1024
    archive_max_ratio: int = 100
    # Incremental cache: unchanged files (path, size, mtime, ctime, inode) are not
    # read again while the rules and config are unchanged.
    cache: bool = True
    # Directory names skipped during the walk.
    exclude_dirs: list[str] = field(default_factory=lambda: [".git", "__pycache__", "node_modules"])


@dataclass
class QuarantineConfig:
    # Files scoring at or above this are quarantined.
    threshold: int = 70
    # Quarantine automatically after `sentinel scan` (use --no-quarantine for a dry run).
    auto_quarantine: bool = True
    # Leave a harmless placeholder at the original path.
    placeholder: bool = True
    # Files larger than this are flagged but not quarantined (encryption is in-memory).
    max_file_size: int = 256 * 1024 * 1024


@dataclass
class CanaryConfig:
    # What kind of office this is: picks believable decoy names and contents (canary/profiles.py).
    # general | accounting | medical | dental | legal
    office_type: str = "general"
    # Explicit decoy file names. Empty (the default): the office type's names, spread over the folders.
    bait_files: list[str] = field(default_factory=list)
    # How many decoys go in each folder when they are spread over several.
    per_location: int = 3
    # Seconds between access-time polls (fallback for platforms without open events).
    poll_interval: float = 5.0
    # Identical events on the same file within this window are logged once.
    debounce_seconds: float = 1.0
    # Linux + root: "permission" (opener paused while identified, then always
    # allowed), "notify" (never pauses, may miss short-lived processes) or "off".
    fanotify: str = "permission"
    # Seconds between process-list snapshots used to resolve exited processes (0 = off).
    snapshot_interval: float = 1.0
    # Benign accessors whose events are stored as suppressed, not alerts. Bare names
    # only count when the executable is a trusted system binary; entries with a
    # path separator match the executable path exactly.
    ignore_processes: list[str] = field(default_factory=lambda: [
        # search indexers
        "tracker-miner-fs-3", "tracker-miner-fs", "tracker-extract-3", "tracker-extract",
        "baloo_file", "baloo_file_extractor", "updatedb", "updatedb.mlocate", "plocate",
        "mds", "mds_stores", "mdworker", "mdworker_shared",
        "SearchIndexer.exe", "SearchProtocolHost.exe", "SearchFilterHost.exe",
        # backup tools
        "backupd", "deja-dup", "duplicity", "timeshift",
    ])
    # The watcher records a heartbeat this often (seconds) ...
    heartbeat_interval: float = 30.0
    # ... and is reported as WATCHER DOWN when the last one is older than this.
    heartbeat_stale_after: float = 90.0


@dataclass
class IntelConfig:
    # "mock", "virustotal" or "anyrun". "auto" picks virustotal/anyrun if a key is set, else mock.
    provider: str = "auto"
    timeout: float = 20.0
    virustotal_url: str = "https://www.virustotal.com/api/v3"
    anyrun_url: str = "https://api.any.run/v1"
    # Rate limits / outages: retries after the first attempt, exponential backoff
    # (base * 2^n with jitter) capped at backoff_max seconds. A Retry-After longer
    # than backoff_max is reported instead of waited out.
    max_retries: int = 3
    backoff_base: float = 1.0
    backoff_max: float = 60.0


@dataclass
class RulesConfig:
    """Community YARA rulesets (``sentinel rules sync|fpcheck|promote``) and tier scoring."""

    # Sources synced by default (names from the lockfile). Sources whose licence is
    # unclear or restricts commercial use are only synced when listed here explicitly.
    sources: list[str] = field(default_factory=lambda: ["signature-base", "reversinglabs"])
    # Pins: default is the bundled sentinel/rules/sources.lock.json, overridden by
    # <data_dir>/rulesets/sources.lock.json after `sentinel rules sync --update`.
    lockfile: str = ""
    git_timeout: float = 600.0
    # Rule files inside a permissive source that carry their own restrictive
    # licence meta (e.g. CC BY-NC) are excluded unless this is true.
    allow_restricted_rule_files: bool = False
    # Use the promoted community ruleset (<data_dir>/rulesets/active) when scanning.
    use_active_ruleset: bool = True
    # Apply the shipped per-platform list of rules that matched files on real, clean operating systems
    # (sentinel/data/clean_system_disabled.json, built by CI). Off: those rules fire again, with the
    # false positives that list records.
    clean_system_list: bool = True
    # At promote time, split rules into file-type groups (PE, ELF, Mach-O, OLE, PDF,
    # zip, RTF) by the magic check in their condition; a file only runs the
    # type-independent rules plus its own type's group. Lossless; see ruleset/groups.py.
    prune_by_type: bool = True
    # ---- tiers and scoring (see README "Rule tiers") ----
    # HIGH-confidence matches: points, and whether one match may quarantine on its own.
    high_points: int = 80
    high_decisive: bool = True
    high_cap: int = 100
    # SUSPICIOUS matches add points but still need a second, different kind of signal.
    suspicious_points: int = 30
    suspicious_cap: int = 45
    # INFORMATIONAL matches always score 0. Override any rule's tier with a glob on
    # "<source>/<file>:<rule>", "<source>:<rule>" or "<rule>", e.g.
    #   [rules.tier_overrides]  "MAL_Emotet_*" = "high"   "signature-base:SUSP_*" = "informational"
    # Use "disabled" to switch a rule off entirely.
    tier_overrides: dict[str, str] = field(default_factory=dict)
    # ---- false-positive gate (clean corpus) ----
    # Known-benign roots. Empty = platform defaults (system binaries and libraries,
    # Python site-packages, node_modules if present) plus Sentinel's own source.
    corpus_paths: list[str] = field(default_factory=list)
    corpus_include_project: bool = True
    corpus_max_files_per_root: int = 3000
    corpus_max_file_size: int = 16 * 1024 * 1024
    # A rule is disabled when it matches MORE than this many clean files.
    fp_max_hits_system: int = 0
    fp_max_hits_other: int = 0
    # Promotion is refused if the corpus check saw fewer files than this.
    fp_min_corpus_files: int = 300
    # Scheduled updates (scheduler service): sync --update, fpcheck, promote every N hours. 0 = off.
    # A failure keeps the last good ruleset active and raises an alert.
    auto_update_hours: float = 0.0


@dataclass
class RealtimeConfig:
    """Real-time scanning: `sentinel watch-files` (and the optional second service)."""
    # Directories to watch (recursively). Also given on the command line.
    paths: list[str] = field(default_factory=list)
    # A file is scanned once no event has arrived for it for this many seconds and its
    # size and mtime stopped changing (downloads and copies finish first).
    settle_delay: float = 2.0
    # Files waiting to settle. Beyond this, events are dropped and the affected watched
    # directory is rescanned once things calm down (backpressure; the cache makes it cheap).
    max_pending: int = 10000
    # Files handed to the scanner at once.
    batch_size: int = 256
    # Quarantine automatically (also needs [quarantine] auto_quarantine = true).
    quarantine: bool = True
    # Store clean (score 0) results too. Off: only flagged files and errors are recorded.
    record_clean: bool = False
    # Linux: also use fanotify (needs root) for close-after-write events on the watched
    # mounts. "auto" = when available, "off" = watchdog/inotify only.
    fanotify: str = "auto"
    # Extra paths never scanned by the watcher (the data dir, vault, rules, logs, DB and
    # canary bait files are always ignored).
    ignore_paths: list[str] = field(default_factory=list)
    heartbeat_interval: float = 30.0
    heartbeat_stale_after: float = 90.0


@dataclass
class ScheduleConfig:
    """Scheduled scans (`sentinel schedule ...`, run by `sentinel schedule daemon`)."""
    # How often the daemon looks for due schedules (seconds).
    tick_seconds: float = 30.0
    # A run that starts more than this late (machine asleep/off, daemon stopped) is
    # recorded as "missed" and runs once on wake, never once per missed occurrence.
    missed_grace_seconds: float = 600.0
    # false: record missed runs but do not run them on wake (wait for the next occurrence).
    run_missed: bool = True
    # "quick" profile: files larger than this are skipped (bytes). Archives are not opened.
    quick_max_file_size: int = 64 * 1024 * 1024
    # The scheduler daemon is reported as DOWN when its heartbeat is older than this.
    heartbeat_stale_after: float = 180.0


SEVERITIES = ("critical", "high", "medium", "info")
CHANNELS = ("sms", "email", "digest")


@dataclass
class AlertsConfig:
    """Alerts (Phase 2B item 2). Delivery is dry-run unless a transport is chosen here
    AND its credentials are in the environment. Alerts carry paths and hashes, never
    file contents."""
    enabled: bool = True
    # Where each severity goes: "sms", "email", "digest" (the daily summary). Every alert
    # is also kept in the database and shown on the dashboard. [] = dashboard only.
    routes: dict[str, list[str]] = field(default_factory=lambda: {
        "critical": ["sms", "email"], "high": ["email"], "medium": ["digest"], "info": ["digest"]})
    # Override a source's default severity, e.g. {"yara_high" = "critical"}.
    severity_overrides: dict[str, str] = field(default_factory=dict)
    # Identical alerts (same source and subject) within this window collapse into one with a count.
    dedup_window_minutes: float = 60.0
    # Conditions that stay true (watcher down, key missing) are re-alerted this often.
    reminder_hours: float = 24.0
    # More than this many new alerts from one source in one check become one grouped alert.
    group_threshold: int = 5
    # Messages per channel per hour. Beyond that, alerts go to the next digest instead (not lost).
    rate_limit_per_hour: dict[str, int] = field(default_factory=lambda: {"sms": 5, "email": 20})
    # Critical alerts bypass that cap and have their own, higher one. Over it they also go to the
    # digest. Whenever alerts were held back, one "N more alerts suppressed" message per channel
    # per hour says how many.
    critical_rate_limit_per_hour: dict[str, int] = field(default_factory=lambda: {"sms": 20, "email": 60})
    # Daily digest (local time) and the channels it is sent to.
    digest_time: str = "08:00"
    digest_channels: list[str] = field(default_factory=lambda: ["email"])
    # Seconds between alert checks in the long-running processes (scheduler, watchers).
    check_interval: float = 30.0
    # ---- email: "dry-run" (write to <data_dir>/alerts/outbox.jsonl), "smtp" or "sendgrid" ----
    email_transport: str = "dry-run"
    email_from: str = ""
    email_to: list[str] = field(default_factory=list)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_security: str = "starttls"  # starttls | ssl  (plain text is refused)
    # Extra CA certificate (PEM) to trust for the SMTP server, on top of the system store: for a relay
    # with a private or self-signed certificate. Verification is never switched off.
    smtp_ca_file: str = ""
    sendgrid_url: str = "https://api.sendgrid.com/v3/mail/send"
    # ---- SMS: "dry-run" or "twilio" ----
    sms_transport: str = "dry-run"
    sms_from: str = ""
    sms_to: list[str] = field(default_factory=list)
    twilio_url: str = "https://api.twilio.com/2010-04-01"
    timeout: float = 15.0
    # A message that has failed this many delivery attempts and is still being retried shows as a red
    # banner on the dashboard and a FAIL in `sentinel doctor` (it is retried 4 times in all).
    retry_warn_attempts: int = 2


@dataclass
class ReportsConfig:
    """Monthly reports (Phase 2B item 3): written locally by the scheduler on the 1st."""
    monthly: bool = True
    formats: list[str] = field(default_factory=lambda: ["html", "pdf"])
    # Client-facing monthly security report (`sentinel report generate`).
    brand_name: str = "Gleyde Technologies"
    logo: str = ""  # path to a PNG or JPEG (<= 512 KB); empty: text wordmark
    # Email last month's PDF on the 1st (scheduler daemon), through the alert email transport.
    email_monthly: bool = False
    email_to: list[str] = field(default_factory=list)  # empty: [alerts] email_to
    # Watcher uptime below this (percent) makes the report say "Needs attention".
    uptime_target: float = 95.0


@dataclass
class ProofConfig:
    """Proof Report (docs/sentinel/PROOF-REPORT.md). ``machine_label`` is what the shareable report calls this
    machine (never the computer's own name, which is often a person's). ``monitored_days``: "every day", or
    "weekdays" for offices whose PCs are off at weekends. ``independent_review``: leave empty until an outside
    review is done; then e.g. "Example Security Ltd, 2027-03" (printed as stated by the operator)."""

    machine_label: str = ""
    monitored_days: str = "every day"
    independent_review: str = ""


@dataclass
class ClientConfig:
    """Who this install protects (Phase 2B-2 item 3). Shown on alerts, reports, the dashboard
    and `sentinel status --json`. No secrets here: contact details and labels only."""
    name: str = ""  # e.g. "Acme Dental"; empty: the host name is used
    machines: list[str] = field(default_factory=list)  # labels of the machines covered (informational)
    contacts: list[str] = field(default_factory=list)  # e.g. "Jane Doe <jane@acme.example>, +15551230000"
    plan: str = ""  # plan tier label, e.g. "Essentials", "Business", "Pro" (a label: changes nothing)
    # Alert routing for this client. Empty: [alerts] values apply.
    email_to: list[str] = field(default_factory=list)
    sms_to: list[str] = field(default_factory=list)
    routes: dict[str, list[str]] = field(default_factory=dict)  # severity -> channels, per severity


DKIM_SELECTORS = ["default", "google", "selector1", "selector2", "k1", "k2", "k3", "s1", "s2", "dkim", "mail",
                  "smtp", "mx", "email", "zoho", "zmail", "mandrill", "mxvault", "everlytickey1", "fm1", "fm2", "fm3",
                  "protonmail", "protonmail2", "protonmail3", "sig1", "pm", "mailjet", "sendgrid", "s1024", "dk"]


@dataclass
class WebConfig:
    """Website and email-domain monitor (Phase 3A item 4). Read-only public checks of the
    domains added with `sentinel web add`: HTTP status and time, HTTPS redirect, certificate
    expiry, security headers, SPF / DKIM / DMARC. Nothing else is ever sent to a site."""
    enabled: bool = True
    interval_minutes: float = 15.0  # uptime, response time, headers
    deep_interval_hours: float = 6.0  # certificate and DNS (SPF, DKIM, DMARC)
    timeout: float = 10.0  # seconds per request / connection / DNS query
    down_after: int = 2  # consecutive failed checks before a "website down" alert
    cert_warn_days: list[int] = field(default_factory=lambda: [30, 14, 7])
    dkim_selectors: list[str] = field(default_factory=lambda: list(DKIM_SELECTORS))
    # DNS servers for TXT lookups. Empty: the system's (/etc/resolv.conf), else 1.1.1.1 and 8.8.8.8.
    dns_servers: list[str] = field(default_factory=list)


@dataclass
class FleetConfig:
    """Signed status check-ins to a fleet server (Phase 3B item 4). OFF by default.

    Sends `status --json` data plus the doctor summary: states, counts, versions, timestamps.
    Never file names, paths or contents. Signed with HMAC-SHA256 using the per-client secret in
    $GLEYDE_FLEET_SECRET (never the config file). The URL must be https:// unless it is loopback."""
    enabled: bool = False
    url: str = ""  # e.g. https://fleet.example.com/api/checkin
    client_id: str = ""  # [a-z0-9-], at most 40; empty: made from [client] name
    interval_minutes: float = 15.0
    timeout: float = 10.0
    # Extra CA certificate (PEM) to trust for the fleet server, on top of the system store (a private CA).
    ca_file: str = ""


@dataclass
class FleetServerConfig:
    """`sentinel fleet-server`: receives check-ins and shows the Fleet page (Phase 3B item 4).

    Listens on 127.0.0.1 by default (put a TLS reverse proxy in front and list its public name in
    allowed_hosts). Any other address needs tls_certfile and tls_keyfile. Per-client secrets come
    from $GLEYDE_FLEET_SECRET_<CLIENT_ID> (upper case, - as _)."""
    host: str = "127.0.0.1"
    port: int = 8790
    allowed_hosts: list[str] = field(default_factory=list)  # extra Host header names (the proxy's name)
    tls_certfile: str = ""
    tls_keyfile: str = ""
    stale_minutes: float = 45.0  # no check-in for this long: the machine turns red and an alert is raised
    max_skew_seconds: int = 300  # check-in timestamps further from the server clock are refused
    max_body_bytes: int = 16384
    session_hours: float = 8.0


@dataclass
class RetentionConfig:
    """How long Sentinel keeps its own records (Phase 3C). The scheduler service purges once a day;
    ``sentinel purge`` does it now. 0 = keep forever. Quarantine records are never purged while the
    file is still in the vault, and the audit log is never purged (each purge is an audit entry)."""
    enabled: bool = True
    scan_history_days: int = 365      # scans and their per-file results
    alerts_days: int = 365            # acknowledged and info alerts, and their delivery records
    canary_events_days: int = 365
    schedule_runs_days: int = 365
    uptime_days: int = 400            # heartbeats behind the uptime figures in monthly reports
    web_checks_days: int = 180
    reports_days: int = 730           # report files in data_dir/reports (and intel lookup reports)


@dataclass
class UpdateConfig:
    """Signed update manifests (Phase 3C). ``sentinel update check`` only reports; nothing installs itself.
    ``install_dir`` is the standalone bundle's folder (releases/ and the current pointer live there); empty =
    ``update apply`` is refused (pip installs update with pip)."""
    manifest_url: str = ""
    install_dir: str = ""
    max_download_mb: int = 400


@dataclass
class ResponseConfig:
    """Automatic response when a decoy trips (Phase 3). OFF unless ``enabled``; dry-run by default.

    Levels (each includes the ones before): 1 alert only; 2 also copy the recently changed files to a
    snapshot; 3 also stop the program that touched the decoy, when it was identified exactly;
    4 also cut this computer off the network (``sentinel response restore-network`` undoes it).

    Nothing beyond the alert ever happens on one weak signal: a decoy has to be changed, renamed or
    deleted (not just read) AND a second signal must agree within ``window_seconds``: at least
    ``mass_change_files`` files changed in the watched folders, or a second decoy tripped."""
    enabled: bool = False
    level: int = 1
    # Log what WOULD have been done, do nothing. Turn off only after a trial period.
    dry_run: bool = True
    window_seconds: float = 60.0
    mass_change_files: int = 25
    min_decoys: int = 2
    # No new automatic action for this long after one (the incident is still logged and alerted).
    cooldown_minutes: float = 30.0
    # Extra folders to count file changes in (the protected folders and the decoy folders always count).
    watch_paths: list[str] = field(default_factory=list)
    # Never stop these programs, whatever happens (bare names, case-insensitive), on top of the built-in
    # list of operating-system processes.
    never_kill: list[str] = field(default_factory=list)
    # Level 2 snapshot limits.
    snapshot_max_files: int = 500
    snapshot_max_mb: int = 500


@dataclass
class AuditConfig:
    """Off-machine copies of the audit chain head (Phase 3D). Fleet check-ins already carry it to the fleet
    server; ``anchor_to`` additionally emails it (``sentinel audit anchor``, and weekly from the scheduler
    service). Keep those emails: a log rewritten later no longer matches them (``audit verify --anchor``)."""
    anchor_to: list[str] = field(default_factory=list)
    anchor_interval_days: float = 7.0


@dataclass
class DashboardConfig:
    # Always 127.0.0.1: the dashboard is never exposed on a network interface.
    host: str = "127.0.0.1"
    port: int = 8765
    # Login sessions expire after this many hours.
    session_hours: float = 8.0


@dataclass
class Config:
    # All local state lives here: SQLite DB, quarantine vault, key, logs, reports.
    data_dir: Path = field(default_factory=lambda: Path(".sentinel"))
    scanner: ScannerConfig = field(default_factory=ScannerConfig)
    quarantine: QuarantineConfig = field(default_factory=QuarantineConfig)
    canary: CanaryConfig = field(default_factory=CanaryConfig)
    intel: IntelConfig = field(default_factory=IntelConfig)
    dashboard: DashboardConfig = field(default_factory=DashboardConfig)
    rules: RulesConfig = field(default_factory=RulesConfig)
    realtime: RealtimeConfig = field(default_factory=RealtimeConfig)
    schedule: ScheduleConfig = field(default_factory=ScheduleConfig)
    alerts: AlertsConfig = field(default_factory=AlertsConfig)
    reports: ReportsConfig = field(default_factory=ReportsConfig)
    client: ClientConfig = field(default_factory=ClientConfig)
    proof: ProofConfig = field(default_factory=ProofConfig)
    web: WebConfig = field(default_factory=WebConfig)
    fleet: FleetConfig = field(default_factory=FleetConfig)
    fleet_server: FleetServerConfig = field(default_factory=FleetServerConfig)
    retention: RetentionConfig = field(default_factory=RetentionConfig)
    update: UpdateConfig = field(default_factory=UpdateConfig)
    audit: AuditConfig = field(default_factory=AuditConfig)
    response: ResponseConfig = field(default_factory=ResponseConfig)
    # The file this config was loaded from (None when running on defaults).
    source_path: Path | None = None

    # ---- derived paths -------------------------------------------------
    @property
    def db_path(self) -> Path:
        return self.data_dir / "sentinel.db"

    @property
    def quarantine_dir(self) -> Path:
        return self.data_dir / "quarantine"

    @property
    def allowlist_path(self) -> Path:
        return Path(self.scanner.allowlist_path) if self.scanner.allowlist_path else self.data_dir / "allowlist.txt"

    @property
    def rules_dir(self) -> Path:
        return Path(self.scanner.yara_rules_dir) if self.scanner.yara_rules_dir else self.data_dir / "rules"

    @property
    def rulesets_dir(self) -> Path:
        """Community rulesets: staging/, active/, broken/, cache/ (see sentinel.ruleset)."""
        return self.data_dir / "rulesets"

    @property
    def reports_dir(self) -> Path:
        return self.data_dir / "reports"

    @property
    def canary_log_path(self) -> Path:
        return self.data_dir / "canary_events.jsonl"

    # ---- secrets (env only) -------------------------------------------
    @property
    def virustotal_api_key(self) -> str | None:
        return os.environ.get(ENV_VT_KEY) or None

    @property
    def anyrun_api_key(self) -> str | None:
        return os.environ.get(ENV_ANYRUN_KEY) or None

    def ensure_dirs(self) -> None:
        for d in (self.data_dir, self.quarantine_dir, self.reports_dir):
            d.mkdir(parents=True, exist_ok=True)
        for d in (self.data_dir, self.quarantine_dir):
            try:
                os.chmod(d, 0o700)
            except OSError:
                pass


_SECTIONS = {
    "retention": RetentionConfig,
    "update": UpdateConfig,
    "web": WebConfig,
    "fleet": FleetConfig,
    "fleet_server": FleetServerConfig,
    "scanner": ScannerConfig,
    "quarantine": QuarantineConfig,
    "canary": CanaryConfig,
    "response": ResponseConfig,
    "intel": IntelConfig,
    "dashboard": DashboardConfig,
    "rules": RulesConfig,
    "realtime": RealtimeConfig,
    "schedule": ScheduleConfig,
    "alerts": AlertsConfig,
    "reports": ReportsConfig,
    "client": ClientConfig,
    "proof": ProofConfig,
}

_FORBIDDEN_KEYS = {"api_key", "virustotal_api_key", "anyrun_api_key", "key", "secret"}
_SECRET_WORDS = ("password", "passwd", "token", "secret", "api_key", "apikey", "account_sid", "credential")


def _apply(obj: Any, values: dict[str, Any], section: str) -> None:
    known = {f.name for f in fields(obj)}
    for k, v in values.items():
        if k in _FORBIDDEN_KEYS or any(w in k.lower() for w in _SECRET_WORDS):
            raise ValueError(
                f"[{section}] {k}: secrets must come from environment variables, not the config file"
            )
        if k not in known:
            raise ValueError(f"unknown config key [{section}] {k}")
        hint = get_type_hints(type(obj))[k]
        if not _type_ok(v, hint):
            raise ValueError(f"[{section}] {k}: expected {_type_name(hint)}, got {type(v).__name__}")
        setattr(obj, k, v)


def _type_ok(v: Any, hint: Any) -> bool:
    """TOML values against the field's annotation (bool, int, float, str, list[...], dict[str, ...])."""
    origin, args = get_origin(hint), get_args(hint)
    if hint is bool:
        return isinstance(v, bool)
    if hint is int:
        return isinstance(v, int) and not isinstance(v, bool)
    if hint is float:
        return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
    if hint is str:
        return isinstance(v, str)
    if origin is list:
        return isinstance(v, list) and all(_type_ok(x, args[0]) for x in v)
    if origin is dict:
        return isinstance(v, dict) and all(isinstance(a, str) and _type_ok(b, args[1]) for a, b in v.items())
    return True


def _type_name(hint: Any) -> str:
    return getattr(hint, "__name__", None) if get_origin(hint) is None else str(hint)


def _check_fleet(cfg: "Config") -> None:
    f, fs = cfg.fleet, cfg.fleet_server
    if f.client_id and not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,39}", f.client_id):
        raise ValueError("[fleet] client_id: lower-case letters, digits and -, at most 40")
    if f.interval_minutes < 1 or not (1 <= f.timeout <= 60):
        raise ValueError("[fleet] interval_minutes >= 1, timeout 1-60 s")
    if f.enabled:
        from sentinel.fleet import url_problem

        problem = url_problem(f.url)
        if problem:
            raise ValueError(f"[fleet] url: {problem}")
    if fs.stale_minutes < 5 or not (30 <= fs.max_skew_seconds <= 3600) or not (1024 <= fs.max_body_bytes <= 1 << 20):
        raise ValueError("[fleet_server] stale_minutes >= 5, max_skew_seconds 30-3600, max_body_bytes 1 KiB-1 MiB")
    if fs.host not in ("127.0.0.1", "::1") and not (fs.tls_certfile and fs.tls_keyfile):
        raise ValueError("[fleet_server] host: listening beyond loopback needs tls_certfile and tls_keyfile "
                         "(or keep 127.0.0.1 behind a TLS reverse proxy)")
    for h in fs.allowed_hosts:
        if not re.fullmatch(r"[a-z0-9.-]{1,253}", str(h)):
            raise ValueError("[fleet_server] allowed_hosts: host names only (no scheme, port or path)")


def _check_response(r: ResponseConfig) -> None:
    def whole(v: object, lo: int, hi: int) -> bool:
        return isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi

    if not whole(r.level, 1, 4):
        raise ValueError("[response] level must be 1 (alert only), 2 (+snapshot), 3 (+stop program) or 4 (+isolate)")
    if not isinstance(r.window_seconds, (int, float)) or not 10 <= r.window_seconds <= 600:
        raise ValueError("[response] window_seconds must be between 10 and 600")
    if not whole(r.mass_change_files, 5, 100000):
        raise ValueError("[response] mass_change_files must be a whole number of at least 5")
    if not whole(r.min_decoys, 2, 50):
        raise ValueError("[response] min_decoys must be a whole number of at least 2")
    if not isinstance(r.cooldown_minutes, (int, float)) or not 1 <= r.cooldown_minutes <= 1440:
        raise ValueError("[response] cooldown_minutes must be between 1 and 1440")
    if not whole(r.snapshot_max_files, 1, 100000) or not whole(r.snapshot_max_mb, 1, 100000):
        raise ValueError("[response] snapshot limits must be positive whole numbers")


def _check_canary(c: CanaryConfig) -> None:
    from sentinel.canary.profiles import OFFICE_TYPES

    if c.office_type not in OFFICE_TYPES:
        raise ValueError(f"[canary] office_type must be one of: {', '.join(OFFICE_TYPES)}")
    if isinstance(c.per_location, bool) or not isinstance(c.per_location, int) or not 1 <= c.per_location <= 5:
        raise ValueError("[canary] per_location must be a whole number from 1 to 5")
    for n in c.bait_files:
        if not isinstance(n, str) or not n or any(ch in n for ch in '/\\\x00') or n in (".", ".."):
            raise ValueError(f"[canary] bait_files: {n!r} is not a plain file name")


def _check_client(c: ClientConfig) -> None:
    for sev, chans in c.routes.items():
        if sev not in SEVERITIES:
            raise ValueError(f"[client.routes] unknown severity {sev!r}: use {', '.join(SEVERITIES)}")
        if not isinstance(chans, list) or any(ch not in CHANNELS for ch in chans):
            raise ValueError(f"[client.routes] {sev}: channels must be a list of {', '.join(CHANNELS)}")
    if any("@" not in t for t in c.email_to):
        raise ValueError("[client] email_to: email addresses")
    if any(not re.fullmatch(r"\+?[0-9 ()-]{6,20}", t) for t in c.sms_to):
        raise ValueError("[client] sms_to: phone numbers, e.g. +15551230000")
    for name in ("name", "plan"):
        v = getattr(c, name)
        if not isinstance(v, str) or len(v) > 80 or any(ord(ch) < 32 for ch in v):
            raise ValueError(f"[client] {name}: one line of text, at most 80 characters")


# ---- effective alert routing (the client profile overrides [alerts]) ---------------------------
def alert_routes(cfg: Config) -> dict[str, list[str]]:
    return {**cfg.alerts.routes, **cfg.client.routes}


def alert_recipients(cfg: Config, channel: str) -> list[str]:
    if channel == "sms":
        return list(cfg.client.sms_to or cfg.alerts.sms_to)
    return list(cfg.client.email_to or cfg.alerts.email_to)


def client_label(cfg: Config) -> str:
    """'Gleyde Sentinel' or 'Gleyde Sentinel · Acme Dental' for message subjects."""
    return "Gleyde Sentinel" + (f" \u00b7 {cfg.client.name}" if cfg.client.name else "")


def _check_alerts(a: AlertsConfig) -> None:
    for sev, chans in a.routes.items():
        if sev not in SEVERITIES:
            raise ValueError(f"[alerts.routes] unknown severity {sev!r}: use {', '.join(SEVERITIES)}")
        if not isinstance(chans, list) or any(c not in CHANNELS for c in chans):
            raise ValueError(f"[alerts.routes] {sev}: channels must be a list of {', '.join(CHANNELS)}")
    for src, sev in a.severity_overrides.items():
        if sev not in SEVERITIES:
            raise ValueError(f"[alerts.severity_overrides] {src}: unknown severity {sev!r}")
    for name in ("rate_limit_per_hour", "critical_rate_limit_per_hour"):
        for ch, n in getattr(a, name).items():
            if ch not in ("sms", "email") or not isinstance(n, int) or n < 1:
                raise ValueError(f"[alerts.{name}] {ch}: channels sms/email, a whole number >= 1")
    if any(c not in ("sms", "email") for c in a.digest_channels):
        raise ValueError("[alerts] digest_channels: use sms and/or email")
    if a.email_transport not in ("dry-run", "smtp", "sendgrid"):
        raise ValueError("[alerts] email_transport must be dry-run, smtp or sendgrid")
    if a.sms_transport not in ("dry-run", "twilio"):
        raise ValueError("[alerts] sms_transport must be dry-run or twilio")
    if a.smtp_security not in ("starttls", "ssl"):
        raise ValueError("[alerts] smtp_security must be starttls or ssl (plain-text SMTP is not supported)")
    for url in (a.sendgrid_url, a.twilio_url):
        if not url.startswith("https://"):
            raise ValueError(f"[alerts] {url}: alert APIs must use https://")
    if not isinstance(a.retry_warn_attempts, int) or not 1 <= a.retry_warn_attempts <= 4:
        raise ValueError("[alerts] retry_warn_attempts must be a whole number from 1 to 4")
    h, _, m = a.digest_time.partition(":")
    if not (h.isdigit() and m.isdigit() and int(h) < 24 and int(m) < 60):
        raise ValueError("[alerts] digest_time must be HH:MM")


def load_config(path: str | Path | None = None) -> Config:
    """Load config from ``path``, $GLEYDE_SENTINEL_CONFIG, or ./sentinel.toml; defaults otherwise."""
    cfg = Config()
    candidate: Path | None = None
    if path:
        candidate = Path(path)
        if not candidate.is_file():
            raise FileNotFoundError(f"config file not found: {candidate}")
    elif os.environ.get(CONFIG_ENV):
        candidate = Path(os.environ[CONFIG_ENV])
    else:
        for name in DEFAULT_CONFIG_NAMES:
            if Path(name).is_file():
                candidate = Path(name)
                break
    if candidate is None:
        return cfg

    with open(candidate, "rb") as fh:
        raw = tomllib.load(fh)
    cfg.source_path = candidate.resolve()
    base = candidate.resolve().parent
    for key, value in raw.items():
        if key == "data_dir":
            p = Path(value).expanduser()
            cfg.data_dir = p if p.is_absolute() else base / p
        elif key in _SECTIONS and isinstance(value, dict):
            sub = getattr(cfg, key)
            if not (is_dataclass(sub)):  # an invariant: kept under python -O, unlike assert
                raise RuntimeError("internal invariant failed: is_dataclass(sub)")
            _apply(sub, value, key)
        else:
            raise ValueError(f"unknown config key: {key}")
    _check_alerts(cfg.alerts)
    _check_client(cfg.client)
    _check_canary(cfg.canary)
    _check_response(cfg.response)
    if cfg.proof.monitored_days not in ("every day", "weekdays"):
        raise ValueError('[proof] monitored_days: "every day" or "weekdays"')
    if len(cfg.proof.machine_label) > 60 or len(cfg.proof.independent_review) > 120:
        raise ValueError("[proof] machine_label (60) or independent_review (120) is too long")
    if any(f not in ("html", "pdf") for f in cfg.reports.formats):
        raise ValueError("[reports] formats: use html and/or pdf")
    if not (0 < cfg.reports.uptime_target <= 100):
        raise ValueError("[reports] uptime_target: a percentage between 0 and 100")
    if any("@" not in t for t in cfg.reports.email_to):
        raise ValueError("[reports] email_to: email addresses")
    w = cfg.web
    if w.interval_minutes < 1 or w.deep_interval_hours <= 0 or not (1 <= w.timeout <= 60) or w.down_after < 1:
        raise ValueError("[web] interval_minutes >= 1, deep_interval_hours > 0, timeout 1-60 s, down_after >= 1")
    if any(not isinstance(d, int) or d < 1 for d in w.cert_warn_days):
        raise ValueError("[web] cert_warn_days: whole numbers of days, e.g. [30, 14, 7]")
    import ipaddress as _ip
    for srv in w.dns_servers:
        _ip.ip_address(srv)  # ValueError if not an IP address
    _check_fleet(cfg)
    if cfg.dashboard.host != "127.0.0.1":
        raise ValueError("[dashboard] host must be 127.0.0.1: the dashboard only listens on loopback")
    for attr in ("blocklist_path", "allowlist_path", "yara_rules_dir"):
        value = getattr(cfg.scanner, attr)
        if value:
            bp = Path(value).expanduser()
            setattr(cfg.scanner, attr, str(bp if bp.is_absolute() else base / bp))
    return cfg
