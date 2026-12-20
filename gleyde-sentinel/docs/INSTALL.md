# Installing Gleyde Sentinel on a client PC

This guide is for the technician setting up a client's front-desk PC. It takes about 20 minutes.
You need an administrator account on the PC and the three files for that PC's system:

| System | Files |
|---|---|
| Windows 10/11 (64-bit) | `gleyde-sentinel-<version>-windows-x86_64.zip`, the matching `.sha256` file, `install.ps1` |
| macOS | `gleyde-sentinel-<version>-macos-<arch>.tar.gz`, the matching `.sha256` file, `install.sh` |
| Linux | `gleyde-sentinel-<version>-linux-x86_64.tar.gz`, the matching `.sha256` file, `install.sh` |

The builds are produced by CI (`.github/workflows/gleyde-sentinel.yml`, job "build"). **They are not
code-signed and they are not published anywhere.** Copy them from the CI run's artifacts to a USB
stick or your own file share. Get the `.sha256` file through a different channel from the archive
if you can (for example, read the digest off the CI log), so a tampered archive cannot come with a
matching checksum.

## Before you start: things to have ready

1. The client's name as it should appear on reports (one line).
2. The folders to protect, usually the shared documents folder and the scanner/inbox folder.
3. Who gets alerts: email address(es) and/or a mobile number for SMS.
4. Who gets the monthly report.
5. A dashboard password (at least 12 characters). Store it in the client's password manager.
6. If alerts go by email or SMS: the mail-relay or SendGrid/Twilio credentials. They are **never
   typed into the wizard or saved in Sentinel's config**. You put them in the administrator shell for
   that one session only, and `sentinel alerts install-credentials` stores them for the services in a
   file only administrators can read. Names:

   | What | Variable |
   |---|---|
   | SMTP login | `GLEYDE_SMTP_USER`, `GLEYDE_SMTP_PASSWORD` |
   | SendGrid | `GLEYDE_SENDGRID_API_KEY` |
   | Twilio SMS | `GLEYDE_TWILIO_ACCOUNT_SID`, `GLEYDE_TWILIO_AUTH_TOKEN` |
   | Quarantine key (if there is no OS keychain the services can use) | `GLEYDE_QUARANTINE_KEY` |

## Windows

### 1. Check the files

Put the zip, its `.sha256` file and `install.ps1` in the same folder, for example `C:\Install`.
The installer checks the checksum itself and refuses to continue if it does not match. To check by hand:

```powershell
Get-FileHash C:\Install\gleyde-sentinel-*-windows-x86_64.zip -Algorithm SHA256
Get-Content  C:\Install\gleyde-sentinel-*-windows-x86_64.sha256
```

The two long hex strings must be identical.

### 2. SmartScreen and "unknown publisher" warnings

The program is not code-signed, so Windows will warn about it. That is expected for these builds, and the warning alone does not mean anything is wrong.

* If you double-click `sentinel.exe` or the script, **Microsoft Defender SmartScreen** may say
  "Windows protected your PC". Only after the checksum matches in step 1: click **More info**, then
  **Run anyway**.
* The installer verifies the zip and then removes the "downloaded from the internet" mark from the
  files it extracted (`Unblock-File`). The services then start without prompts.
* If a third-party antivirus quarantines `sentinel.exe` (a PyInstaller bundle that is unsigned sometimes
  draws a false positive), add an exclusion for `C:\Program Files\Gleyde Sentinel\` only after the
  checksum is confirmed, and report it to us.
* Do **not** turn SmartScreen off for the whole PC.

The real fix is signing the builds with a code-signing certificate. That has not been done yet.

### 3. Install

Open **PowerShell as administrator** (Start → type "PowerShell" → right-click → Run as administrator):

```powershell
cd C:\Install
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Archive .\gleyde-sentinel-<version>-windows-x86_64.zip -Setup
```

This:

* checks the SHA-256 **before** extracting anything,
* installs the program into `C:\Program Files\Gleyde Sentinel\` and adds it to the system PATH,
* creates `C:\ProgramData\Gleyde Sentinel\` (config, database, quarantine vault). Only SYSTEM and
  Administrators can open this folder,
* sets the system variable `GLEYDE_SENTINEL_CONFIG` so `sentinel` finds the config from any folder,
* starts the setup wizard (`-Setup`).

### 4. The setup wizard

The wizard asks its questions in plain English, in nine numbered sections. Press Enter to accept a default shown in [brackets].

* **Schedule**: the default is a quick scan every night at 02:30 and a full scan on Sundays at 03:30.
  The PC must be on, but it can be locked.
* **Quarantine key**: on Windows the background tasks run as SYSTEM, which cannot read *your*
  Credential Manager. Setup gives the services the key through the **service key file**
  (`C:\ProgramData\Gleyde Sentinel Keys\quarantine.key`, readable only by SYSTEM and Administrators).
  If setup reports the "service key" step as not done, run this in the same admin PowerShell, with the
  key in `GLEYDE_QUARANTINE_KEY` for that session only:

  ```powershell
  $env:GLEYDE_QUARANTINE_KEY = "<the key the wizard printed>"
  sentinel key install-service
  Remove-Item Env:GLEYDE_QUARANTINE_KEY
  ```

  **Do not** store the key with `setx /M`: a machine-wide environment variable can be read by every
  account on the PC, which defeats the vault's encryption. Put a copy in the client's password manager.
  Without the key, quarantined files cannot be restored.
* **Alerts**: when you choose email or SMS, set the credentials in the same admin PowerShell first, for
  this session only (`$env:GLEYDE_SMTP_PASSWORD = "..."` and so on), so the wizard can send a live test
  message. Check that it arrived. Then hand them to the services and clear them from the session:

  ```powershell
  sentinel alerts install-credentials
  Remove-Item Env:GLEYDE_SMTP_USER, Env:GLEYDE_SMTP_PASSWORD   # and any others you set
  ```

  **Do not** use `setx /M` for these either: every account on the PC could read them.
* **Decoy files (canaries)**: the wizard asks what kind of office this is (general, accounting,
  medical, dental, legal) and places believable decoys ("Payroll Master.xlsx", "Patient Billing.xlsx",
  ...) holding invented records in the protected folders, Documents and any writable shared drive.
  Tell the staff not to open or move them. If one is changed, that is an alert. On Windows only
  changes, renames and deletes are caught, not plain reads (see `docs/sentinel/DECOYS.md` at the
  repository root).
* At the end the wizard installs three Task Scheduler tasks (canary watcher, scheduler, and optionally the
  file watcher) and prints a health summary.

### 5. Confirm it is healthy

Open a **new** admin PowerShell (so PATH and the variables are picked up), then:

```powershell
sentinel doctor
sentinel status
```

Every line should be PASS. Each WARN or FAIL line comes with the exact command or setting that fixes it.
A heartbeat WARN right after install is normal: wait a few minutes and run the command again.

### Scripted install (several PCs)

Write an answers file (no secrets in it, the wizard refuses them):

```toml
[setup]
client_name = "Example Dental"
machine_name = "FRONTDESK-1"
protect = ['C:\Users\Public\Documents', 'D:\Scans']
email_transport = "smtp"
email_from = "sentinel@example.com"
email_to = ["it@example.com"]
smtp_host = "smtp.example.com"
report_to = ["office.manager@example.com"]
key_store = "env"
```

Set `GLEYDE_DASHBOARD_PASSWORD` and `GLEYDE_QUARANTINE_KEY` (and any mail credentials) in the session first, then run:

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Archive .\gleyde-sentinel-<version>-windows-x86_64.zip -Answers .\answers.toml
```

### Upgrade

Run the same command with the new zip, without `-Setup`. The installer verifies the new zip, stops the tasks,
replaces the program folder, and reinstalls the canary and scheduler tasks. Your config and state are kept.
If you use the file watcher, reinstall it afterwards: `sentinel service install --system --file-watcher`.

### Uninstall

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall
```

This removes the scheduled tasks, the program folder, the PATH entry and `GLEYDE_SENTINEL_CONFIG`.
It **keeps** `C:\ProgramData\Gleyde Sentinel\` (the quarantine vault and history) and the vault key and
alert credentials (`C:\ProgramData\Gleyde Sentinel Keys\quarantine.key` and `credentials.env`, plus any `GLEYDE_QUARANTINE_KEY` variable or Credential
Manager entry). Delete them by hand once the client no longer needs the quarantined files.

## macOS and Linux

```sh
cd ~/Downloads        # where the archive, its .sha256 file and install.sh are
sudo sh install.sh gleyde-sentinel-<version>-<platform>.tar.gz --setup
```

The script checks the SHA-256 first (`sha256sum`, or `shasum -a 256` on macOS) and refuses to continue on a
mismatch. It then installs:

* the program in `/opt/gleyde-sentinel/`,
* a `sentinel` command in `/usr/local/bin/`,
* config and state in `/var/lib/gleyde-sentinel/` (Linux) or `/Library/Application Support/Gleyde Sentinel/`
  (macOS), mode 0700.

The services are systemd units on Linux and launchd daemons on macOS. The setup wizard installs them.

**macOS Gatekeeper**: the binary is not signed or notarized. The installer verifies the checksum and then
clears the download quarantine flag on the extracted files, so Gatekeeper does not block them. If you
copied the files some other way and macOS says the program "cannot be opened", run
`sudo xattr -dr com.apple.quarantine /opt/gleyde-sentinel`, but only after the checksum matched.

**Quarantine key on macOS/Linux**: system services run as root and get no environment variables. Setup gives
them the key through the service key file `/etc/gleyde-sentinel/quarantine.key` (root only, mode 0600). If the
"service key" step is not done, run `sudo env GLEYDE_QUARANTINE_KEY=... sentinel key install-service`. Do not use
`launchctl setenv` or a world-readable systemd drop-in for the key: other accounts on the machine could read it.

**Alert credentials on macOS/Linux**: the same way. Run
`sudo env GLEYDE_SMTP_USER=... GLEYDE_SMTP_PASSWORD=... sentinel alerts install-credentials` (it writes
`/etc/gleyde-sentinel/credentials.env`, root only, mode 0600), then restart the services. Note that `env NAME=value`
on a command line can be seen by other users in the process list while it runs, and is saved in shell history;
on a shared machine, `export` them in a root shell instead and close it afterwards.

Then:

```sh
sudo sentinel doctor
```

Options: `--answers FILE` (scripted install, same format as above), `--no-services`, `--prefix DIR`,
`--bindir DIR`, `--state DIR`, `--sha256 FILE`.

Uninstall:

```sh
sudo sh /path/to/install.sh --uninstall
```

This removes the services, `/opt/gleyde-sentinel` and the `sentinel` command. It keeps the state folder
and `/etc/gleyde-sentinel/` (`quarantine.key` and, if you installed alert credentials, `credentials.env`), for the
same reason as on Windows. Delete that folder too once the vault is no longer needed: it holds the alert passwords.

## What is verified and what is not

* CI builds each platform's bundle and runs it: `sentinel --version`, `sentinel doctor --json`, and
  a scan that must find **and quarantine** the EICAR test file. The Linux and macOS install scripts and
  the Windows install script are also run in CI. Each one installs from the archive, checks the checksum,
  and uninstalls. CI also checks that a tampered archive is refused.
* CI's "services" and "update path" jobs install the built bundle **with its real services** on
  Windows, macOS and Linux runners, then trip a decoy file, drop an EICAR test file, kill a service,
  update, roll back and uninstall (see `docs/sentinel/REAL-WORLD-TESTING.md` at the repository root).
  CI runners are clean, freshly built virtual machines: a real office PC, with other security software,
  sleep, reboots and real users, has not been tested. Run `sentinel doctor` after every install.
* Nothing is signed, notarized or published.
