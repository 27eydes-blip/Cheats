# Keys, secrets and the vault

Every secret Sentinel uses, where it lives, who can read it, and what happens if it leaks.

| Secret | Purpose | Where it lives | Readable by | If it leaks |
|---|---|---|---|---|
| Vault key (Fernet) | Encrypts quarantined files | OS keychain (desktop), or the service key file `/etc/gleyde-sentinel/quarantine.key` / `%ProgramData%\Gleyde Sentinel Keys\quarantine.key`, or `$GLEYDE_QUARANTINE_KEY` for one-off commands | root / SYSTEM, Administrators; the keychain's owner | Quarantined files can be decrypted (they are suspected malware plus false positives, which may be real documents) |
| Audit HMAC key | Keys the audit hash chain and head anchor; keys the config-integrity hash | `<data_dir>/local.key`, mode 0600 | the data folder's owner (root for services) | Audit log and config hash can be rewritten without detection on the machine (the off-machine anchor still shows it) |
| Alert credentials (SMTP user/password, SendGrid key, Twilio SID/token) | Sending alerts | `credentials.env` beside the service key (root/Admin only), written by `sentinel alerts install-credentials`; or environment variables for one-off commands | root / SYSTEM, Administrators | Someone can send email/SMS as the office; rotate at the provider |
| Dashboard passwords | Login | argon2id hashes in the database | — (hash only) | Offline guessing against argon2id |
| TOTP secrets, recovery codes | Two-factor | database (TOTP secret); recovery codes hashed (HMAC) | root / data-folder owner | 2FA can be bypassed by someone who already has the database |
| Session tokens | Dashboard sessions | cookie (HttpOnly, SameSite=Strict); only the hash is stored | — | — |
| Fleet secret | HMAC on check-ins | config / credentials (per client, **not per machine**: finding #11) | root | One machine can report as another of the same client |
| Update public key(s) | Verify update manifests | `sentinel/data/update_keys.txt`, shipped in the build | everyone (public) | — (public by design) |
| **Release signing key** (Ed25519, private) | Signs update manifests and SHA256SUMS | **Offline only**: an encrypted PEM made by `tools/release_sign.py generate-key`, passphrase-protected, on a USB key kept off any networked machine. **Does not exist yet** | whoever holds the USB key and passphrase | An attacker who also controls the update URL could push malware to every install. Recovery: ship a build with a new key, revoke the old (documented in SIGNING.md) |
| Code-signing certificates (Authenticode PFX, Apple Developer ID P12, notary password) | Sign the Windows/macOS builds | GitHub Actions secrets only. **Do not exist yet** | GitHub Actions on this repository; repository admins | Malware could be signed as Gleyde; revoke with the CA / Apple |

## The vault in more detail

- Fernet (AES-128-CBC + HMAC-SHA256) per file; the plaintext SHA-256 is stored and checked before restore.
- Writes are atomic and fsynced with crash recovery (chaos-tested at named crash points: `sentinel/chaos.py`).
- The key fingerprint is recorded in the database; a different key is refused loudly instead of producing files
  nobody can open. If no key is available, auto-quarantine is **blocked** and the dashboard and doctor say so.
- Key lookup order and why it is that way: the docstring of `gleyde-sentinel/sentinel/keystore.py`.

## What we would like checked

- That no code path writes any of the above to logs, alert text, reports or the database in clear (there is a
  redactor, `sentinel/alerts/redact.py`; the tests feed it real-shaped credentials).
- The Windows ACL handling of the key folder (`_secure_folder` uses `icacls`); ownership is not re-checked at load on
  Windows (finding #6b).
- That `tools/release_sign.py` cannot be talked into signing with an unlisted key or archives that don't match the
  CI checksums, and that `verify_release.py` rejects every tampering we haven't thought of.
- Backups (`sentinel/backup.py`): scrypt parameters are whitelisted; is the format otherwise sound?

More detail: [SECURITY-REVIEW.md §2-3](../SECURITY-REVIEW.md), [SIGNING.md](../../../gleyde-sentinel/docs/SIGNING.md),
[DATA_HANDLING.md](../../../gleyde-sentinel/docs/DATA_HANDLING.md).
