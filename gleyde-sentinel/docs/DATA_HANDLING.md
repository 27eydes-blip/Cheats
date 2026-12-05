# Gleyde Sentinel: how your data is handled

For dental, medical, law and accounting offices, and the people who look after their computers. Plain
language. The technical inventory, with every file and table, is in [DATA_STORED.md](DATA_STORED.md).

## What Sentinel is, and is not

Sentinel is a **security tool**. It looks for malicious files on the computers it is installed on. It
watches decoy ("canary") files that ransomware tends to touch. It checks your public website and
email-domain settings. It alerts the people you choose.

It is **not a compliance product**. It does not make an office compliant with HIPAA, PIPEDA, GDPR, state
privacy laws, bar or accounting-board rules, or any other regulation, and it is not certified for any of
them. Nothing in Sentinel or in this document is legal advice or a guarantee that an office is secure or
compliant. **Each office's compliance is its own responsibility, with advice from its own counsel.** This
page describes what the software does, so that you and your advisers can decide how it fits.

## What Sentinel collects

On each computer, Sentinel records:

- **File paths and names** of the files it scans, and of anything it flags or quarantines.
- **Fingerprints (SHA-256 hashes)** of scanned files. A hash identifies a file's exact contents, but the
  contents cannot be rebuilt from it.
- **Scan results:** a score, and the reasons a file was flagged (for example "downloads from the network and
  runs code").
- **Alerts:** the alert title and detail lines. These contain paths, hashes, counts and statuses.
- **Service health:** whether Sentinel's own services ran, when, and any errors.
- **An audit log** of security-relevant actions: alerts, quarantine and restore, logins to the Sentinel
  dashboard, configuration changes, data purges and updates.
- **Dashboard accounts:** user names, password hashes (argon2id) and two-factor secrets.
- **Website checks:** for the domains you add, whether the site answered, its certificate expiry date, its
  security headers and its email DNS records.

### Please read this

**File names often contain client or patient names.** "Smith_J_xray_2026.pdf" or "Jones Estate - will.docx"
are typical. Sentinel does not try to tell which names are sensitive. Any file name it records can appear in
the local database, the dashboard, reports and alert messages. If file names in your office carry
protected information, treat Sentinel's alerts, reports and data folder as containing it.

**Quarantine keeps the flagged file itself, encrypted.** If Sentinel quarantines a file, it moves an
encrypted copy into its vault, so that the file can be restored. Usually this is malware. If it is a false
positive, for example a client document, the vault holds that document, encrypted, until someone restores
or deletes it.

## What Sentinel never collects

- **It does not keep, copy or send file contents.** Files are read in memory to be scanned, then discarded.
  The only exception is the encrypted quarantine copy described above, which stays on the machine.
- **It does not read or extract patient, client or financial records** for any purpose other than looking
  for malicious content. It does not index documents, store text from them or analyse what they are about.
- It does not record keystrokes, screens, browsing, e-mail contents or anything about how people use the
  computer.
- It does not store passwords for e-mail, SMS or other services in its configuration, database or reports.
  They live in a separate file only administrators can read (`sentinel alerts install-credentials`) or in
  environment variables, and are removed from anything Sentinel writes or displays.

## Where the data lives

Everything above is stored **on the computer itself**, in Sentinel's data folder, which is readable only by
the account Sentinel runs as. The quarantine encryption key is kept in the operating system's keychain (or
an environment variable), never next to the vault and never in backups.

Encrypted backups (`sentinel backup create`) contain the configuration, the database and the vault index.
They never contain the vault key. They go only where whoever runs the command puts them.

## What leaves the computer

Sentinel sends nothing unless it has been configured to. When it is configured, this is exactly what goes
out:

| What | Sent to | Contains | When |
|---|---|---|---|
| **Alerts** | The e-mail addresses and phone numbers you configure, through your e-mail service (SMTP or SendGrid) and SMS provider | Alert title and details: file paths and names, hashes, counts, machine name | When something happens, within the rate limits you set |
| **Monthly report** (optional, off by default) | The report e-mail addresses | A PDF summary: counts, statuses, flagged and quarantined file paths and hashes | On the 1st of the month, only if `email_monthly` is on |
| **Threat-intel lookups** (optional) | VirusTotal or ANY.RUN, only if an API key is configured | **The SHA-256 hash only** | Only when someone runs `sentinel intel lookup`. Not during normal scanning |
| **File upload to intel** (optional) | VirusTotal or ANY.RUN | **The file itself** | **Only** when someone runs `sentinel intel lookup --upload` on purpose, and Sentinel prints a warning first. Never automatic. Do not upload files that may contain client or patient information |
| **Fleet check-ins** (optional, off by default) | The fleet server your IT provider runs | Machine name, Sentinel version, service and key status, last scan counts, open alert counts, doctor check names, the audit log's head. **No file names, paths or hashes** | Periodically, only if `[fleet] enabled` |
| **Website checks** | Your own domains (and public DNS) | Ordinary web requests and DNS queries, as any browser would make | Every few minutes and hours, for domains you add |
| **Ruleset updates** (optional, off by default) | The public rule repositories configured | Nothing about you: it downloads public detection rules | Every N hours, only if `auto_update_hours` is set |
| **Update checks** (optional) | The update address configured | A request for the update manifest. Nothing about you | When someone runs `sentinel update check`. Currently not configured: no release signing key exists yet |

Alert e-mails and SMS messages are ordinary e-mail and text messages. Once delivered, they live in those
mailboxes and phones under those services' own terms, outside Sentinel's control. Choose recipients
accordingly, and remember the note above about file names.

## How long data is kept

By default:
- scan history is kept for 1 year;
- acknowledged alerts, 1 year;
- decoy-file events and scheduled-run history, 1 year;
- service uptime, about 13 months;
- website checks, 6 months;
- reports, 2 years.

Each period can be changed (`[retention]`), and a daily purge removes older records.

Two things are kept on purpose:
- **Quarantine records** are kept as long as the quarantined file is in the vault.
- **The audit log** is never purged: it is the record that the others were not tampered with. Each purge
  adds an entry saying what was removed.

## How to remove everything

1. Restore or delete anything in quarantine (`sentinel quarantine list`). Once the key is gone, nobody can
   open the vault, including you.
2. Uninstall Sentinel with the uninstall script for your platform. This removes the program and its
   services.
3. Delete Sentinel's data folder, its configuration file, and any backups you made.
4. Delete the quarantine key wherever it is kept: the operating system's keychain (service `gleyde-sentinel`),
   the services' key file (`/etc/gleyde-sentinel/quarantine.key` on macOS and Linux,
   `C:\ProgramData\Gleyde Sentinel Keys\quarantine.key` on Windows; uninstall keeps it on purpose, with the
   vault), and any `GLEYDE_QUARANTINE_KEY` variable you set.
5. If your IT provider runs a fleet server, ask them to delete your machines' check-ins from it.
6. Copies that others already hold are outside Sentinel: alert e-mails and texts already delivered, and
   anything you uploaded to a threat-intel service. Remove those with those services.

The step-by-step technical version is in [DATA_STORED.md](DATA_STORED.md#removing-everything).

## Questions

For how the software behaves, ask whoever installed it for you. For whether it fits your legal or
regulatory obligations, ask your own counsel or compliance adviser. To report a security problem in
Sentinel itself, see [SECURITY.md](../SECURITY.md).
