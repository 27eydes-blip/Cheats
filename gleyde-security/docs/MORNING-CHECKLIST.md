# Morning checklist: go-live steps, in order

Plain steps, exact commands. Run the commands on your computer from the `Cheats/gleyde-security`
folder after `npx wrangler login`.

**Already done (no action):**
- gleyde.com and www.gleyde.com are live on the Pages project.
- These production settings are set (as secrets): `CALLER_ADMIN_EMAILS` (sammy@gleyde.com),
  `CALLER_CSRF_SECRET`, `PRACTICE_DAILY_CAP` (40) and `PRACTICE_MONTHLY_CAP` (1500).
- The caller dashboard code is live, and with no Access settings it refuses everyone
  (`/caller` and `/api/caller` answer 503).

---

## Step 0 (first, 2 minutes): clear the false secret-scan alarm

Overnight, one commit on the branch `overnight/combined` (`b48aeeb4`) put two **made-up** test keys
in a test file. They were never real keys, and the files are already fixed. The site's secret
scanner reads git history on **every** branch, so until that commit is gone, the "Gleyde Security"
CI test job fails on any branch, including the one that auto-deploys.

The clean copy of the branch is `overnight/combined-clean` (same files, history without the fake
keys). Pick one:

```bash
# A (recommended): replace the branch with its clean copy, then delete the copy
git fetch origin
git push --force origin origin/overnight/combined-clean:refs/heads/overnight/combined
git push origin --delete overnight/combined-clean
```

or, if you'd rather keep history as is, ask me to allow-list exactly those two fake strings in
`tests/secrets.test.js`. I was blocked from doing either without you.

## Step 1: Cloudflare Access app (protects /caller and /api/caller)

1. dash.cloudflare.com → **Zero Trust**. First time only: pick a team name, e.g. `gleyde`, and the
   Free plan. Your **team domain** is then `gleyde.cloudflareaccess.com`.
2. Zero Trust → **Settings → Authentication → Login methods**: make sure **One-time PIN** is listed.
3. Zero Trust → **Access → Applications → Add an application → Self-hosted**:
   - Name `Gleyde Caller`, session duration **8 hours**.
   - Add **6 public hostnames**: domain `gleyde.com` with path `caller`, then `gleyde.com` + `api/caller`,
     `www.gleyde.com` + `caller`, `www.gleyde.com` + `api/caller`,
     `gleyde-security.pages.dev` + `caller`, and `gleyde-security.pages.dev` + `api/caller`.
   - Login methods: **One-time PIN** only, and turn on **Instant Auth**.
4. Policy: name `Callers`, action **Allow**, Include → **Emails** → `sammy@gleyde.com` plus each
   caller. Never "Everyone". Save.
5. Open the app → **Overview** → copy the **Application Audience (AUD) Tag** (64 characters).

## Step 2: Put the two Access values into the site

```bash
npx wrangler pages secret put CF_ACCESS_TEAM_DOMAIN --project-name gleyde-security   # paste: gleyde.cloudflareaccess.com
npx wrangler pages secret put CF_ACCESS_AUD         --project-name gleyde-security   # paste: the AUD tag
```

`CALLER_ADMIN_EMAILS` and `CALLER_CSRF_SECRET` are already set. To change them later, use the same
command with that name. For the CSRF secret, generate a new value with `openssl rand -base64 48`;
never paste it into chat or email.

## Step 3: Create the caller database (D1)

```bash
npx wrangler d1 create gleyde-caller
```

Copy the `database_id` it prints.

## Step 4: Add the CALLER_DB binding

Open `gleyde-security/wrangler.toml` and add this at the bottom, below the existing `CHAT_DB` block:

```toml

# Caller dashboard. Schema: migrations-caller/. An id is not a secret.
[[d1_databases]]
binding = "CALLER_DB"
database_name = "gleyde-caller"
database_id = "PASTE-THE-ID-HERE"
migrations_dir = "migrations-caller"
```

Commit it to the branch you deploy from (or send me the id and I'll commit it).

## Step 5: Apply the caller migration (creates the tables)

```bash
npx wrangler d1 migrations apply gleyde-caller --remote
```

It lists `0001_caller.sql`, `0002_accounts.sql` and `0003_call_flow.sql`. Type `y`. This touches
only the new, empty `gleyde-caller` database. `0003` only adds empty columns (lead state, audit
date, booking link, practice "what to fix") and one index.

## Step 6: KV namespace for rate limits

```bash
npx wrangler kv namespace create RATE_LIMIT_KV
```

Then in `wrangler.toml`, uncomment the `[[kv_namespaces]]` block and paste the id:

```toml
[[kv_namespaces]]
binding = "RATE_LIMIT_KV"
id = "PASTE-THE-KV-ID-HERE"
```

Commit it alongside step 4.

## Step 7: Firewall rate-limit rule

dash.cloudflare.com → gleyde.com → **Security → WAF → Rate limiting rules → Create rule**:

- Name: `Gleyde API`
- If **URI Path** *is in* `/api/contact`, `/api/scan`, `/api/deep-scan`, `/api/verify`, `/api/chat`,
  `/api/caller` **and** **Method** equals `POST`
- When one IP makes more than **10 requests in 1 minute** → **Block** for **10 minutes**.

The free plan allows one rule. If the path list is too long for your plan, keep `/api/contact` and
`/api/scan` first.

## Step 8: Deploy

Deploy from the branch that has steps 0, 4 and 6 committed. GitHub → **Actions** → **Gleyde Security**
→ **Run workflow** → pick that branch → **Run**. It runs every test first and only deploys if they
pass. Or from your computer:

```bash
npx wrangler pages deploy
```

## Step 9: Test the login, including with an email that is NOT allowed

Use a **private window** for each:

| Do this | You should see |
|---|---|
| Open `https://gleyde.com/caller/` | The Cloudflare Access sign-in page, not the dashboard |
| Sign in with an email **not** on the list (a personal address) | "That account does not have access". **No code is emailed.** |
| Open `https://gleyde.com/api/caller/me` | The Access sign-in page, not JSON |
| Sign in as `sammy@gleyde.com` with the emailed code | The dashboard, with the **Admin** tab |
| Admin → Callers → add a caller; sign in as them | They see only their own leads and stats |
| Initials → **Sign out** | Back to the Access sign-in on the next visit |
| Home page, `/security-check`, `/contact`, `/shield` | Load normally, no sign-in |

## Step 10: Contact form and chat emails

- Contact form: follow `docs/CONTACT-FORM-FIX.md`. Check that the Resend domain is **Verified** and
  that Turnstile lists **www.gleyde.com**.
- Chat transcripts and the 30-day purge: follow `docs/CHAT-MAILER-DEPLOY.md` (a separate Worker, not
  deployed yet).

---

## Leftover `TODO-EDIT` placeholders

| File | Line | What to fill in |
|---|---|---|
| `public/about.html` | 56 | Company story |
| `public/about.html` | 79 | A team bio |
| `public/about.html` | 86 | A team bio |
| `public/privacy.html` | 55 | Attorney review, effective date, contact (mailing) address |
| `docs/services-pricing-summary.html` | 8 | Prices must match `public/services.html` |
| `docs/services-pricing-summary.html` | 107 | Contact link still says `www.example.com/contact` |

Also review the draft wording flagged in `docs/legal-notes.md`. The footer's "every risk found and
fixed" is the main one.

## When Shield is really live

Change one line in `lib/shield.js` (`SHIELD_STATUS = "live"`), then run `npm run shield:sync` and
`npm test`, then deploy. Until then the site says "Launching soon" everywhere, and the tests fail if
any page claims monitoring is running.
