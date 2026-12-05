# Release process: the offline signing key and a signed release

Status: **no release signing key exists yet.** `sentinel/data/update_keys.txt` ships empty, so every build
says "updates are not configured" and never fetches anything. This page is what a maintainer does to change
that. Nothing here is automated in CI on purpose: CI only ever uses a throwaway key that dies with the runner
(the `update path` job, `packaging/update_e2e.py`).

## What CI proves (and what it does not)

The `update path / <os>` jobs build an old and a new release, install the old one with its services through
the real installer, publish the new one with a manifest signed by a **throwaway** key on `https://localhost`
(throwaway TLS CA), and then run, on the installed build:

1. `sentinel update check` (signed manifest over TLS: newer version found),
2. `sentinel update apply --yes` (download, size and SHA-256 against the signed manifest, unpack into
   `<install dir>/releases/<version>/`, switch `<install dir>/current`, restart the services on it),
3. the new version runs: the base executable, the `sentinel` launcher on PATH and all three services,
4. `sentinel update rollback`: the old version runs again, services included,
5. a manifest changed after signing and an update server whose certificate is not trusted are both refused.

It does not prove the real key's custody, the real download host, or code-signing (see SIGNING.md).

## How an installed build updates

The installers put the bundle in the install folder (`/opt/gleyde-sentinel`, `C:\Program Files\Gleyde
Sentinel`): that is the **base** release. `update apply` never touches it; new releases go next to it in
`releases/<version>/`, and the one-line `current` file names the active folder. The base executable, which
the launcher, PATH and the services start, hands every run to the release `current` names (only folders under
`releases/` are ever followed). After `apply` and `rollback`, the services are stopped and re-created on the
active release (`sentinel service reinstall`). Re-running the installer with a newer archive replaces the
base and drops `releases/`.

## 1. Create the release signing key (once, offline)

On a machine that is **not** a build server and is not connected while you do this:

```python
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization
import base64, getpass
k = Ed25519PrivateKey.generate()
pw = getpass.getpass("new passphrase (long): ").encode()
open("update-signing.key", "wb").write(k.private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
    serialization.BestAvailableEncryption(pw)))
print(base64.b64encode(k.public_key().public_bytes(
    serialization.Encoding.Raw, serialization.PublicFormat.Raw)).decode())
```

- Keep `update-signing.key` on encrypted removable media, with a second copy in a different place. Keep the
  passphrase separately (a password manager the build systems cannot reach).
- **The private key never goes into the repository, a CI secret, a cloud drive or an email.** If it ever
  does, treat it as leaked (see Rotation).
- Write down the public key's first and last 8 characters on paper next to the key's location.

## 2. Ship the public key

Add the printed public key, one line, to `sentinel/data/update_keys.txt` (with a `#` comment naming the date)
in a normal reviewed commit, and release that build the usual way (install scripts + `.sha256`). Only
builds that carry the key can verify manifests; older builds must be reinstalled once.

## 3. Publish a signed release

1. Bump `__version__` in `sentinel/__init__.py`; tag; let CI build the archives and `.sha256` files.
2. Download the archives from CI, check their SHA-256 against the CI log.
3. Upload them to the download host (HTTPS only), for example `https://downloads.example.com/sentinel/0.2.0/`.
4. On the offline signing machine, with the archives copied over:

   ```
   python tools/sign_manifest.py --key /media/usb/update-signing.key --version 0.2.0 \
       --base-url https://downloads.example.com/sentinel/0.2.0/ gleyde-sentinel-0.2.0-*.tar.gz gleyde-sentinel-0.2.0-*.zip
   ```

   It asks for the passphrase on the terminal and writes `manifest.json` and `manifest.json.sig`.
5. Copy both files back and publish them next to each other at the URL the clients have in
   `[update] manifest_url`.
6. On a test machine pointed at it: `sentinel update check`, then `sentinel update apply --yes`,
   `sentinel --version`, `sentinel doctor`, `sentinel update rollback`.
7. **Re-sign before `expires`** (75 days by default) even with no new release: clients reject an expired
   manifest, which is what stops an old manifest being replayed for ever.

## Rotation and compromise

- Planned rotation: add the new public key next to the old one, ship that build, switch signing to the new
  key, remove the old public key in a later build.
- Leaked key: release an emergency build without that public key (through the installers, not through the
  update channel the attacker can now sign for), and tell every client to reinstall. Builds in the field keep
  trusting the leaked key until they are reinstalled: that is the limit of key pinning.
