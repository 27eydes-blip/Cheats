> **DRAFT. Needs attorney review. This is not legal advice.** (This guide is practical, but it will be given to
> customers alongside the beta terms, so have it reviewed with them.)

# Gleyde Sentinel: installing and removing it (plain-language guide)

**During the beta, a Gleyde technician installs Sentinel with you**, in person or over a screen-share, and
checks that it works. This guide shows what will happen, and how to turn Sentinel off or remove it yourself.
You will need about 20 minutes per computer, and the computer's **administrator password**.

## Before you start

Have these ready:
1. Your business name, as it should appear on reports.
2. Which folders matter most (usually your shared documents folder and your scanner folder).
3. Who should get alerts: email addresses, and mobile numbers if text alerts are offered to you.
4. A new password for Sentinel's dashboard, **at least 12 characters**, saved in your password manager.
5. Somewhere safe to keep the **quarantine key**, a long code Sentinel shows you once: your password manager, or
   printed and locked away. **Without it, files Sentinel has quarantined cannot be restored.**

## Installing

### On a Windows PC

1. Your technician copies three files to `C:\Install`: the Sentinel zip file, a checksum file, and `install.ps1`.
2. Click **Start**, type **PowerShell**, right-click **Windows PowerShell**, choose **Run as administrator**,
   and click **Yes**.
3. Your technician types the install command. Sentinel checks that the files haven't been tampered with
   before it installs anything.
4. **You may see "Windows protected your PC" or "unknown publisher".** That is expected: the beta isn't
   signed by Microsoft yet. Your technician will confirm the checksum matched before clicking
   **More info → Run anyway**. **Never** do this for a file you weren't expecting.
5. The setup questions appear in plain English. Answer them with your technician; pressing **Enter** accepts the
   suggested answer in [brackets].
6. **Write down the quarantine key** when it is shown, and store it safely.
7. If you chose email alerts, a test email is sent. **Check that it arrived** (look in spam too) and tell your
   technician.
8. At the end, Sentinel checks itself. Every line should say **PASS**. A "heartbeat" warning in the first few
   minutes is normal.

### On a Mac

Same steps, using the **Terminal** app instead of PowerShell. You'll type your Mac password when asked (nothing
appears on screen while you type; that's normal). macOS may say the app "cannot be opened because the developer
cannot be verified". Your technician handles that after checking the checksum.

### Decoy files

Sentinel puts a few harmless **decoy documents** in your main folder. Tell your staff **not to open, move or
delete them**. If one is touched, you get an urgent alert, because ransomware often touches every file it can.

## Day to day

- Leave the computer **on** (it can be locked) for the nightly scan, by default at 2:30 am.
- Alerts arrive by email (and by text, once offered). See [SUPPORT-AND-INCIDENTS.md](SUPPORT-AND-INCIDENTS.md) for what
  each one means.
- To look around, open the dashboard. Your technician will show you how. It only works on that computer.

## Turning it off (quick, keeps everything)

If Sentinel is getting in the way, for example it quarantined a file you need or the computer is slow, you
can switch it off in about two minutes **without losing anything**:

**Windows:** open PowerShell as administrator (as in step 2 above) and type:
```
cd C:\Install
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall
```

**Mac:** open Terminal and type `sudo sh ~/Install/install.sh --uninstall` (or wherever your technician put
`install.sh`), then your Mac password.

This removes the program and stops it running, but **keeps** your quarantined files, history and key, so it
can be reinstalled later exactly as it was. Then email support. **Sentinel cannot be switched off remotely
during the beta**: someone has to do this on the computer (or your technician can do it over a screen-share).

## Removing it completely

Only when you're sure you don't need any quarantined file back:

1. Ask your technician to check the quarantine list with you and **restore anything you need**.
2. Do "Turning it off" above.
3. Delete these folders (your technician can do this for you):
   - Windows: `C:\ProgramData\Gleyde Sentinel` and `C:\ProgramData\Gleyde Sentinel Keys`
   - Mac: `/Library/Application Support/Gleyde Sentinel` and `/etc/gleyde-sentinel`
4. Delete the quarantine key from your password manager (or shred the printout), and delete any Sentinel
   backups you made.
5. Delete the decoy documents from your folder (your technician will point them out).
6. Alert emails and texts you already received stay in your mailbox and phone; delete them there if you
   want them gone.
7. Tell us, and we'll confirm in writing that we hold nothing from your computers (normally we hold nothing;
   see the data-handling note).
