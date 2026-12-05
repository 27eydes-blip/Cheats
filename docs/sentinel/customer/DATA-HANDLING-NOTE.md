> **DRAFT. Needs attorney review. This is not legal advice.**
> A plain-language summary of `gleyde-sentinel/docs/DATA_HANDLING.md` (which has the full detail) for a business
> owner. Have a lawyer check it against your privacy notice and any agreements (for example a HIPAA business
> associate agreement) before giving it to a customer.

# Gleyde Sentinel: what it collects, stores and sends

## What it collects (on your computer)

| Item | Example | Why |
|---|---|---|
| File names and locations | `C:\Shared\Smith_J_xray.pdf` | To say which file was flagged |
| File fingerprints (SHA-256 hashes) | `ab09…7369` | To recognise known-bad files. The file can't be rebuilt from a fingerprint |
| Scan results and reasons | "score 100: EICAR test file" | To explain a decision |
| Alerts | "File quarantined: invoice.exe" | To tell you what happened |
| Encrypted copies of quarantined files | (unreadable without the key) | So a file can be restored if it was a false alarm |
| Sentinel's own health | "file watcher running since 09:00" | To warn you if Sentinel stops |
| Audit log | "admin logged in", "file restored" | A tamper-evident record of security actions |
| Dashboard accounts | user name, password hash, two-factor secret | To control who can see and change Sentinel |
| Website check results | "site up, 180 ms, certificate expires in 40 days" | For the domains you add |

**It does not collect** the contents of your documents (they are read to be scanned, then discarded), keystrokes,
screens, browsing, or the contents of your email.

**Be aware:** file names often include client or patient names. Treat Sentinel's alerts, reports and data
folder as possibly containing them.

## Where it is stored

On the computer itself, in a folder only administrators can open:
- Windows: `C:\ProgramData\Gleyde Sentinel\`
- Mac: `/Library/Application Support/Gleyde Sentinel/`
- Linux: `/var/lib/gleyde-sentinel/`

The quarantine key and any email/text passwords sit in a separate administrators-only file. They are never put
in backups or reports.

## What it sends, and only when set up

| What | To whom | When |
|---|---|---|
| Alerts (with file names, paths and the computer name) | The email addresses / phone numbers you choose | When something happens |
| Monthly report | The people you choose | On the 1st, only if turned on |
| Website checks | Your website and public DNS | Every 15 minutes, for domains you add |
| File fingerprint lookups | VirusTotal / ANY.RUN | Only when someone runs a lookup by hand |
| Upload of a file | VirusTotal / ANY.RUN | Only on an explicit upload command, after a warning. Never automatic |
| Health and counts (no file names) | Your IT provider's fleet server | Only if fleet reporting is turned on (off by default) |

Nothing is sent to Gleyde automatically. Once an alert email or text is delivered, it lives in that mailbox or
phone, under that provider's terms.

## How long it is kept (defaults, changeable)

| Record | Kept for |
|---|---|
| Scan history, alerts, decoy-file events | 1 year |
| Uptime history | about 13 months |
| Website checks | 6 months |
| Reports | 2 years |
| Quarantined files | until restored or deleted |
| Audit log | permanently (it proves the other records weren't altered) |

A daily clean-up removes older records automatically.

## Removing everything

Follow "Removing it completely" in [INSTALL-AND-UNINSTALL-GUIDE.md](INSTALL-AND-UNINSTALL-GUIDE.md). Copies already
sent elsewhere (delivered emails and texts, anything uploaded to a lookup service) must be deleted there.
