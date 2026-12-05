# Command Center: setup steps (for you to do)

The Command Center is the company's private HQ at `https://gleyde.com/command/`, with its API at
`https://gleyde.com/api/command/…`. **None of these steps has been done.** Nothing was deployed,
no Cloudflare setting was changed, no secret was touched and no migration was applied. The code is on
the branch `claude/gleyde-command-center-excellent` (built on `claude/gleyde-command-center-opte9b`, with the caller upgrade and alive design merged in).

Two locks protect it, the same design as the caller dashboard:

1. **Cloudflare Access** (its own application, step 1) stops anyone who is not on the allowlist.
2. **The code** re-checks the Access token on every request: the signature, the audience
   (`COMMAND_ACCESS_AUD`), the issuer and the expiry. If any setting is missing, if
   `COMMAND_ACCESS_AUD` equals the caller app's `CF_ACCESS_AUD`, or if no admin is set, **everyone is
   refused** (503). It fails closed.

Who sees what:

| Person | Access policy | Role in the Command Center |
|---|---|---|
| Admins (listed in `CALLER_ADMIN_EMAILS`) | Included | Everything, including Leads & calls, Settings, Secrets status and Admin log |
| Team members | Included | Every floor except the admin pages (403; the attempt is logged once COMMAND_DB is bound) |
| Any other caller | **Not included** | No access. A caller dashboard sign-in is for a different Access app, so it is refused too. |

No email address is written in the repo. You type them into Cloudflare only.

Allow about 30 minutes.

**The same steps, with Done boxes, are in the Command Center itself:** Floor 10, *Setup wizard*
(`/command/#/checklist`). Every step has the exact click path or command and a "how to verify" test.
After each deploy, admins can open **Admin → Preflight** (`/command/#/admin/preflight`): it shows,
yes or no only, whether each setting, binding and migration is present in that deployment, and lists
what is still missing. It never shows a value.

---

## Step 0: Send me (or type in yourself) each person's email

Don't paste these into chat if you'd rather not; you can type them straight into Cloudflare in steps 1 and 2.

| Person | Role here | Email |
|---|---|---|
| Sammy Eyde, Founder & CEO | Admin | ______ |
| Tristan Kerr, COO & CFO | Admin | ______ |
| Pierce Habayeb, caller | Team member | ______ |
| Mateo Juncaj, caller | Team member | ______ |

These four are the whole team, on the owner's instruction (2026-12-05). Nobody else goes on either
Access policy. Needs confirming: the spelling of Pierce's last name (Habayeb).

## Step 1: Create the Access application

Zero Trust → **Access → Applications → Add an application → Self-hosted**. This is a **new**
application. Do not add these paths to the existing caller application.

| Field | Value |
|---|---|
| Application name | `Gleyde Command Center` |
| Session duration | 8 hours |
| Public hostname 1 | `gleyde.com`, path `command` |
| Public hostname 2 | `gleyde.com`, path `api/command` |
| Public hostname 3 and 4 | `www.gleyde.com`, the same two paths |
| Public hostname 5 and 6 | `gleyde-security.pages.dev`, the same two paths |
| Login methods | **One-time PIN** only, with Instant Auth on |

**Every path is required.** The page and the API are separate URLs, and the pages.dev address
serves the same site.

**Policy:** name `Command Center team`, action **Allow**, Include → **Emails** → the four addresses
from step 0. Do **not** use "Everyone", "Emails ending in", or a group that includes callers.

Save it, then open the application's **Overview** and copy the **Application Audience (AUD) Tag**.

## Step 2: Settings (Pages → gleyde-security → Settings → Variables and Secrets → Production)

| Name | Type | Value |
|---|---|---|
| `COMMAND_ACCESS_AUD` | Text | The AUD tag from step 1. It must differ from `CF_ACCESS_AUD`. |
| `CF_ACCESS_TEAM_DOMAIN` | Text | Your team domain, e.g. `<team>.cloudflareaccess.com`. It may already be set for the caller dashboard. It is listed as **not set** in production today. |
| `CALLER_ADMIN_EMAILS` | Text | Already set. Make sure it lists **both** admins, comma-separated. It is shared with the caller dashboard, so these people are admins there as well. |
| `COMMAND_TEAM_EMAILS` | Text | Optional second lock: the team members' emails, comma-separated. When set, anyone who passes Access but isn't an admin or on this list is refused. Recommended. |
| `CALLER_CSRF_SECRET` | Secret | Already set. Reused, under a separate label, so no new secret is needed. |

**Never set `COMMAND_DEV_EMAIL` or `CALLER_DEV_EMAIL` in production.** The code ignores them anywhere
but localhost, and the Secrets status page flags them in red.

Optional, for live status on the Lobby and Deploy floors (read-only; leave unset and those cards show
"last verified by hand"):

| Name | Type | What it needs |
|---|---|---|
| `COMMAND_GITHUB_TOKEN` | Secret | A fine-grained GitHub token for `27eydes-blip/Cheats` only, with **Actions: read** and **Contents: read**. Without it, the public API is used, which may fail for a private repo. |
| `COMMAND_CF_API_TOKEN` | Secret | A Cloudflare API token with **Account → Cloudflare Pages → Read** only. |
| `COMMAND_CF_ACCOUNT_ID` | Text | Your Cloudflare account id (a 32-character hex string, on the account's overview page). |
| `COMMAND_GITHUB_REPO`, `COMMAND_GITHUB_BRANCHES`, `COMMAND_SITE_URL` | Text | Optional overrides. Defaults: `27eydes-blip/Cheats`, the three branches in `lib/command/status.js`, and `https://gleyde.com/`. |

Settings only apply to new deployments, so redeploy after changing them.

## Step 3: Create the database

```bash
npx wrangler d1 create gleyde-command
```

## Step 4: Add the binding to `wrangler.toml`

```toml
[[d1_databases]]
binding = "COMMAND_DB"
database_name = "gleyde-command"
database_id = "<the id printed in step 3>"
migrations_dir = "migrations-command"
```

The Leads & calls rollup also needs the caller dashboard's `CALLER_DB` binding. It reads names, stages
and counts only, never phone numbers or emails.

## Step 5: Apply the migration (when you're ready)

```bash
npx wrangler d1 migrations apply gleyde-command --remote
```

This creates `tasks`, `clients`, `checklist_state`, `admin_log` and `presence`. The `clients` table
refuses, at the database level, any stage from **Authorized** onwards unless a signed authorization
date is recorded. It has been applied to a **local** database only.

Without the database, the static floors still work (Operations, runbooks, Deploy, Vault, Library,
Risks and Break glass). Tasks, Sales floor and the checklist ticks say the database isn't connected.

## Step 6: Deploy and test

Deploy the branch to a **preview** first, not production. Then:

1. Open `/command/` in a private window. Access should ask for your email and a PIN.
2. As an admin, check that you see the **Admin** section. As a team member, check that `#/admin/leads`
   says "Admins only".
3. Try a caller's email. Access should refuse it.
4. Open **Admin → Secrets status**. Every required row should say **Yes**, and there should be no red
   "development-only" warning.
5. Print **Break glass** (`/command/break-glass.html`) and keep a paper copy.

## Run it locally

```bash
cp .dev.vars.example .dev.vars        # COMMAND_DEV_EMAIL stands in for Access on localhost only
npm run dev:command                   # local D1 only, http://localhost:8788/command/
npm run test:command-e2e              # browser + axe tests on three local servers (admin, team, locked)
```

## If something goes wrong

- **Everyone sees "Sign-in for the Command Center isn't set up yet." (503):** a setting is missing, or
  `COMMAND_ACCESS_AUD` equals `CF_ACCESS_AUD`. Check the settings list in step 2.
- **"No Command Center admins are set" (503):** `CALLER_ADMIN_EMAILS` is empty.
- **401 for everyone:** the AUD tag or team domain is wrong, or a path is missing from the Access app.
- **"Your email isn't on the Command Center team list." (403):** `COMMAND_TEAM_EMAILS` is set but doesn't include them.
- **To lock it in an emergency:** remove `COMMAND_ACCESS_AUD` and redeploy. Everyone is refused.
