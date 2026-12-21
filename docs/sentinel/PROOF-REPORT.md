# The Proof Report

A signed, tamper-evident monthly record of how Gleyde Sentinel watched a computer, which Gleyde can hand to a client,
partner, bank or insurer. It is **supporting records**, not a certificate. Gleyde's own machines use it first; other
offices can use it later in the same way.

**Status:** Built and Tested (simulated months, tamper tests, gap tests, privacy tests). **Not yet proven on real
machines**: no real month has been recorded, and the report key does not exist yet (see "What you need to do").

**Before anyone outside Gleyde sees one:** have an attorney read the wording (the PDF, this page and the "Limits"
lines in `sentinel/proof/model.py`).

## What it proves

If `sentinel proof verify` says PASS, then:

- **The report has not been changed** since it was signed. Every number, date and sentence in the PDF comes from the
  signed JSON, and the JSON's SHA-256 hash is signed.
- **It was signed by a particular key.** With `--trust <fingerprint>` it also proves the key is the one Gleyde gave
  you. Without `--trust` the verdict is "PASS (signer not pinned)": consistent, but could be from anyone.
- **The daily records are complete and in order** from the stated start hash to the stated end hash. Each record
  names the hash of the one before it, so a deleted, reordered or edited record breaks the chain. Each record is also
  signed by the machine's report key (key changes are followed through a record signed by the old key).
- **The summary matches the records.** The verifier recomputes coverage, gaps, counts, status, reasons and the
  whole "Limits of this report" section from the signed daily records. A report whose numbers were changed and then
  re-signed, even with the machine's own key, fails.
- **Months join up.** `--previous last-month.json` checks that this month starts exactly where last month ended.

## What it does NOT prove

These are printed in the report's "Limits of this report" section, which is generated from the records (it changes
when the facts change, and the verifier checks it was not trimmed).

- **It is not compliance.** Not HIPAA, SOC 2, PCI DSS, cyber-insurance or any other standard.
- **It does not prove no attack happened.** It shows what Sentinel recorded. There is no real-world detection rate;
  the scanner has only been measured on synthetic samples.
- **An administrator on the machine could forge records.** The key lives on the machine. Someone with admin rights
  could write a false history and sign it. Monthly anchoring (below) makes back-dating detectable from that point on.
  It cannot stop it before the first anchor.
- **The full audit log stays on the machine.** The report carries the audit log's head hash at each daily check and
  whether the log's integrity check passed that day. A verifier elsewhere checks the signed daily records, not the
  full log. A day the audit log failed its check is shown as a gap.
- **Times come from the machine's clock.** Days are UTC days.
- **Events near the month boundary** are counted in the daily record that follows them, so the last hours of a month
  can appear in the next month's report.
- **Build and review state**, whatever was true: whether the installed build was code-signed, whether signed
  updates were set up, whether an independent review was done (only as the operator states it in config).
- **Automatic-response mode** (off / dry run / live level) and **decoy attribution limits per OS**: on Windows only
  changes to a decoy are seen, not reads; on macOS and Windows the program is often unknown.
- **Whether a real alert delivery has been confirmed.** If it has not, the report says alerts may never have reached
  a person.

## What is recorded

Once a day (by the scheduler service), and when a service starts or stops, Sentinel appends a record to a
hash-chained, signed table (`proof_chain`), and an audit-log entry pointing at it. A daily record holds:

- the machine ID (random, not the computer name) and Sentinel version;
- which services were up: decoy watcher, file watcher, scheduler (a service that is switched off is "off", not "down");
- `sentinel doctor` PASS / WARN / FAIL counts;
- whether a real alert send was confirmed for each channel;
- whether the build was code-signed and whether an update key is installed;
- the audit log's head and whether its integrity check passed;
- settings: response mode, auto-quarantine, number of watched folders and decoys, office type, alert channels;
- counts since the last record (scans, files scanned, quarantines, decoy events, response incidents and actions,
  alerts by severity) and short events **without names or paths** (e.g. "a decoy file was modified (program
  identified)", "a file was quarantined (risk score 95)").

**Gaps.** A day is a gap if there is no daily record (machine off, Sentinel stopped, or records removed), if Sentinel
started but the daily check did not run (scheduler down), if a service was down at the daily check, or if the audit
log failed its integrity check that day. With `[proof] monitored_days = "weekdays"`, Saturdays and Sundays are not
expected and the report says so.

**Status** is "Monitored as expected" only if there are no gaps, the chain is intact, the last health check had no
FAIL, a real alert send is confirmed, and there were no decoy events or response actions. Otherwise it is "Needs
attention", with the reasons listed at the top.

## Two editions

- **Shareable** (default): no file names, paths, computer names, user names, client or patient names, or alert
  titles. The machine appears as its label (`[proof] machine_label`, e.g. "Front desk") or "Machine 1a2b3c4d".
- **Internal** (`--internal`): adds the computer name, the decoy paths and programs, quarantined file paths and alert
  titles. Marked INTERNAL on the PDF. **Do not send it outside Gleyde.** It verifies the same way, and the verifier
  says it is the internal edition. It cannot be put into a bundle.

## Generate

```
sudo sentinel proof generate --month 2026-11                 # shareable edition, PDF + JSON in <reports dir>/proof/
sudo sentinel proof generate --month 2026-11 --internal
sudo sentinel proof generate --month 2026-11 --out /some/folder
```

A month can be generated once it has started and before today. The current month gives a partial report up to the
start of today, and says so. The command verifies its own output and exits 1 if it does not verify.

Other commands:

```
sentinel proof status        # records, last daily record, key fingerprint
sudo sentinel proof record   # write a daily record now (normally the scheduler does this)
```

`sentinel doctor` warns if there is no report key, or if the last daily record is more than 26 hours old.

## Several machines

Each machine records and signs its own history. To combine them, copy each machine's **shareable JSON** for the same
month to one computer (USB stick, email; no network or fleet server needed) and run:

```
sentinel proof bundle front-desk.json billing.json --out ./2026-11
```

Each machine report is verified first; the bundle fails if any does not verify, if months differ, or if a machine
appears twice. The bundle is signed by the report key of the computer that makes it, and its verifier re-verifies
every machine inside it. A fleet view can be added later; the bundle does not depend on it.

## Send

Send **both** files: the PDF (for reading) and the JSON (for checking). The PDF on its own can be checked only by
comparing its verification code.

The PDF shows a short **verification code** (first 20 hex digits of the report hash) on page 1, and on the last page
the full hash, a QR code (`gleyde-proof:sha256:<hash>`), the key fingerprint and how to check it. The same hash is in
the PDF's metadata.

## Verify (any computer, offline)

```
sentinel proof verify proof-2026-11-front-desk-shareable.json --trust 4A87-771B-05B4-E3D6
sentinel proof verify proof-2026-11-front-desk-shareable.pdf          # checks the PDF against the JSON next to it
sentinel proof verify this-month.json --previous last-month.json
sentinel proof verify report.json --json                              # machine-readable result
```

It needs no config, database, network or key from the machine. It needs Gleyde Sentinel installed (or the
standalone bundle); the checking code is `sentinel/proof/verify.py` and uses only Python's standard library plus
`cryptography`. The output starts with **PASS** or **FAIL** and lists every reason, for example:

- `the report was edited after it was signed (its hash does not match)`
- `the report signature is not valid`
- `record 11: record(s) missing after record 10 (deleted, or the log was swapped)`
- `record 4: its contents were changed`
- `'counts.alerts_high' says 0 but the signed daily records give 4`
- `the record chain belongs to a different machine`
- `signed by key ..., which is not one of the keys you said to trust`

A PASS means the report is genuine and complete **by its own records**; read the Limits section for what that does
not cover.

## Anchoring (recommended each month)

Anchoring puts the month's hash somewhere the machine cannot later change, which is what makes back-dating
detectable.

```
sudo sentinel proof anchor proof-2026-11-front-desk-shareable.json
```

This:

1. **Emails the verification code and full hash** to the alert email recipients, through the normal alert
   transport. Until real email is proven, and always in tests, this is **dry-run**: it goes to
   `<data dir>/alerts/outbox.jsonl`, not to anyone. Keep these emails; a later report with a different hash for the
   same month is suspect.
2. **Writes an RFC 3161 timestamp request** (`.tsq`) next to the report. Sentinel does not send it: there is no
   free service we can rely on in the product. As a **manual step**, on any computer with `curl` and `openssl`:

   ```
   curl -sS -H "Content-Type: application/timestamp-query" --data-binary @report.tsq https://freetsa.org/tsr > report.tsr
   openssl ts -reply -in report.tsr -text                                    # shows the time and the hash
   curl -sSO https://freetsa.org/files/cacert.pem && curl -sSO https://freetsa.org/files/tsa.crt
   openssl ts -verify -in report.tsr -queryfile report.tsq -CAfile cacert.pem -untrusted tsa.crt
   ```

   Keep the `.tsr` with the report. FreeTSA is a free community service with no guarantees; any RFC 3161 service
   works the same way. This step has **not** been run against a real timestamp service from this project; the request
   file is checked with `openssl ts -query -text` in the tests.

## Key handling

The report-signing key is an **Ed25519 key, separate from the update-signing key** (and from the vault key). It
follows the same rules as the vault key:

- **Admin-only file**: `report-signing.key` in Sentinel's protected key folder, next to the service key: on Linux and
  macOS `/etc/gleyde-sentinel/` (mode 0600, owned by root), on Windows `C:\ProgramData\Gleyde Sentinel Keys\`
  (Administrators and SYSTEM only). If the file becomes readable by
  others, Sentinel stops signing with it and `sentinel doctor` reports FAIL.
- **Never in backups**: the key folder is outside the data folder, so `sentinel backup create` never includes it
  (tested). Back it up separately, as below.
- **History**: `report-keys.json` beside it lists every key's fingerprint and public key, with when each was retired.

Commands (all need root / Administrator):

```
sudo sentinel proof key generate                # once per machine; refuses to overwrite
sentinel proof key show                         # fingerprint, to give to whoever will verify
sudo sentinel proof key backup --out /media/usb/front-desk-report-key.pem    # encrypted with a passphrase (12+ chars)
sudo sentinel proof key restore /media/usb/front-desk-report-key.pem         # after reinstalling
sudo sentinel proof key rotate                  # new key; the change is recorded and signed by the old key
```

Rules:

1. Generate the key **on the machine itself**, as admin. Then make one encrypted backup to removable media and store
   it offline (a safe). Keep the passphrase somewhere separate.
2. Give the **fingerprint** (from `key show`) to anyone who will verify reports, on paper or in a separate message.
   They use it with `--trust`.
3. **Rotate** if the key may have been exposed, the machine changes hands, or once a year. Old reports still verify;
   new reports carry both keys and the signed hand-over. Tell verifiers the new fingerprint.
4. If the key is lost and there is no backup, run `key generate` again. Sentinel writes a "key replaced" record
   signed by the new key. Reports still verify, but the month shows **Needs attention** ("the report-signing key
   was replaced without the old key") and a Limits line, because nothing but the hash chain links the new key to
   the old one. Tell verifiers the new fingerprint.
5. Records made before the key existed are hash-chained but unsigned; the report counts them and says so.

## Configuration

```toml
[proof]
machine_label = "Front desk"       # shown in shareable reports instead of the computer name (max 60 chars)
monitored_days = "every day"       # or "weekdays"
independent_review = ""            # only when true, e.g. "Example Security Ltd, 2027-01"; printed as stated
```

## Where it lives in the code

- `sentinel/proof/chain.py`: daily and service records, the scheduler hook, privacy-safe event summaries.
- `sentinel/proof/model.py`: hashing, gaps, coverage, status and the generated Limits text (pure code, shared by the
  generator and the verifier).
- `sentinel/proof/verify.py`: the offline verifier.
- `sentinel/proof/report.py`, `pdf.py`, `keys.py`: build/sign/bundle/anchor, the PDF, key handling.
- `tests/test_proof_report.py`: 30-day simulation, tamper tests, gaps, privacy, Limits changes, keys, bundle, anchor.
