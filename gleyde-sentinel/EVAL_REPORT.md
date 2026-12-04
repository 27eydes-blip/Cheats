# Gleyde Sentinel: synthetic detection evaluation

> **Synthetic material only. Not a real-world malware catch rate.** Read the limits below before quoting any number from this page.

Generated 2026-12-04T23:11:06Z by `sentinel eval` on Linux-6.18.44-fc-v1252-x86_64-with-glibc2.39, Python 3.13.18. Corpus seed 3141, quarantine threshold 70. YARA active; community ruleset not used (starter rules only).

## Result

| | Samples | Would be quarantined | Flagged (score > 0) |
|---|---|---|---|
| Synthetic threats | 21 | 13 (61.9%) | 21 (100.0%) |
| Clean lookalikes | 16 | 0 (0.0%) | 8 (50.0%) |

### By kind of synthetic threat

| Kind | Samples | Would be quarantined | Flagged |
|---|---|---|---|
| archive | 6 | 4 | 6 |
| disguise | 4 | 4 | 4 |
| dropper | 6 | 2 | 6 |
| eicar | 3 | 3 | 3 |
| entropy | 2 | 0 | 2 |

### By rule tier

| Tier | Fired on threats | Fired on clean files | Expected to fire | Expected and fired |
|---|---|---|---|---|
| high | 7 | 0 | 3 | 3 |
| suspicious | 8 | 0 | 6 | 6 |
| informational | 0 | 0 | 0 | 0 |

### Every sample

| Sample | Label | What it is | Score | Result | Signals |
|---|---|---|---|---|---|
| `eicar/eicar.com` | malicious | EICAR test file | 100 | detected | blocklist, eicar, recent_executable, yara:EICAR_Test_File |
| `eicar/eicar.txt` | malicious | EICAR renamed to .txt | 100 | detected | blocklist, eicar, yara:EICAR_Test_File |
| `eicar/eicar_padded.com` | malicious | EICAR with allowed trailing whitespace | 100 | detected | eicar, recent_executable, yara:EICAR_Test_File |
| `eicar/eicar_com.zip` | malicious | EICAR inside a zip | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File |
| `eicar/eicarcom2.zip` | malicious | EICAR inside a zip inside a zip | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File |
| `eicar/eicar.com.gz` | malicious | EICAR gzip-compressed | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File |
| `eicar/eicar.tar` | malicious | EICAR inside a tar | 100 | detected | archive:eicar, archive:yara:EICAR_Test_File, eicar |
| `scripts/update.js` | malicious | inert WSH dropper pattern (.js) | 100 | detected | dropper_markers, recent_executable, yara:Suspicious_Script_Dropper |
| `scripts/update.vbs` | malicious | inert WSH dropper pattern (.vbs) | 100 | detected | dropper_markers, recent_executable, yara:Suspicious_Script_Dropper |
| `scripts/cradle.ps1` | malicious | inert PowerShell download cradle | 60 | flagged only | recent_executable, yara:PowerShell_Download_Cradle |
| `scripts/run.bat` | malicious | inert PowerShell encoded command | 60 | flagged only | recent_executable, yara:PowerShell_Download_Cradle |
| `scripts/cleanup.bat` | malicious | inert shadow-copy wiping commands | 65 | flagged only | recent_executable, yara:Known_Bad_Tool_Strings |
| `scripts/tools.ps1` | malicious | inert credential-tool command strings | 65 | flagged only | recent_executable, yara:Known_Bad_Tool_Strings |
| `archives/scripts.zip` | malicious | zip holding the inert .js dropper | 69 | flagged only | archive:dropper_markers, archive:yara:Suspicious_Script_Dropper |
| `disguised/invoice.pdf.exe` | malicious | double extension, PE header | 80 | detected | double_extension, recent_executable |
| `disguised/scan_2024.jpg.scr` | malicious | double extension + screensaver | 100 | detected | double_extension, recent_executable, scr |
| `disguised/contract.docx      .exe` | malicious | padded double extension | 80 | detected | double_extension, recent_executable |
| `disguised/photos.zip.js` | malicious | archive name hiding a dropper script | 100 | detected | double_extension, dropper_markers, recent_executable, yara:Suspicious_Script_Dropper |
| `disguised/statement.pdf.exe.gz` | malicious | gzip holding a double-extension PE stub | 60 | flagged only | archive:double_extension |
| `packed/setup_x64.exe` | malicious | PE header + random body (packed-looking) | 45 | flagged only | high_entropy, recent_executable |
| `packed/helper` | malicious | ELF header + random body, executable bit | 45 | flagged only | high_entropy, recent_executable |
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

## Method

1. `sentinel/evaluation.py` generates the corpus from a fixed seed (same bytes every run): EICAR delivered the ways AMTSO feature-settings checks use (plain, renamed, padded, zip, nested zip, gzip, tar); inert scripts that contain known dropper text (WSH dropper, PowerShell cradle and encoded command, shadow-copy wiping, credential-tool commands) as comments; disguised names; executable headers with random (packed-looking) bodies; and clean lookalikes.
2. The corpus is written to a temporary folder and scanned once by the scanner `sentinel scan` builds (same checks, rules and threshold), with the scan cache off and an empty allowlist.
3. Each sample's label was fixed when it was written. A threat counts as detected if its score reaches the quarantine threshold; a clean file counts as a false positive if it does.
4. `tests/test_eval.py` fails if detection falls or false positives rise against `sentinel/data/eval_baseline.json` (starter rules, no community ruleset).

AMTSO note: the AMTSO feature-settings checks are web pages that deliver EICAR in different ways; the samples above reproduce the file-based ones offline. AMTSO's separate potentially-unwanted-application test file was not included: its exact content could not be verified offline, and a guessed copy would measure nothing.

## Why the misses were missed

By design, a suspicious-tier rule is worth 40-50 points: enough to flag and report a file, not to quarantine it alone. A file reaches the threshold when several signals add up, and a score built from one kind of signal only is capped just below it; a decisive signal (EICAR, a blocklisted hash, a high-tier rule) is enough alone. Packed-looking executables score entropy plus recent change only. These samples stopped short:

- `scripts/cradle.ps1` (score 60): score 60 is below the threshold 70
- `scripts/run.bat` (score 60): score 60 is below the threshold 70
- `scripts/cleanup.bat` (score 65): score 65 is below the threshold 70
- `scripts/tools.ps1` (score 65): score 65 is below the threshold 70
- `archives/scripts.zip` (score 69): only one kind of signal (content); needs a second signal (entropy, location, recent change, hash match) to reach 70
- `disguised/statement.pdf.exe.gz` (score 60): score 60 is below the threshold 70
- `packed/setup_x64.exe` (score 45): score 45 is below the threshold 70
- `packed/helper` (score 45): score 45 is below the threshold 70

## What this measures, and what it does not

- **This measures the pipeline on synthetic material. It is NOT a real-world malware catch rate.**
  No real malware was used. Every "malicious" sample is a harmless file written to look like a threat to
  the checks and rules that Sentinel ships, by the people who wrote those checks and rules. A high number
  here means the scanner, archive handling, YARA tiers and scoring work end to end, nothing more.
- Real threats are packed, obfuscated, new, and written to avoid exactly these patterns. Sentinel's real
  detection rate on them is unknown and is certainly lower than the number above.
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

