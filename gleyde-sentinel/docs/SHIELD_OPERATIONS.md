# Gleyde Shield: operations with Gleyde Sentinel

For the Gleyde operator who sets up and runs Sentinel on a client's machines. Covers
onboarding, the three background services, alerts, the monthly report, daily checks and
what to do for each alert. The last section says which Shield page promises Sentinel
actually delivers.

Sentinel is an **endpoint file scanner** on each machine. It is not a website monitor.

---

## 1. Onboarding a client machine

**Since Phase 3B the short path is:** the standalone installer plus the setup wizard
([INSTALL.md](INSTALL.md)), then `sentinel doctor` until every line is PASS. Optionally, fleet
check-ins to your fleet server ([FLEET.md](FLEET.md)). The manual steps below still work.

Per machine (each machine runs its own Sentinel and has its own database):

```bash
pip install "gleyde-sentinel[yara,pdf]"     # pdf: branded PDFs (needs Pango; see README)
cp sentinel.example.toml /etc/gleyde/sentinel.toml   # or next to the user's data
export GLEYDE_SENTINEL_CONFIG=/etc/gleyde/sentinel.toml
```

In the config:

```toml
data_dir = "/var/lib/gleyde-sentinel"

[client]
name = "Acme Dental"
machines = ["front-desk-pc"]          # labels, for the report header
contacts = ["Jane Doe <jane@acme.example>", "+15551230000"]
plan = "Business"                     # label only
email_to = ["it@acme.example"]        # who gets alerts
sms_to = ["+15551230000"]

[realtime]
paths = ["/home/reception/Downloads", "/srv/share"]

[reports]
email_monthly = true                  # email last month's PDF on the 1st
```

Then:

```bash
sentinel key generate --store             # or set GLEYDE_QUARANTINE_KEY for the services
sentinel canary deploy /srv/share         # bait files
sentinel schedule add nightly /home --daily 02:30 --profile quick
sentinel schedule add weekly / --weekly sun@03:00 --profile full
sentinel service install                  # canary watcher
sentinel service install --file-watcher   # real-time scanning of [realtime] paths
sentinel service install --scheduler      # scheduled scans, alerts, monthly report
sentinel rules fpcheck --starter          # switch off starter rules that hit this machine's clean files
sentinel dashboard --set-password         # dashboard login (127.0.0.1 only)
sentinel alerts test                      # check delivery end to end
sentinel status                           # everything UP?
```

**Back up the quarantine key** off the machine (password manager). Without it the vault
cannot be restored.

## 2. Credentials

Install them for the services with `sentinel alerts install-credentials` (run as root /
Administrator). It reads the values from the environment of that one command and writes them
to a `credentials.env` file next to the service key, readable by root / Administrators only.
The services load it at start; a variable already set in their environment wins.

Do **not** put them in `setx /M`, `launchctl setenv`, or a systemd `Environment=` line: those
are readable by every local user or end up in world-readable unit files. Never in the TOML
file: a secret-looking key there is refused at load. The quarantine key goes through
`sentinel key install-service` the same way.

| Variable | For |
|---|---|
| `GLEYDE_SMTP_USER`, `GLEYDE_SMTP_PASSWORD` | SMTP email |
| `GLEYDE_SENDGRID_API_KEY` | SendGrid email |
| `GLEYDE_TWILIO_ACCOUNT_SID`, `GLEYDE_TWILIO_AUTH_TOKEN` | SMS |
| `GLEYDE_QUARANTINE_KEY` | vault key where there is no OS keychain |
| `GLEYDE_ALERTS_DRY_RUN=1` | force dry-run (nothing is sent) |

Every error, log line, database row, report and dashboard page is passed through the
redactor (the values above in plain, URL-encoded and basic-auth form, plus `password=`,
`token=`, `Authorization:` and `user:pass@` shapes). A decoy-file event keeps the
intruding process's command line for attribution, redacted the same way.

Until email/SMS are configured, alerts go to `<data_dir>/alerts/outbox.jsonl` (dry-run)
and the monthly report says so.

## 3. Daily and weekly checks

```bash
sentinel status --json | jq '.ok, .problems'      # from your monitoring
```

`ok: false` lists the problems: a watcher or the scheduler down, quarantine blocked.
Exit code 4 when a watcher is down. Also look at `open_alerts.count` and
`overdue_schedules`.

Dashboard (on the machine, `sentinel dashboard`, then http://127.0.0.1:8765):
**Alerts** (delivery status, suppressed counts, Send test alert), **Schedules** (next and
last runs, MISSED, monthly report state), **Reports** (download saved reports).

## 4. Alerts

| Alert | Severity | Default route | What to do |
|---|---|---|---|
| Canary (decoy file) opened/changed | critical | SMS + email | Treat as a possible intrusion. Check the process, user and machine in the alert / Canary page. Disconnect the machine from the share if it is unexplained. |
| File quarantined | high | email | Look at the file on the Quarantine page. It is encrypted and harmless where it is. Restore only if you are sure (`sentinel quarantine restore ID`). |
| HIGH-tier YARA hit, not quarantined | high | email | Decide: quarantine, or allowlist the hash. |
| Watcher / file watcher / scheduler DOWN | high | email | `sentinel service status`; restart the service. Repeats every `reminder_hours` while down; an info "back up" when it recovers. |
| Scheduled scan failed | high | email | Target missing or unreadable: fix the path or permissions. |
| Quarantine blocked (key missing) | high | email | Set `GLEYDE_QUARANTINE_KEY` for the service or restore the keychain entry, then restart the watcher. |
| Scheduled scan partial / missed | medium | digest | Partial: some files unreadable. Missed: machine was off or the scheduler stopped. |
| Ruleset sync failed | medium | digest | Network or upstream problem; the old rules stay active. |
| Monthly report could not be emailed | medium | digest | `sentinel alerts test`; the PDF is still in `<data_dir>/reports/`. |
| Recovered, report ready, scan skipped, test | info | digest | Nothing. |

**Rate limits** (per channel per hour): normal alerts sms 5 / email 20; critical alerts
have their own cap, sms 20 / email 60, and do not use up the normal one. Over a cap the
alert goes to the daily digest, and one "N more alerts suppressed" message per channel
per hour says how many. Nothing is dropped: every alert is on the dashboard.

Routing per client: `[client.routes]` overrides `[alerts.routes]` per severity;
`[client] email_to / sms_to` override the `[alerts]` recipients.

### Proving real delivery

Until a real test message has been sent **and** someone confirmed it arrived, `sentinel doctor` shows a
WARN per real channel. Do this at onboarding and after any change to recipients, sender or server
(full checklist: `docs/sentinel/FIRST-REAL-SEND.md` at the repository root):

```
sentinel alerts test-send            # or --channel email / --channel sms; prints the provider's reply
sentinel alerts confirm GS-XXXXXX    # the code from the message that arrived
```

If real alerts start failing, the dashboard shows a red "ALERTS NOT GETTING THROUGH" banner, `sentinel
status` reports it as a problem and `sentinel doctor` shows FAIL once a message has failed
`[alerts] retry_warn_attempts` times (default 2) or was given up on with no later success.

### Automatic response (off by default)

`[response]` can make Sentinel act when a decoy is changed **and** many other files change, or
several decoys change, within a minute. The levels are: 1 alert only; 2 also snapshot the changed
files; 3 also stop the program; 4 also cut the computer off the network. It starts in dry-run mode.
Leave dry run on for a few weeks, check `sentinel response status` for anything it *would* have
done, and only then set `dry_run = false`. If a machine was isolated, run
`sentinel response restore-network` once it is safe. Full details and limits are in
`docs/sentinel/RESPONSE.md` at the repository root.

## 5. Monthly report

- Written by the scheduler service on the 1st (or the first time it runs after) for the
  previous month: `<data_dir>/reports/security-YYYY-MM-<client>.pdf/.html`.
- Emailed as a PDF attachment if `[reports] email_monthly = true`, to `[reports] email_to`,
  else `[client] email_to`, else `[alerts] email_to`. Failed sends retry every 6 hours,
  3 times, then raise a medium alert.
- `sentinel report schedule` shows on/off, recipients, next run, last result.
  `sentinel report schedule --run-now --month 2026-11 --force` redoes a month.
- By hand: `sentinel report generate --month 2026-11 [--client "Acme Dental"]`.
- **Previews for sales**: `sentinel report generate --month 2026-11 --sample` writes
  `sample-security-2026-11.pdf`, made-up numbers, watermarked SAMPLE DATA on every page.
  Never send a sample as a real report.
- Status *Needs attention* lists the reasons. Read them before the review call.
- **Here's what to fix** is a ranked list for the office manager: *Fix today*, *Fix this month*,
  *When you can*. Each item says what is wrong, why it matters and what to do, in plain words.
  The grey "For IT" line under it is for you. The old technical list is still at the end, under
  "Technical actions (for your IT contact)".
- **Supporting records** lists what Sentinel kept this month: dashboard sign-ins, user changes,
  decoy access, alerts and delivery, real-delivery proof, response incidents, Sentinel's own
  backups, audit-log entries and integrity, settings changes, scans and quarantine. It is labelled
  as supporting records for a HIPAA-style risk assessment. **Never present it as proof of HIPAA
  compliance.** It covers one computer and only what Sentinel does, and it does not cover the
  office's own backups.
- **Uptime** comes from heartbeats recorded from this version on. Months before the upgrade
  say "no data". A component that is not used (e.g. no file watcher configured) says "no data".

## 6. Upgrades and moves

- The database migrates itself on open. Stop the three services, upgrade, start them.
- Moving a machine: copy `data_dir` and the quarantine key. Uptime history moves with the
  database.

## 7. Shield page promises vs what Sentinel does

Status as of Phase 3D (release candidate). Neither 3C nor 3D turned a row below from "Not real" to real. 3C added trust and upkeep around them: a tamper-evident
audit log, per-user dashboard accounts with two-factor login, encrypted backups, data retention, a
client data-handling page (docs/DATA_HANDLING.md: no compliance claims), and signed-update and code-signing
plumbing that is not live yet, because no keys or certificates exist. Phase 3B status follows. Since 3A: guided setup and installers, `sentinel doctor`, script
behaviour detection, and an optional fleet view. None of these turned a "Not real" row below into a
real one. They make the real rows easier to deliver and to check. The fleet view lets you see machines
that stopped reporting without visiting them. It is basic, and has not been tested over the real
internet (see FLEET.md).

| Shield page promise | Status | Notes |
|---|---|---|
| Monthly security report (Essentials): "your grade, what changed, and what we recommend" | **Mostly real** | Branded PDF + HTML, emailed on the 1st, with what changed (vs last month), a Websites section and recommendations from real findings. No letter grade: Protected / Needs attention. |
| Instant email alerts (Essentials) | **Built, not proven with a real provider** | Needs SMTP or SendGrid credentials; dry-run until then. Sent from a persistent outbox with retries. Tested only against mock and local test servers: no message has been delivered through a real SMTP account or SendGrid. Do a real test send before relying on it. |
| Alerts by email and text (Business) | **Built, not proven with a real provider** | Twilio for SMS. Never sent through a real Twilio account: tested against a mock only. |
| Scheduled checks / weekly scan (Essentials), daily scans (Business) | **Real for files; website checks every 15 min** | Scheduled file scans (daily, weekly, cron); website checks run on their own interval in the scheduler service. |
| Website monitoring / uptime alerts | **Real, basic** | HTTP status and response time from the client's own machine (one vantage point, every 15 min), "down" after 2 failed checks. Not a multi-location uptime service: if the client's internet is down, the site looks down too. |
| SSL alerts | **Real** | Certificate validity and expiry, alerts at 30, 14 and 7 days. |
| SPF / DKIM / DMARC watch | **Real, with a limit** | SPF and DMARC are exact. DKIM is checked under about 30 common selector names; a key under another name shows as "not found" (said so in the verdict). |
| Security headers check | **Real** | HSTS, CSP, nosniff, clickjacking, referrer, permissions policy on the home page. |
| "20+ checks" | **Removed from the site** (branch `sentinel/release-candidate-site`) | The Shield page now names the actual checks instead of a count. Do not bring a number back. |
| Outdated software / plugin alerts | **Not real** | No inventory or version checks (no CMS or plugin detection). |
| Malware scanning of the website | **Not real** | Deliberately not done: only read-only public checks. |
| Owner-verified deeper checks, priority response, hands-on help, review calls | **Not software** | Service work; the report and dashboard support it. |

Detection numbers: quote nothing from `EVAL_REPORT.md` as a catch rate. It measures the
pipeline on synthetic samples, not real-world malware.
