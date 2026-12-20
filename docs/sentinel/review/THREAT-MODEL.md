# Threat model (summary for the reviewer)

The full model is [THREAT_MODEL.md](../../../gleyde-sentinel/docs/THREAT_MODEL.md). This page is the short form plus
what changed with the decoy, response, reporting and release work.

## Who uses it

Small offices (accounting, medical/dental, legal, general) with no IT staff, or a part-time IT person or MSP. The
office manager reads the alerts and the monthly report; an IT contact installs it.

## What we protect

1. The office's files: early warning of ransomware-like activity (decoys) and, optionally, limiting the damage.
2. The integrity of Sentinel's own record: alerts, audit log, configuration.
3. Secrets Sentinel holds: vault key, alert credentials.
4. The machine itself: Sentinel runs as root, so it must not become a way to get root.
5. The update channel: no unsigned code installed by the updater.

## Attackers we consider

| Attacker | Can | We aim to |
|---|---|---|
| Ransomware / commodity malware running as the logged-in user | read/write that user's files, run programs, rename itself | notice (decoys, scans), alert fast, optionally stop the process or isolate the machine |
| A curious or malicious local user (no admin) | create links/junctions, race file operations, name processes anything, open decoys | not gain root through Sentinel; not silence it without it showing; not trigger destructive responses on purpose |
| Someone on the local network | reach listening ports | find nothing listening (dashboard is loopback only) |
| An attacker on the internet path to alert/update providers | observe or tamper with traffic | TLS everywhere; signed update manifests |
| Someone who steals a backup or a quarantined file | read files | encrypted at rest with keys stored elsewhere |

## Out of scope (stated in the product docs too)

- A malicious **administrator** on the same machine, or malware that already has admin/root. It can stop Sentinel,
  read the keys and rewrite the record; off-machine anchors only make this visible afterwards.
- Preventing every infection. Sentinel is a tripwire and scanner, not an antivirus engine or EDR; the response is
  **tripwire-based** and acts only after files have started changing.
- Kernel-level rootkits, firmware, phishing, cloud accounts.

## New since the first review, worth a hard look

- **Response engine (off by default).** New risk: a local user who can make decoys trip *and* create mass file
  changes could make Sentinel isolate the machine (denial of service) or kill a process the user started.
  Mitigations: two independent signals required, never-kill lists by name and path, cooldown, dry-run default,
  alert-first, one-command undo, everything audited. See [RESPONSE.md](../RESPONSE.md).
- **Decoy attribution** trusts what the OS reports (fanotify PID, open-file tables); on macOS/Windows the program is
  often unknown and the alert says so.
- **Test sends** put a random confirmation code in the message; typing it back (`sentinel alerts confirm`) only
  proves that a person received it. The code is not a credential.
- **Release signing** moved from "documented" to "tooling exists"; the key itself still does not.
- **Field soak** stores samples locally; `soak crash-test` kills a Sentinel service on purpose (asks first).
