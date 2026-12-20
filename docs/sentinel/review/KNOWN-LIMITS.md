# Known limits and open findings

Everything below is already known to us. Severity is our own estimate; please challenge it.

## Open security findings (from the internal review)

| # | Severity | What | Why it is still open |
|---|---|---|---|
| 6b | Medium | Windows: vault folder pinning is a real-path re-check, not a descriptor (`dir_fd` does not exist there); the service key file's owner/ACL is not checked at load | Needs Win32 handle-based code (`CreateFile` + `GetFinalPathNameByHandle`); not built or tested on a real PC |
| 13 | Medium (process) | No dependency lockfile with hashes; GitHub Actions pinned by tag; dependency audit only on push | Planned before paid release |
| 11 | Low | Fleet secret is per client, not per machine | Fleet is off by default |
| 12b | Low | Website checks run as root and will fetch internal addresses if a domain resolves to one | Admin adds domains; the scheduler should drop root |
| 15 | Low | Recovery-code HMAC key can fall back to empty; DB file 0644 inside a 0700 folder; config can redirect SendGrid/Twilio URLs | Partly fixed |
| 16 | Low (perf) | Fleet check-in re-verifies the whole audit chain each time | Off by default |

Details: [SECURITY-REVIEW.md](../SECURITY-REVIEW.md) and [SECURITY_FINDINGS.md](../../../gleyde-sentinel/docs/SECURITY_FINDINGS.md).

## Detection and response limits

- **Windows decoys catch changes, not reads.** ReadDirectoryChangesW reports writes, renames and deletes. Ransomware
  that reads a decoy without changing it is not seen there until it writes. ([DECOYS.md](../DECOYS.md))
- **Who touched a decoy:** usually named on Linux (fanotify, root); often unknown on macOS and Windows. Alerts say which.
- **The response engine acts after encryption has started.** In tests with synthetic ransomware it stopped the process
  after 8-33 of ~150 files. Files changed before that are snapshotted (level 2+) but may already be encrypted.
  It is not a blocker. ([RESPONSE.md](../RESPONSE.md))
- **Isolation needs admin and is not tested on real Windows or macOS PCs.** The Linux ruleset is syntax-checked
  with `nft -c` (check only) in the tests; Windows `netsh` and macOS `pfctl` command lines are unit-tested against stand-ins.
- **The scanner is heuristics + YARA**, not a commercial AV engine. Detection numbers come from synthetic and
  held-out test sets, not live malware.

## Release and operations limits

- **Nothing is code-signed yet.** The CI steps and `tools/release_sign.py` are ready; certificates and the release key
  do not exist. Windows SmartScreen and macOS Gatekeeper will warn on the current builds.
- **Automatic updates are off** until a release key's public half is in `update_keys.txt`.
- **No real alert has been sent from this codebase yet** (by rule, only local stand-in servers were used). The path is
  built and `sentinel doctor` warns until a real test send is confirmed.
- **No field soak on real office PCs yet.** CI soaks (30 min, 2 h) passed on runners. The 2-week harness exists
  (`sentinel soak`) but has not been run on a real machine.
- **"Supporting records"** in the monthly report are records, not compliance; the report says so.

## Things we have not looked at

- The marketing website, Cloudflare configuration and any AI chat backend, beyond what they claim about Sentinel.
- Physical attacks, cold-boot, stolen-laptop scenarios beyond encryption at rest.
- Accessibility and localisation of alerts and reports.
