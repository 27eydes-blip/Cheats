# Caller dashboard: Cloudflare Access setup

The caller dashboard lives at `https://gleyde.com/caller/` and its API at `https://gleyde.com/api/caller/…`.
Two locks protect it:

1. **Cloudflare Access** (set up below) stops anyone who isn't on the allowlist before they reach the site.
2. **The dashboard's own code** checks the Access sign-in token on every request (signature, audience,
   expiry). If Access is missing, misconfigured or switched off, the dashboard **refuses everyone**
   (it "fails closed"). It never falls open.

You need both. Allow about 20 minutes.

---

## Before you start

- A Cloudflare account with the `gleyde.com` zone and the `gleyde-security` Pages project.
- Zero Trust turned on (Cloudflare dashboard → **Zero Trust**). The free plan covers up to 50 users.
  The first time, Cloudflare asks you to pick a **team name**, for example `gleyde`. Your **team domain**
  is then `gleyde.cloudflareaccess.com`.
- The list of caller email addresses.

---

## Step 1: Choose how callers sign in (login methods)

Zero Trust → **Settings → Authentication → Login methods**.

- **One-time PIN** is on by default. Callers type their email, get a 6-digit code and type it in.
  Nothing to install. This is the simplest choice.
- **Google** (optional): **Add new → Google**, follow the on-screen steps to create the OAuth client in
  Google Cloud, then click **Test**. Use this if your callers have Google or Google Workspace accounts.

**About 2FA.** A one-time PIN already proves the caller controls their inbox. For a real second factor:

- With **Google**: require 2-Step Verification on the Google accounts (Workspace admin → Security →
  2-Step Verification → Enforce).
- Or, in the policy in Step 3, add a **Require → Authentication method → `mfa`** rule. This works only
  with login methods that report MFA, such as Google Workspace, Okta or Entra ID. A one-time PIN does
  not report it, so don't add this rule if callers sign in with PINs, or they'll be locked out.

## Step 2: Create the Access application

Zero Trust → **Access → Applications → Add an application → Self-hosted**.

| Field | Value |
|---|---|
| Application name | `Gleyde Caller` |
| Session duration | **8 hours** (one working day). Use 2 hours for a tighter setting. |
| Public hostname 1 | Domain `gleyde.com`, path `caller` |
| Public hostname 2 | Domain `gleyde.com`, path `api/caller` |

**Both paths are required.** The page and its API are separate URLs. Access treats a path as a prefix,
so `caller` also covers `caller/` and everything under it.

If `www.gleyde.com` also serves the site, add the same two paths for `www.gleyde.com`. The same goes for
`gleyde-security.pages.dev`; see "Lock the pages.dev address" below.

Under **Login methods**, tick only the methods you chose in Step 1. Turn on **Instant Auth** if there's
just one, so callers skip the chooser.

Leave the other settings at their defaults. Then go **Next** to the policy.

## Step 3: The allowlist policy

| Field | Value |
|---|---|
| Policy name | `Callers` |
| Action | **Allow** |
| Session duration | Same as the application |
| Include | **Emails** → each caller's address, plus `sammy@gleyde.com` |

Optional, if you added Google with enforced 2-Step Verification: **Require → Login Methods → Google**.

Add nobody else. **Do not** use "Everyone", and don't use "Emails ending in" for a domain where people
you don't control can get an address.

Save the application.

## Step 4: Copy the two values the code needs

1. **AUD tag**: Access → Applications → `Gleyde Caller` → **Configure** → **Overview** (or the
   **Basic information** tab). Copy **Application Audience (AUD) Tag**, a 64-character code.
2. **Team domain**: Zero Trust → **Settings → Custom pages** (or Settings → General). It looks like
   `gleyde.cloudflareaccess.com`. Copy it without `https://`.

Neither one is a secret, but keep them exact.

## Step 5: Set the dashboard's settings in the Pages project

Workers & Pages → `gleyde-security` → **Settings → Variables and Secrets**. Set these for **Production**
(and **Preview** only if you also protect preview URLs with Access).

| Name | Type | Value |
|---|---|---|
| `CF_ACCESS_TEAM_DOMAIN` | Text | `gleyde.cloudflareaccess.com` (your team domain from Step 4) |
| `CF_ACCESS_AUD` | Text | the AUD tag from Step 4 |
| `CALLER_ADMIN_EMAILS` | Text | `sammy@gleyde.com` (comma-separate several) |
| `CALLER_CSRF_SECRET` | **Secret** | a new long random string (see below) |
| `CALLER_TIMEZONE` | Text | optional; default `America/New_York` |
| `PRACTICE_DAILY_CAP` | Text | practice mode: model calls per caller per day, 1 to 500 (suggested `40`) |
| `PRACTICE_MONTHLY_CAP` | Text | practice mode: model calls for the whole team per month (suggested `1500`) |

Practice mode reuses the site's existing `ANTHROPIC_API_KEY` secret. It stays **off** (and says so)
until the key **and both caps** are set: it never runs without a spending limit. Each line a caller
says and each score is one model call. At the suggested caps the worst case is roughly $150 a month;
real use is usually far less. Transcripts are never stored.

To make the CSRF secret, run this on your own computer and paste the output straight into the dashboard:

```bash
openssl rand -base64 48
```

Don't save it anywhere else, and don't paste it into chat or email. **Never set `CALLER_DEV_EMAIL` in
production.** The code ignores it outside localhost anyway, but it doesn't belong there.

Then the database (also listed in "Needs you" in the README):

```bash
npx wrangler d1 create gleyde-caller
```

Add the binding it prints to `wrangler.toml` as `binding = "CALLER_DB"` with
`migrations_dir = "migrations-caller"`. Then, **only when you're ready**, apply the schema to production:

```bash
npx wrangler d1 migrations apply gleyde-caller --remote
```

This applies every file in `migrations-caller/`: `0001_caller.sql` (the dashboard) and
`0002_accounts.sql` (profiles, practice scores, shout-outs, complaints and the practice usage counter).
If 0001 is already live, the same command applies only 0002. It adds columns and tables and changes no
existing data.

Deploy as you normally do. Until all of the above is in place, `/caller` answers **503** ("isn't set up yet"). That's the intended fail-closed behaviour.

## Step 6: Test it, including with an email that is NOT allowed

Use a private or incognito window for each test.

| Test | Expected |
|---|---|
| Open `https://gleyde.com/caller/` | The Cloudflare Access sign-in page, not the dashboard |
| Sign in as an allowed caller | The dashboard opens and shows their first name |
| Sign in with an email **not** on the list (a personal address of yours) | Access shows "That account does not have access". No PIN is ever sent. |
| Open `https://gleyde.com/api/caller/me` in a fresh private window | The Access sign-in page, **not** JSON data |
| A caller who is allowed in Access but not added in the dashboard's Admin → Callers | "Your email isn't on the caller list. Ask an admin to add you." (403) |
| Sign in as `sammy@gleyde.com` | The **Admin** tab is visible |
| Leave a tab open past the session length, then click something | You're sent back to sign in |
| Tap your initials → **Sign out** | The screen clears, Access's logout page shows, and opening `/caller/` asks you to sign in again |
| Leave the dashboard idle for 15 minutes | The screen locks; **Unlock** works with one click while the session lasts |

Also confirm the public site is unaffected: the home page and `/security-check` load with no sign-in.

## Adding and removing callers

Every caller has to be in **two** places:

1. **Access policy** (Step 3): lets them through the door.
2. **Dashboard → Admin → Callers**: gives them a caller account.

To remove someone, take them out of both. In the dashboard: **Admin → Callers → Open** → switch
**Account enabled** off. That blocks them immediately (their leads stay, and you can switch them back on).
To end their current Access session too: Zero Trust → **My Team → Users** → find them → **Revoke session**.

**Signing out** uses Access's own logout address (`/cdn-cgi/access/logout`), which ends the Access
session for the whole team domain on that browser. There's nothing to set up for it.

## Lock the pages.dev address

Cloudflare also serves the site at `gleyde-security.pages.dev`. The dashboard code checks the token's
audience, so a request there without a valid Access token is refused either way. For tidiness, either
add `gleyde-security.pages.dev` paths `caller` and `api/caller` to the same Access app, or turn on
**Workers & Pages → gleyde-security → Settings → General → Access policy** for preview deployments.

## Moving to `caller.gleyde.com` later

1. Pages → `gleyde-security` → **Custom domains** → add `caller.gleyde.com`.
2. In the Access app, add the public hostname `caller.gleyde.com` (no path, so the whole subdomain is
   covered). Keep the `gleyde.com/caller` entries until the move is done.
3. Add a Redirect Rule: `caller.gleyde.com/` → `caller.gleyde.com/caller/` (status 302). Or ask for a
   small code change to serve the dashboard at the root of that host. The tab links are relative, so
   they work either way.
4. The CSRF check compares the browser's Origin to the request's own host, so no settings change is needed.
5. When it works, remove the `gleyde.com/caller` paths from the Access app. Then add a redirect from
   `gleyde.com/caller*` to the new host.

## If something goes wrong

| What you see | Likely cause |
|---|---|
| 503 "Sign-in for the caller dashboard isn't set up yet." | `CF_ACCESS_TEAM_DOMAIN` or `CF_ACCESS_AUD` is missing or invalid |
| 503 "The caller database isn't connected yet." | The `CALLER_DB` binding is missing |
| 401 "Please sign in through Cloudflare Access." | The AUD tag doesn't match this Access app, the team domain is wrong, or the path isn't covered by the Access app |
| 403 for an admin | That email isn't in `CALLER_ADMIN_EMAILS` (check spelling and case) |
| Saving fails: "Saving is switched off…" | `CALLER_CSRF_SECRET` isn't set (it must be 32+ characters) |
| Saving fails: "Your session expired. Please reload the page." | The page was open more than about a day, or the secret was changed. Reloading fixes it. |
| Dashboard loads with no sign-in | Access app path is wrong. Re-check Step 2; the code would still refuse API calls. |
