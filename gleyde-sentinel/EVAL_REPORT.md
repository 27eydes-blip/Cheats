# Gleyde Sentinel: synthetic detection evaluation

> **Synthetic material only. NOT a real-world malware catch rate.** Nothing here is malware: every "threat" is a harmless file written by the same people who wrote the detection logic. Read the limits below before quoting any number from this page.

Generated 2026-12-05T03:51:46Z by `sentinel eval` on Linux-6.18.44-fc-v1252-x86_64-with-glibc2.39, Python 3.13.18. Quarantine threshold 70. YARA active; community ruleset not used (starter rules only).

## Summary

| Set | Threats quarantined | Clean files quarantined (false positives) | Clean files flagged |
|---|---|---|---|
| **TEST (held out)** | 24 / 32 (75.0%) | 1 / 33 (3.0%) | 28 |
| TEST 3C (held out, Phase 3C) | 7 / 10 (70.0%) | 0 / 7 (0.0%) | 4 |
| TRAIN | 26 / 31 (83.9%) | 0 / 32 (0.0%) | 21 |

**TEST is the number to quote, with the caveats below.** TRAIN is the set the detection logic was developed against, so it flatters the logic by construction.

## TEST: held-out set (sentinel/evaluation_heldout.py)

| | Samples | Would be quarantined | Flagged (score > 0) |
|---|---|---|---|
| Synthetic threats | 32 | 24 (75.0%) | 32 (100.0%) |
| Clean lookalikes | 33 | 1 (3.0%) | 28 (84.8%) |

| Kind of synthetic threat | Samples | Would be quarantined | Flagged |
|---|---|---|---|
| archive | 5 | 5 | 5 |
| credential | 2 | 0 | 2 |
| disguise | 3 | 3 | 3 |
| dropper | 15 | 11 | 15 |
| eicar | 2 | 2 | 2 |
| entropy | 2 | 0 | 2 |
| evasion | 3 | 3 | 3 |

| Rule tier | Fired on threats | Fired on clean files | Expected to fire | Expected and fired |
|---|---|---|---|---|
| high | 2 | 0 | 0 | 0 |
| suspicious | 3 | 2 | 0 | 0 |
| informational | 0 | 0 | 0 | 0 |

<details><summary>Every sample</summary>

| Sample | Label | What it is | Score | Result | Signals |
|---|---|---|---|---|---|
| `heldout/stage1.cmd` | malicious | caret-obfuscated encoded launch plus logon task | 90 | detected | behavior:encoded_launch, behavior:persistence, recent_executable |
| `heldout/loader.ps1` | malicious | downloads bytes and loads them in memory | 90 | detected | behavior:download_execute, behavior:memory_load, recent_executable |
| `heldout/dl.ps1` | malicious | irm | iex plus Run-key persistence | 90 | detected | behavior:download_execute, behavior:persistence, recent_executable |
| `heldout/wipe.ps1` | malicious | WMI shadow-copy deletion plus backup wipe | 55 | flagged only | behavior:backup_deletion, recent_executable |
| `heldout/install.sh` | malicious | wget | bash plus cron.d persistence | 90 | detected | behavior:download_execute, behavior:persistence, recent_executable |
| `heldout/update.command` | malicious | macOS: download, run, LaunchAgent | 70 | detected | behavior:download_execute, behavior:persistence |
| `heldout/creds.ps1` | malicious | procdump of LSASS plus SECURITY hive export | 55 | flagged only | behavior:credential_theft, recent_executable |
| `heldout/prep.bat` | malicious | Defender exclusion plus shadow storage shrink | 90 | detected | behavior:backup_deletion, behavior:defense_evasion, recent_executable |
| `heldout/fetch.vbs` | malicious | WinHttp download and ShellExecute (VBScript) | 100 | detected | behavior:download_execute, dropper_markers, recent_executable, yara:Suspicious_Script_Dropper |
| `heldout/job.wsf` | malicious | WSF job: ServerXMLHTTP plus WScript.Shell run | 40 | flagged only | dropper_markers, recent_executable |
| `heldout/bits.cmd` | malicious | BITS download, cmd run, Run-key persistence | 90 | detected | behavior:download_execute, behavior:persistence, recent_executable |
| `heldout/cert.bat` | malicious | certutil download, rundll32 run, boot recovery off | 90 | detected | behavior:backup_deletion, behavior:download_execute, recent_executable |
| `heldout/enc_off.ps1` | malicious | encoded launch plus Defender IOAV off | 100 | detected | behavior:defense_evasion, behavior:encoded_launch, recent_executable, yara:PowerShell_Download_Cradle |
| `heldout/amsi.ps1` | malicious | AMSI tamper plus base64 decode-and-run | 90 | detected | behavior:defense_evasion, behavior:encoded_launch, recent_executable |
| `heldout/b64.sh` | malicious | base64 -d | sh one-liner | 55 | flagged only | behavior:encoded_launch, recent_executable |
| `heldout/comsvcs.ps1` | malicious | LSASS MiniDump through comsvcs | 55 | flagged only | behavior:credential_theft, recent_executable |
| `heldout/launch.hta` | malicious | HTA that runs mshta against a URL | 40 | flagged only | dropper_markers, recent_executable |
| `heldout/concat.js` | malicious | WSH dropper with string-concatenated object names | 75 | detected | behavior:download_execute, dropper_markers, recent_executable |
| `heldout/utf16.ps1` | malicious | UTF-16 PowerShell: iwr | iex plus scheduled task | 90 | detected | behavior:download_execute, behavior:persistence, recent_executable |
| `heldout/archives/order.tar.gz` | malicious | tar.gz holding the caret-obfuscated stager | 90 | detected | archive:behavior:encoded_launch, archive:behavior:persistence, recent_executable |
| `heldout/archives/docs.zip` | malicious | zip with the VBScript downloader in a subfolder | 100 | detected | archive:behavior:download_execute, archive:dropper_markers, archive:yara:Suspicious_Script_Dropper, recent_executable |
| `heldout/archives/pkg.tgz` | malicious | tgz holding the Linux stager | 90 | detected | archive:behavior:download_execute, archive:behavior:persistence, recent_executable |
| `heldout/archives/deep.zip` | malicious | three-level zip holding irm | iex | 90 | detected | archive:behavior:download_execute, archive:behavior:persistence, recent_executable |
| `heldout/Scan0001.jpg.exe` | malicious | image name hiding a PE | 80 | detected | double_extension, recent_executable |
| `heldout/Resume.docx.lnk` | malicious | document name hiding a shortcut | 80 | detected | double_extension, recent_executable |
| `heldout/Payment.pdf` | malicious | PE content with a .pdf name | 80 | detected | recent_executable, type_mismatch |
| `heldout/archives/statement.zip` | malicious | zip holding a padded double extension | 80 | detected | archive:double_extension, recent_executable |
| `heldout/eicar/eicar.tar.gz` | malicious | EICAR in a tar.gz | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File |
| `heldout/eicar/eicar.zip.gz` | malicious | EICAR in a zip in a gzip | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File, recent_executable |
| `heldout/packed/helper.dll` | malicious | PE header + random body | 45 | flagged only | high_entropy, recent_executable |
| `heldout/packed/agent.bin` | malicious | ELF header + random body, executable bit | 45 | flagged only | high_entropy, recent_executable |
| `heldout/wipe_zsh.zsh` | malicious | zsh: Time Machine snapshot deletion plus download-run | 70 | detected | behavior:backup_deletion, behavior:download_execute |
| `heldout/clean/winget.ps1` | clean | installs Git with winget | 20 | flagged | recent_executable |
| `heldout/clean/backup.sh` | clean | rsync backup plus enabling its timer | 55 | flagged | behavior:persistence, recent_executable |
| `heldout/clean/choco.txt` | clean | install notes quoting a vendor cradle | 40 | flagged | yara:PowerShell_Download_Cradle |
| `heldout/clean/brew.sh` | clean | bash -c $(curl ...) vendor installer | 20 | flagged | recent_executable |
| `heldout/clean/updater.ps1` | clean | downloads an MSI and installs it silently | 55 | flagged | behavior:download_execute, recent_executable |
| `heldout/clean/maint.ps1` | clean | registers a disk-cleanup task | 55 | flagged | behavior:persistence, recent_executable |
| `heldout/clean/snap.cmd` | clean | creates a shadow copy | 20 | flagged | recent_executable |
| `heldout/clean/defs.ps1` | clean | updates Defender signatures | 20 | flagged | recent_executable |
| `heldout/clean/report.docx` | clean | Office Open XML document | 0 | clean | - |
| `heldout/clean/photos.tar.gz` | clean | tar.gz of JPEG-like files | 5 | flagged | high_entropy |
| `heldout/clean/app.min.js` | clean | minified app code | 20 | flagged | recent_executable |
| `heldout/clean/build.sh` | clean | chmod +x and run a local build | 20 | flagged | recent_executable |
| `heldout/clean/node.sh` | clean | downloads a tarball and unpacks it | 20 | flagged | recent_executable |
| `heldout/clean/events.ps1` | clean | reads the Security log | 20 | flagged | recent_executable |
| `heldout/clean/page.html` | clean | HTML with an inline base64 image | 0 | clean | - |
| `heldout/clean/ir_notes.md` | clean | incident notes quoting ransomware commands | 45 | flagged | yara:Known_Bad_Tool_Strings |
| `heldout/clean/service.bat` | clean | installs a line-of-business service | 55 | flagged | behavior:persistence, recent_executable |
| `heldout/clean/agent.sh` | clean | installs a vendor LaunchAgent | 55 | flagged | behavior:persistence, recent_executable |
| `heldout/clean/tidy.ps1` | clean | empties temp and recycle bin | 20 | flagged | recent_executable |
| `heldout/clean/.zshrc.zsh` | clean | shell aliases | 0 | clean | - |
| `heldout/clean/cert.ps1` | clean | decodes a certificate and imports it | 20 | flagged | recent_executable |
| `heldout/clean/docker.sh` | clean | vendor convenience installer then enable service | 90 | **false positive** | behavior:download_execute, behavior:persistence, recent_executable |
| `heldout/clean/invoice.pdf` | clean | PDF document | 0 | clean | - |
| `heldout/clean/data.bin.gz` | clean | gzip of random data | 5 | flagged | high_entropy |
| `heldout/clean/setup_notes.txt` | clean | notes mentioning a scheduled task | 0 | clean | - |
| `heldout/clean/hello.exe` | clean | small low-entropy PE | 20 | flagged | recent_executable |
| `heldout/clean/libfoo.so` | clean | ELF library, no execute bit | 20 | flagged | recent_executable |
| `heldout/clean/sync.cmd` | clean | robocopy mirror to a NAS | 20 | flagged | recent_executable |
| `heldout/clean/policy.ps1` | clean | Defender cloud reporting setting | 20 | flagged | recent_executable |
| `heldout/clean/logo.ps1` | clean | decodes base64 into an image file | 20 | flagged | recent_executable |
| `heldout/clean/cron.sh` | clean | installs a nightly backup cron line | 55 | flagged | behavior:persistence, recent_executable |
| `heldout/clean/mixed.zip` | clean | zip of an Office file, a PDF and a photo | 5 | flagged | high_entropy |
| `heldout/clean/logs.ps1` | clean | archives event logs (does not clear them) | 20 | flagged | recent_executable |

</details>

Not quarantined:

- `heldout/wipe.ps1` (score 55): score 55 is below the threshold 70
- `heldout/creds.ps1` (score 55): score 55 is below the threshold 70
- `heldout/job.wsf` (score 40): score 40 is below the threshold 70
- `heldout/b64.sh` (score 55): score 55 is below the threshold 70
- `heldout/comsvcs.ps1` (score 55): score 55 is below the threshold 70
- `heldout/launch.hta` (score 40): score 40 is below the threshold 70
- `heldout/packed/helper.dll` (score 45): score 45 is below the threshold 70
- `heldout/packed/agent.bin` (score 45): score 45 is below the threshold 70

False positives (clean files that would be quarantined):

- `heldout/clean/docker.sh` (score 90): vendor convenience installer then enable service; signals behavior:download_execute, behavior:persistence, recent_executable

## TEST 3C: Phase 3C held-out set (sentinel/evaluation_heldout_3c.py)

| | Samples | Would be quarantined | Flagged (score > 0) |
|---|---|---|---|
| Synthetic threats | 10 | 7 (70.0%) | 10 (100.0%) |
| Clean lookalikes | 7 | 0 (0.0%) | 4 (57.1%) |

| Kind of synthetic threat | Samples | Would be quarantined | Flagged |
|---|---|---|---|
| archive | 4 | 2 | 4 |
| memory | 6 | 5 | 6 |

| Rule tier | Fired on threats | Fired on clean files | Expected to fire | Expected and fired |
|---|---|---|---|---|
| high | 1 | 0 | 0 | 0 |
| suspicious | 0 | 0 | 0 | 0 |
| informational | 0 | 0 | 0 | 0 |

<details><summary>Every sample</summary>

| Sample | Label | What it is | Score | Result | Signals |
|---|---|---|---|---|---|
| `test3c/runner.ps1` | malicious | downloads shellcode, allocates RWX memory, starts a thread | 90 | detected | behavior:download_execute, behavior:memory_load, recent_executable |
| `test3c/appdomain.ps1` | malicious | downloads a .NET library and loads it via AppDomain | 90 | detected | behavior:download_execute, behavior:memory_load, recent_executable |
| `test3c/d2j.js` | malicious | WinHttp download plus BinaryFormatter deserialisation (WSH) | 100 | detected | behavior:download_execute, behavior:memory_load, dropper_markers, recent_executable |
| `test3c/agent.sh` | malicious | curl into a memfd and exec it (Linux, fileless) | 90 | detected | behavior:download_execute, behavior:memory_load, recent_executable |
| `test3c/embedded.ps1` | malicious | base64 assembly embedded and loaded in memory | 55 | flagged only | behavior:memory_load, recent_executable |
| `test3c/delegate.ps1` | malicious | download plus function-pointer delegate over RWX memory | 90 | detected | behavior:download_execute, behavior:memory_load, recent_executable |
| `test3c/archives/four.zip` | malicious | four-level zip holding irm | iex | 55 | flagged only | archive:behavior:download_execute, recent_executable |
| `test3c/archives/mixed.zip` | malicious | zip holding a tar.gz holding a zip with EICAR | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File, recent_executable |
| `test3c/archives/seven.zip` | malicious | seven-level zip holding EICAR (beyond any limit) | 20 | flagged only | archive_too_deep |
| `test3c/archives/loader.tgz` | malicious | tgz holding the AppDomain loader | 90 | detected | archive:behavior:download_execute, archive:behavior:memory_load, recent_executable |
| `test3c/clean/forms.ps1` | clean | GUI helper: LoadWithPartialName and Add-Type | 20 | flagged | recent_executable |
| `test3c/clean/byname.ps1` | clean | loads a framework assembly by name, downloads a CSV | 20 | flagged | recent_executable |
| `test3c/clean/api.ps1` | clean | REST status check shown in a message box | 20 | flagged | recent_executable |
| `test3c/clean/notes.txt` | clean | notes that mention memory APIs | 0 | clean | - |
| `test3c/clean/archives/project.zip` | clean | four-level zip of plain documents | 0 | clean | - |
| `test3c/clean/archives/backup.tar.gz` | clean | tar.gz holding zips of documents | 0 | clean | - |
| `test3c/clean/archives/export.zip` | clean | seven-level zip of plain text (odd but clean) | 20 | flagged | archive_too_deep |

</details>

Not quarantined:

- `test3c/embedded.ps1` (score 55): score 55 is below the threshold 70
- `test3c/archives/four.zip` (score 55): score 55 is below the threshold 70
- `test3c/archives/seven.zip` (score 20): score 20 is below the threshold 70

## TRAIN: development set (sentinel/evaluation.py)

| | Samples | Would be quarantined | Flagged (score > 0) |
|---|---|---|---|
| Synthetic threats | 31 | 26 (83.9%) | 31 (100.0%) |
| Clean lookalikes | 32 | 0 (0.0%) | 21 (65.6%) |

| Kind of synthetic threat | Samples | Would be quarantined | Flagged |
|---|---|---|---|
| archive | 8 | 8 | 8 |
| credential | 1 | 0 | 1 |
| disguise | 5 | 5 | 5 |
| dropper | 11 | 10 | 11 |
| eicar | 3 | 3 | 3 |
| entropy | 2 | 0 | 2 |
| evasion | 1 | 0 | 1 |

| Rule tier | Fired on threats | Fired on clean files | Expected to fire | Expected and fired |
|---|---|---|---|---|
| high | 7 | 0 | 3 | 3 |
| suspicious | 13 | 0 | 8 | 8 |
| informational | 0 | 0 | 0 | 0 |

<details><summary>Every sample</summary>

| Sample | Label | What it is | Score | Result | Signals |
|---|---|---|---|---|---|
| `eicar/eicar.com` | malicious | EICAR test file | 100 | detected | blocklist, eicar, recent_executable, yara:EICAR_Test_File |
| `eicar/eicar.txt` | malicious | EICAR renamed to .txt | 100 | detected | blocklist, eicar, yara:EICAR_Test_File |
| `eicar/eicar_padded.com` | malicious | EICAR with allowed trailing whitespace | 100 | detected | eicar, recent_executable, yara:EICAR_Test_File |
| `eicar/eicar_com.zip` | malicious | EICAR inside a zip | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File, recent_executable |
| `eicar/eicarcom2.zip` | malicious | EICAR inside a zip inside a zip | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File, recent_executable |
| `eicar/eicar.com.gz` | malicious | EICAR gzip-compressed | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File, recent_executable |
| `eicar/eicar.tar` | malicious | EICAR inside a tar | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File, eicar, recent_executable |
| `scripts/update.js` | malicious | inert WSH dropper pattern (.js) | 100 | detected | behavior:download_execute, dropper_markers, recent_executable, yara:Suspicious_Script_Dropper |
| `scripts/update.vbs` | malicious | inert WSH dropper pattern (.vbs) | 100 | detected | behavior:download_execute, dropper_markers, recent_executable, yara:Suspicious_Script_Dropper |
| `scripts/cradle.ps1` | malicious | inert PowerShell download cradle | 95 | detected | behavior:download_execute, recent_executable, yara:PowerShell_Download_Cradle |
| `scripts/run.bat` | malicious | inert PowerShell encoded command | 95 | detected | behavior:encoded_launch, recent_executable, yara:PowerShell_Download_Cradle |
| `scripts/cleanup.bat` | malicious | inert shadow-copy wiping commands | 100 | detected | behavior:backup_deletion, recent_executable, yara:Known_Bad_Tool_Strings |
| `scripts/tools.ps1` | malicious | inert credential-tool command strings | 100 | detected | behavior:credential_theft, recent_executable, yara:Known_Bad_Tool_Strings |
| `archives/scripts.zip` | malicious | zip holding the inert .js dropper | 100 | detected | archive:behavior:download_execute, archive:dropper_markers, archive:yara:Suspicious_Script_Dropper, recent_executable |
| `disguised/invoice.pdf.exe` | malicious | double extension, PE header | 80 | detected | double_extension, recent_executable |
| `disguised/scan_2024.jpg.scr` | malicious | double extension + screensaver | 100 | detected | double_extension, recent_executable, scr |
| `disguised/contract.docx      .exe` | malicious | padded double extension | 80 | detected | double_extension, recent_executable |
| `disguised/photos.zip.js` | malicious | archive name hiding a dropper script | 100 | detected | behavior:download_execute, double_extension, dropper_markers, recent_executable, yara:Suspicious_Script_Dropper |
| `disguised/statement.pdf.exe.gz` | malicious | gzip holding a double-extension PE stub | 80 | detected | archive:double_extension, recent_executable |
| `packed/setup_x64.exe` | malicious | PE header + random body (packed-looking) | 45 | flagged only | high_entropy, recent_executable |
| `packed/helper` | malicious | ELF header + random body, executable bit | 45 | flagged only | high_entropy, recent_executable |
| `train/persist.ps1` | malicious | inert download-execute plus scheduled-task persistence | 90 | detected | behavior:download_execute, behavior:persistence, recent_executable |
| `train/stager.sh` | malicious | inert shell stager: curl | sh plus cron persistence | 90 | detected | behavior:download_execute, behavior:persistence, recent_executable |
| `train/defender_off.ps1` | malicious | inert Defender switch-off and exclusion | 55 | flagged only | behavior:defense_evasion, recent_executable |
| `train/ransom_prep.cmd` | malicious | inert ransomware preparation (backups, recovery) | 100 | detected | behavior:backup_deletion, recent_executable, yara:Known_Bad_Tool_Strings |
| `train/lsass.bat` | malicious | inert LSASS dump and SAM export | 55 | flagged only | behavior:credential_theft, recent_executable |
| `train/runkey.vbs` | malicious | inert WSH dropper with Run-key persistence | 100 | detected | behavior:download_execute, behavior:persistence, dropper_markers, recent_executable, yara:Suspicious_Script_Dropper |
| `train/invoice.tar.gz` | malicious | tar.gz holding the inert PowerShell cradle | 95 | detected | archive:behavior:download_execute, archive:yara:PowerShell_Download_Cradle, recent_executable |
| `train/nested.zip` | malicious | zip in a zip holding the inert .js dropper | 100 | detected | archive:behavior:download_execute, archive:dropper_markers, archive:yara:Suspicious_Script_Dropper, recent_executable |
| `train/report.pdf.hta` | malicious | disguised HTA that fetches and runs a payload | 100 | detected | behavior:download_execute, double_extension, dropper_markers, recent_executable, yara:Suspicious_Script_Dropper |
| `train/b64.ps1` | malicious | inert base64-decode-and-run | 55 | flagged only | behavior:encoded_launch, recent_executable |
| `clean/app.js` | clean | ordinary script | 20 | flagged | recent_executable |
| `clean/deploy.ps1` | clean | PowerShell admin script, no cradle | 20 | flagged | recent_executable |
| `clean/ps_notes.md` | clean | docs that mention PowerShell and downloads | 0 | clean | - |
| `clean/backup.bat` | clean | lists shadow copies (read-only) | 20 | flagged | recent_executable |
| `clean/macro_help.txt` | clean | text naming one dropper object | 0 | clean | - |
| `clean/report.final.v2.pdf` | clean | multi-dot document name | 0 | clean | - |
| `clean/archive.zip` | clean | ordinary zip of text files | 0 | clean | - |
| `clean/data.tar` | clean | ordinary tar | 0 | clean | - |
| `clean/logs.gz` | clean | gzip-compressed log | 0 | clean | - |
| `clean/random.bin` | clean | random bytes, not executable | 25 | flagged | high_entropy |
| `clean/photo.jpg` | clean | JPEG header + random body | 5 | flagged | high_entropy |
| `clean/backup.zip` | clean | zip of random data | 5 | flagged | high_entropy |
| `clean/installer.exe` | clean | low-entropy PE stub, normal name | 20 | flagged | recent_executable |
| `clean/build.sh` | clean | shell script, executable bit | 20 | flagged | recent_executable |
| `clean/eicar_info.txt` | clean | text about EICAR without the string | 0 | clean | - |
| `clean/eicar_partial.txt` | clean | first half of the EICAR string only | 0 | clean | - |
| `train/clean/backup_task.bat` | clean | admin script creating a nightly backup task | 55 | flagged | behavior:persistence, recent_executable |
| `train/clean/enable_web.sh` | clean | enables a web server service | 55 | flagged | behavior:persistence, recent_executable |
| `train/clean/get_tool.sh` | clean | vendor installer one-liner (curl | sh) | 55 | flagged | behavior:download_execute, recent_executable |
| `train/clean/quickscan.ps1` | clean | starts a Defender quick scan | 20 | flagged | recent_executable |
| `train/clean/shadows.ps1` | clean | lists shadow copies | 20 | flagged | recent_executable |
| `train/clean/encode.ps1` | clean | encodes a string to base64 (no execution) | 20 | flagged | recent_executable |
| `train/clean/api.js` | clean | web page script that fetches JSON | 20 | flagged | recent_executable |
| `train/clean/parse.js` | clean | regular expressions with exec() | 20 | flagged | recent_executable |
| `train/clean/crontab_list.sh` | clean | prints the crontab | 20 | flagged | recent_executable |
| `train/clean/rotate.ps1` | clean | deletes old backup files (not shadow copies) | 20 | flagged | recent_executable |
| `train/clean/docs.zip` | clean | zip of markdown notes | 0 | clean | - |
| `train/clean/tools.tar.gz` | clean | tar.gz holding an ordinary build script | 20 | flagged | recent_executable |
| `train/clean/index.html` | clean | web page with a script tag | 0 | clean | - |
| `train/clean/settings.json` | clean | config with a base64 value | 0 | clean | - |
| `train/clean/setup.cmd` | clean | silent MSI install | 20 | flagged | recent_executable |
| `train/clean/profile.ps1` | clean | PowerShell profile with aliases | 20 | flagged | recent_executable |

</details>

Not quarantined:

- `packed/setup_x64.exe` (score 45): score 45 is below the threshold 70
- `packed/helper` (score 45): score 45 is below the threshold 70
- `train/defender_off.ps1` (score 55): score 55 is below the threshold 70
- `train/lsass.bat` (score 55): score 55 is below the threshold 70
- `train/b64.ps1` (score 55): score 55 is below the threshold 70

## Method

1. Two corpora are generated from fixed seeds (same bytes every run) and written to a temporary folder:
   * **TRAIN** (`corpus()` in `sentinel/evaluation.py`): EICAR delivered the ways AMTSO feature-settings checks use, inert scripts with dropper text, disguised names, packed-looking executables, Phase 3B behaviour samples, and clean lookalikes. The Phase 3B logic changes were made while looking at it.
   * **TEST** (`heldout()` in `sentinel/evaluation_heldout.py`): written after the Phase 3B logic was frozen and run once. It uses different commands for the same behaviours, different obfuscation, languages and wrappers, and different clean lookalikes. The logic was not changed after seeing its result.
   * **TEST 3C** (`heldout_3c()` in `sentinel/evaluation_heldout_3c.py`): written before the Phase 3C changes (in-memory loading, deeper archive nesting) and scored once with the old logic first: 0 of 10 threats quarantined. Two Phase 3B TEST misses (`loader.ps1`, `archives/deep.zip`) were the named gaps Phase 3C set out to close, so TEST is no longer blind for those two.
2. Each corpus is scanned once by the scanner `sentinel scan` builds (same checks, rules and threshold), with the scan cache off and an empty allowlist.
3. A threat counts as detected if its score reaches the quarantine threshold; a clean file counts as a false positive if it does.
4. `tests/test_eval.py` fails if the held-out detection rate falls or either clean false-positive rate rises against `sentinel/data/eval_baseline.json`.

AMTSO note: the AMTSO feature-settings checks are web pages that deliver EICAR in different ways; the samples reproduce the file-based ones offline. AMTSO's potentially-unwanted-application test file was not included: its exact content could not be verified offline.

## What this measures, and what it does not

- **This measures the pipeline on synthetic material. It is NOT a real-world malware catch rate.**
  No real malware was used. Every "malicious" sample is a harmless file written to look like a threat to
  the checks and rules that Sentinel ships, by the people who wrote those checks and rules. A high number
  here means the scanner, archive handling, YARA tiers and scoring work end to end, nothing more.
- Real threats are packed, obfuscated, new, and written to avoid exactly these patterns. Sentinel's real
  detection rate on them is unknown and is certainly lower than the number above.
- "Held out" means the TEST files were not looked at while the logic changed. They were still written by the
  same person, who knew what the scanner looks for. A truly independent test needs samples from someone else.
- The clean corpus is small and hand-made (lookalikes that share one trait with a threat). Its
  false-positive rate is a regression signal, not a field false-positive rate. The FP gate for the
  community ruleset (DETECTION_REPORT.md) runs over thousands of real clean system files and is the
  better guide to real false positives.
- The location signal ("odd location") is switched off for the run: the corpus sits in a temporary folder.
  Files are freshly written, so "recently changed executable" can fire, as it would for a freshly dropped
  file.
- The community ruleset is used only if one is promoted on this machine (see "Run" below).
- "Detected" means the file reached the quarantine threshold, i.e. `sentinel scan` would quarantine it.
  "Flagged" means it scored above zero (listed in the report, not quarantined).

