# Fleet check-in (optional, off by default)

One Gleyde Sentinel install per client PC, one fleet server for the technician. Each PC sends a
small signed status message every 15 minutes. The Fleet page shows every machine, and machines that
stop checking in turn red and raise an alert.

## What a check-in contains

Exactly what `sentinel fleet checkin --print` shows. It is built from a whitelist:

* Sentinel version and the overall OK flag
* watcher states (canary, file watcher, scheduler): `up` / `down` / `not_deployed`
* the last scan's start and finish times, whether it completed, and its counts (files, flagged,
  quarantined, errors)
* open-alert counts by severity
* quarantine key state (`ok` / `missing` / `blocked` / `error`) and where it comes from (`env` /
  `keychain`). Never the key.
* active ruleset version and rule count
* doctor PASS/WARN/FAIL counts and the ids of failing and warning checks (`key`, `service.canary`, ...)
* client id and machine label
* (3C) the audit log's state: whether its chain verifies, the number of entries, and the newest entry's id
  and the first 16 hex characters of its hash. The fleet server keeps these, so it holds a copy of the chain
  head outside the client machine. A head that goes backwards or changes for the same id means the log was
  rewritten.

It contains no file names, paths, alert titles, command lines, file contents, keys or credentials. The
server rebuilds the payload from the same whitelist before storing it, so extra fields are dropped
on both sides.

## Set-up

1. On the fleet server machine:
   ```sh
   sentinel fleet-server --set-password          # the Fleet page login (argon2, like the dashboard)
   sentinel users --fleet totp admin             # (3C) two-factor login; prints recovery codes once
   sentinel users --fleet add viewer --role readonly
   ```
   Keep it on `127.0.0.1` behind a TLS reverse proxy (Caddy, nginx), and put the proxy's public
   name in the config:
   ```toml
   [fleet_server]
   allowed_hosts = ["fleet.example.com"]
   stale_minutes = 45
   ```
   Or let it serve TLS itself (`host`, `tls_certfile`, `tls_keyfile`). It refuses a non-loopback
   address without TLS. Configure `[alerts]` on the server as usual for the stale-machine alerts.
2. For each client: `sentinel fleet new-secret` prints a random secret once. Set it
   * on the fleet server as `GLEYDE_FLEET_SECRET_<CLIENT_ID>` (upper case, `-` as `_`), and
   * on every PC of that client as `GLEYDE_FLEET_SECRET`, for the scheduler service.
3. On each client PC:
   ```toml
   [fleet]
   enabled = true
   url = "https://fleet.example.com/api/checkin"
   client_id = "acme-dental"      # optional; default: made from [client] name
   ```
   Then `sentinel fleet checkin` once to test it, and `sentinel doctor` (it has a "Fleet check-in" line).

## How a check-in is protected

| Threat | Protection |
|---|---|
| Someone sends fake status for a client | HMAC-SHA256 over the raw body with the client's secret. Unknown client and bad signature get the same 401. |
| A captured message is sent again | Each message has a timestamp and a random nonce, both covered by the HMAC. The server refuses timestamps more than `max_skew_seconds` (300) from its clock and nonces it has seen in that window. |
| Eavesdropping | `https://` is required. Plain `http://` is accepted only for localhost. |
| Oversized or malformed bodies | `max_body_bytes` (16 KiB), enforced while streaming. Client id format is checked before parsing. JSON is parsed only after the signature verifies. |
| Hostile values (HTML, control characters, bidi overrides, huge numbers) | Whitelist rebuild with type, length and range limits. Machine labels are reduced to letters, digits and `. _ ( ) ' -`. The Fleet page escapes everything anyway. |
| Browser attacks on the Fleet page | Same as the dashboard: login, server-side sessions, SameSite=Strict cookies, CSRF token and same-origin check on every POST, Host-header allowlist, CSP and frame denial. |

## What has NOT been verified

* **Nothing has been sent over the real internet.** Tests run the server in-process with a mocked
  network. One manual run used real HTTP on `127.0.0.1` (a check-in stored, a wrong secret refused with
  401, the page behind login, a bad Host refused). TLS, reverse proxies, NAT, corporate proxies and
  clock drift on real client PCs are untested.
* The server keeps only the latest check-in per machine: no history and no trend graphs.
* One shared password for the Fleet page. No per-technician accounts and no 2FA.
* Secrets are long-lived until you rotate them. To rotate: set the new value on the server and on the
  client's PCs.
