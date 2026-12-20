# Code signing and update signing

**Status today:** nothing is signed. The CI build has the signing steps ready, and they skip cleanly
because the repository has no signing secrets. The bundled update key file
(`sentinel/data/update_keys.txt`) is empty, so `sentinel update check` reports that updates are not
configured.

Everything below is for a maintainer to do once, by hand. It costs money, and it involves identity checks
that only the business can pass. None of it can be automated from this repository, and no private key
should ever be committed to it.

## Why sign

- **Windows**: unsigned executables trigger SmartScreen ("Windows protected your PC"), and some antivirus
  products treat them with more suspicion. An Authenticode signature with a timestamp shows the publisher's
  name. SmartScreen reputation still has to build up over time, or comes immediately with an EV certificate.
- **macOS**: Gatekeeper blocks unsigned, un-notarised downloads. A Developer ID signature plus notarisation
  lets the bundle run without the right-click-Open workaround.
- **Linux**: there is no OS-level code-signing gate. The SHA-256 file and the signed update manifest cover
  integrity.

## Windows: Authenticode certificate

1. **Choose a certificate type.**
   - An OV (organisation validated) code-signing certificate costs roughly US$200 to 500 a year.
   - EV (extended validation) costs more, but gets immediate SmartScreen reputation.
   - Since June 2023, CA/Browser Forum rules require the private key on a hardware token or in a cloud HSM.
     A plain `.pfx` file is no longer issued for new certificates.
2. **Buy from a CA** (DigiCert, Sectigo, GlobalSign, SSL.com and others). The CA verifies the business:
   - its legal registration;
   - its address and phone number, often through a public directory;
   - a call-back.

   This takes days to weeks. The name on the certificate is what Windows shows to users.
3. **Pick how CI signs.** A hardware token cannot be plugged into a hosted runner. The options are:
   - **Cloud signing.** Examples are SSL.com eSigner, DigiCert KeyLocker, Azure Trusted Signing, and Google
     Cloud KMS with jsign. Replace the "Sign (Windows)" step with the provider's documented signing command
     or GitHub Action, using API credentials stored as repository secrets.
   - **Legacy `.pfx`** (older certificates only). Base64-encode it and store it as the repository secret
     `WINDOWS_SIGNING_PFX_BASE64`, with its password as `WINDOWS_SIGNING_PFX_PASSWORD`. The existing step
     then signs every `.exe` with SHA-256 and an RFC 3161 timestamp, verifies the signatures, and deletes the
     temporary file.
4. Restrict who can change the workflow, and use a protected GitHub Environment for release builds. Anyone
   who can edit the workflow on a branch that receives the secrets can sign with them.

## macOS: Developer ID and notarisation

1. **Join the Apple Developer Program** as an organisation (US$99 a year). This needs a D-U-N-S number;
   Apple verifies the business.
2. **Create a Developer ID Application certificate** in the developer portal, and export it with its
   private key as a `.p12` file.
3. **Add the repository secrets:**
   - `MACOS_SIGNING_P12_BASE64`: the base64 of the `.p12` file;
   - `MACOS_SIGNING_P12_PASSWORD`: its password;
   - `MACOS_SIGNING_IDENTITY`: for example `Developer ID Application: Example Ltd (TEAMID1234)`.

   The CI step imports the certificate into a temporary keychain, which is deleted afterwards. It signs
   every `.dylib` and `.so` file, then the `sentinel` executable, with the hardened runtime and a secure
   timestamp, and then verifies the result.
4. **Set up notarisation.** Create an app-specific password for an Apple ID on the team, then add these
   secrets:
   - `MACOS_NOTARY_APPLE_ID`;
   - `MACOS_NOTARY_TEAM_ID`;
   - `MACOS_NOTARY_PASSWORD`.

   CI submits the signed folder with `notarytool` and waits. A command-line bundle in a tar.gz cannot be
   stapled, so Gatekeeper checks the notarisation online the first time the bundle runs.
5. PyInstaller bundles may need entitlements, for example
   `com.apple.security.cs.allow-unsigned-executable-memory`, if the hardened runtime blocks them. Test the
   signed build on a clean Mac before relying on it.

## Update manifest key (Ed25519)

`sentinel update check` and `update apply` trust only the public keys listed in
`sentinel/data/update_keys.txt`.

1. **Generate the key pair offline**, on a machine that never runs CI:

   ```
   python tools/release_sign.py generate-key --out /media/usb/update-signing.key
   ```

   It asks for a passphrase twice (at least 12 characters; never on the command line), writes an encrypted PKCS8
   PEM with mode 600, refuses to overwrite an existing key, and prints the public key line for step 3.
   Try the whole flow first with a throwaway key: `python tools/release_sign.py rehearse`.

2. **Store the private key safely.** Keep `update-signing.key` and its passphrase offline: for example on an
   encrypted USB stick in a safe, plus a second copy elsewhere. Do not put it in the repository or in CI
   secrets unless releases are signed in CI on purpose.
3. **Publish the public key in the app.** Add the printed public key, one line, to
   `sentinel/data/update_keys.txt` and release a build that contains it. Only builds carrying the key can
   verify manifests.
4. **For each release:**
   1. Download the archives **and their `.sha256` files** from the same CI run.
   2. On the offline machine:

      ```
      python tools/release_sign.py sign --key /media/usb/update-signing.key --version 0.2.0 \
          --base-url https://downloads.example.com/sentinel/0.2.0/ --out release/ dist/*.tar.gz dist/*.zip
      ```

      It checks each archive against its CI `.sha256` (a swapped or corrupted download is refused), refuses a key
      whose public half is not in `update_keys.txt`, writes `manifest.json` + `manifest.json.sig` (expiry 75 days
      by default) and `SHA256SUMS` + `SHA256SUMS.sig`, and verifies its own output with the product's code first.
   3. Check it: `python tools/verify_release.py release/ dist/`.
   4. Upload the archives, then `manifest.json` and `manifest.json.sig` next to each other.
   5. Re-sign before the `expires` date, even with no new release. An expired manifest is rejected, which
      stops an attacker from replaying an old one for ever.

   (`tools/sign_manifest.py` is the older, smaller version of step 2 and still works.)
5. **Rotation:**
   1. Add the new public key alongside the old one.
   2. Ship that build.
   3. Switch signing to the new key.
   4. Remove the old public key in a later build.

   If the private key leaks, remove its public key in an emergency release. Builds still in the field
   continue to trust it until they are updated: that is the limit of key pinning.

## Switching signing on (the order matters)

Everything is wired in and **off**: with no secrets the CI build signs nothing and says so in its "Signing
status" step. `python tools/release_readiness.py --github` lists what is still missing.

1. Buy the Windows certificate and get the Apple Developer ID (above). Add the GitHub secrets
   `WINDOWS_SIGNING_PFX_BASE64`, `WINDOWS_SIGNING_PFX_PASSWORD`, `MACOS_SIGNING_P12_BASE64`,
   `MACOS_SIGNING_P12_PASSWORD`, `MACOS_SIGNING_IDENTITY`, `MACOS_NOTARY_APPLE_ID`, `MACOS_NOTARY_TEAM_ID`,
   `MACOS_NOTARY_PASSWORD`.
2. Run the workflow by hand (Actions > gleyde-sentinel > Run workflow). Check the build job logs: `signtool verify`
   on Windows; `codesign --verify`, the printed entitlements and the notarization status `Accepted` on macOS (the step fails on anything else and prints Apple's log).
3. Only then set the repository **variable** `GLEYDE_REQUIRE_SIGNING` to `true`. From then on a Windows or macOS
   build without its signing secrets **fails** instead of quietly producing an unsigned bundle.
4. Make the release key (above), add its public line to `update_keys.txt`, ship that build, and from the next
   release on sign manifests with `tools/release_sign.py`.

The macOS main executable is signed with `packaging/macos/entitlements.plist` (hardened-runtime exceptions the
PyInstaller bootloader needs: unsigned executable memory, library validation off). If notarization or the first
launch fails, that file is the first place to look.

**Alternative for Windows, untested:** Azure Trusted Signing (Microsoft's hosted signing service) avoids holding a
PFX at all. It would replace the "Sign (Windows, Authenticode)" step with Microsoft's signing action and an Azure
login; nothing for it is built here.

## What the client sees

Without signing, Windows and macOS will warn about the downloaded bundle. The install scripts verify the
SHA-256 file, which catches a corrupted or swapped archive *if* the `.sha256` comes from a trusted place.
Signing moves that trust to the OS and the certificate authority. It does not make Sentinel more correct,
only more verifiably *from us*.
