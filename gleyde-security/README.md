# Gleyde Technologies — Cybersecurity & Software website

A static, fast, mobile-first site with one serverless function for the contact form, built for **Cloudflare Pages**. There's no framework and no build step, and every font and script is self-hosted. The only third party is Cloudflare Turnstile on the contact page.

```
public/                 The website (deployed as-is)
  index.html            Home
  services.html         Services & pricing      ← prices live here
  how-it-works.html     4-step process
  about.html            Story & team            ← story/bios live here
  contact.html          Contact form
  security-check.html   Free Website Security Check tool
  404.html
  _headers              Security headers for all pages
  .well-known/security.txt
  assets/css|js|fonts|img
functions/api/
  contact.js            POST /api/contact  (validation, spam, rate limit, email)
  scan.js               POST /api/scan     (free passive security check)
  config.js             GET  /api/config   (public Turnstile site key)
lib/
  http.js               Security headers, origin check, capped body reading
  ip.js                 Public/private IP classification (SSRF guard), rate-limit keys
  ratelimit.js          In-memory + KV rate limiter
  turnstile.js          Server-side Turnstile verification
  scanner.js            The passive checks, scoring and plain-English fixes
tests/                  `npm test`
docs/                   Pricing one-pager, authorization template, launch checklist
```

## Editing content

Search the project for **`TODO-EDIT`** to find every placeholder:

| What | Where |
|---|---|
| Starting prices | `public/services.html` (4 places) and `docs/services-pricing-summary.html` |
| Company story, team bios | `public/about.html` |
| Fallback email in the no-JavaScript notice | `public/contact.html` |
| Domain | `public/robots.txt`, `public/sitemap.xml`, `public/.well-known/security.txt` |

Header and footer are repeated in each page. If you change the menu, change it in all six HTML files.

## Run locally

```bash
npm install
cp .dev.vars.example .dev.vars     # test keys: Turnstile always passes
npm run dev                         # http://localhost:8788
npm test                            # validation, attack suites, scanner/SSRF, advice, verification, secret scan
npm run test:e2e                    # with dev running: headers, exposed files, browser XSS (needs Playwright)
```

See `docs/pentest-report.md` for what the attack suite covers and the results.

Add `--kv RATE_LIMIT_KV` to the dev command to exercise rate limiting locally.

## Environment variables (all secrets stay here, never in code)

Set these in **Cloudflare dashboard → Workers & Pages → your project → Settings → Variables and Secrets** (Production *and* Preview). Use the **Secret** type for everything with "KEY" in the name.

| Name | Secret? | Purpose |
|---|---|---|
| `TURNSTILE_SITE_KEY` | no (public) | Turnstile widget key |
| `TURNSTILE_SECRET_KEY` | **yes** | Server-side Turnstile verification |
| `RESEND_API_KEY` | **yes** | Sends form emails via [Resend](https://resend.com) |
| `CONTACT_TO_EMAIL` | no | Where inquiries go (comma-separate several) |
| `CONTACT_FROM_EMAIL` | no | e.g. `Gleyde Website <website@yourdomain.com>` (domain must be verified in Resend) |
| `RATE_LIMIT_SALT` | **yes** | Long random string; IPs are hashed with it, never stored raw |
| `ALLOWED_ORIGINS` | no | Optional extra origins, e.g. `https://yourdomain.com` if `www` is primary |

`.dev.vars` is git-ignored. If a key is ever committed, **rotate it immediately**. Deleting the commit is not enough.

## How the site practises what we sell

- **Security headers** (`public/_headers`, `lib/http.js`): strict CSP with no inline scripts or styles, so any injected script is blocked. Also HSTS (2 years + preload), `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP.
- **Contact form** (`functions/api/contact.js`):
  - The same-origin check blocks cross-site posts. The size limit is 16 KB. Only JSON and form-encoded bodies are accepted.
  - Server-side validation and normalization of every field, with control and bidi characters stripped.
  - A honeypot field and a minimum fill time quietly drop simple bots.
  - Cloudflare Turnstile is verified on the server with the secret key.
  - Every post counts toward a limit of 5 per hour per IP, or per /64 network for IPv6 (IPs are salted and hashed). An in-memory counter catches parallel bursts, and KV covers the rest. Back it with the WAF rule below.
  - The body is read as a stream and cut off at 16 KB. Fields must be plain strings.
  - Turnstile tokens are checked against this site's hostname and the form's action.
  - The email is plain text with a fixed subject. User input never goes into email headers, and only a validated address is used for `reply_to`.
  - Errors are generic to the visitor; the details go to Cloudflare logs.
- **No third-party trackers, fonts or CDNs**, which keeps the attack surface small and the page fast. The whole site is about 130 KB before compression.

## Free Website Security Check (`/security-check`)

A visitor enters their domain and gets:
- a score (A–F, out of 100) and their **top 3 fixes**, each with impact, effort and who should do it
- **step-by-step fixes for their platform**, with copy-paste snippets: Cloudflare Transform Rules, nginx, Apache/.htaccess, WordPress, and Wix/Squarespace/Shopify/Webflow/GoDaddy. Email fixes are tailored to Google Workspace or Microsoft 365.
- **industry context** if they pick one: real estate (wire fraud), lending (FTC Safeguards Rule), legal, healthcare (HIPAA), home services, retail (PCI)
- **Save as PDF** (a print layout), **Check again**, and progress since their last check (remembered in their browser)
- **Email me this report** (optional): they get a plain-text report and **you get a lead notification** with their email, site, score, industry and top issues
- **Book a security audit**, which pre-fills the contact form

### Passive checks (anyone)

| Area | Checks |
|---|---|
| HTTPS | HTTPS, http→https redirect, HSTS, certificate expiry (from public Certificate Transparency logs) |
| Headers | CSP, clickjacking, nosniff, Referrer-Policy, Permissions-Policy, software version leaks |
| Software & content | Outdated WordPress (vs wordpress.org), end-of-life PHP, JavaScript libraries with known vulnerabilities (OSV database), cookie flags, mixed content, insecure forms, third-party scripts |
| Email | SPF (including the 10-lookup limit), DKIM, DMARC, MTA-STS |
| Domain & DNS | Domain expiry and transfer lock (RDAP), DNSSEC, CAA, and Google Safe Browsing if `GOOGLE_SAFE_BROWSING_KEY` is set |
| Files | 10 commonly exposed files (`.env`, `.git`, config backups, …), plus security.txt |

### Owner-verified checks (site owners only)

The owner adds a DNS TXT record or a file containing a code we generate. The code is an HMAC of the domain with `VERIFY_SECRET` (falling back to `RATE_LIMIT_SALT`), so no database is needed. That unlocks:
- login page exposure
- the WordPress user list (`/wp-json/wp/v2/users`); only the count is reported, never the names
- XML-RPC
- open folder listings
- 10 more sensitive files (debug logs, `.env` variants, database dumps, editor SFTP settings)
- `readme.html`

These are still read-only GET requests.

### What it never does

- log in, submit forms or send attack payloads
- add query strings on the target site
- scan ports
- read more than 300 KB of the home page or 4 KB of any file
- return the contents of exposed files

Every request is a plain `GET` that identifies itself as `GleydeSecurityCheck/1.0 (passive; …)`.

### Abuse and SSRF protection

- Only public domain names are accepted. IP addresses, ports, credentials and reserved names are refused.
- Every host on the target side, including every redirect hop, is resolved first, and refused if *any* address is private, loopback, link-local, cloud-metadata, carrier-grade NAT, documentation, multicast, or an IPv6 form wrapping one of those.
- Rate limits:
  - checks: 10 per hour per visitor; at most 3 fresh checks of one domain per 15 minutes; results cached for 15 minutes (needs KV)
  - verified checks: 6 per hour per visitor and 4 per domain per 15 minutes
  - report emails: 3 per address per day
- Turnstile is required for checks and verified checks.
- Each check stays within 48 outbound requests, under the Workers free plan's 50. A typical check uses about 25. If the budget runs out, checks are marked "not checked" instead of failing.

### Settings

| Name | Needed for |
|---|---|
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Running checks at all |
| `RATE_LIMIT_SALT` | Rate limits; also the default verification secret |
| `RESEND_API_KEY`, `CONTACT_FROM_EMAIL`, `CONTACT_TO_EMAIL` | Report emails, lead notifications and the contact form |
| `VERIFY_SECRET` *(optional)* | A separate secret for ownership codes. If you change it, every issued code changes. |
| `GOOGLE_SAFE_BROWSING_KEY` *(optional)* | The malware/phishing blocklist check (free key from Google Cloud) |
| KV binding `RATE_LIMIT_KV` *(recommended)* | The 15-minute result cache and stronger rate limits |

**Firewall:** the WAF rate-limiting rule in the Cloudflare setup notes below covers both `/api/contact` and `/api/scan`. Consider adding `/api/deep-scan` and `/api/verify` too.

**Not built yet:** automatic weekly re-checks. They need a scheduled Worker plus storage, so the "Ongoing Monitoring" service covers that for now.

## AI chat assistant

A chat bubble on every page (`public/assets/js/chat.js`) talks only to this site's own `/api/chat`.

- **Server:** `functions/api/chat/` (chat, contact, delete). Reply logic is in `lib/chat/reply.js`; logging is separate in `lib/chat/log.js` and can never break a reply.
- **Safety:** rate limits of 20 messages per IP per 10 minutes (the IP is only hashed), 40 per chat and a daily site-wide cap (`CHAT_DAILY_CAP`, default 500). Messages are capped at 500 characters and replies at 1,200. Secrets are redacted before they are saved or sent to the model (`lib/chat/redact.js`). Replies are shown as plain text only.
- **Storage:** D1 database `gleyde-chat` (binding `CHAT_DB`, schema `migrations/0001_chat.sql`). No IP addresses are stored.
- **Emails and retention:** the separate Worker `workers/chat-mailer` runs two schedules. Every 15 minutes it emails each chat that has been idle for 15+ minutes, through Resend. Once a day it deletes chats older than 30 days, unless the visitor asked for follow-up.

Setup:

1. Pages secret: `npx wrangler pages secret put ANTHROPIC_API_KEY --project-name=gleyde-security`
2. Database (already created; schema already applied): to re-apply, run `npx wrangler d1 migrations apply gleyde-chat --remote`
3. Mailer Worker, from `workers/chat-mailer/`:
   `npx wrangler secret put RESEND_API_KEY`, then `npx wrangler secret put OWNER_EMAIL`, then `npx wrangler deploy`
   Set `MAIL_FROM` in its `wrangler.toml` to an address on a domain verified in Resend.

## Caller dashboard (`/caller`, private)

A one-screen tool for the phone team: a personal welcome screen, today's numbers and leaderboard, a
live-call script with objection cards and a one-tap outcome bar, the free check (only after the owner
says yes), lead log, a shared do-not-call list, a smart "next best call" queue, personal stats with
levels and badges, a Monday recap, an AI practice partner, a team feed, email drafts (copy only,
never sent), and an admin area with per-caller detail.

Personal accounts sit on top of the verified Cloudflare Access identity (no passwords of our own):
profile (display name, goal within admin limits, working hours, bio), sign-in history, a 15-minute
auto-lock and sign-out through Access's logout path. Nothing dials, records, transcribes or sends
on its own.

- **Guides:** [`docs/caller/ACCESS-SETUP.md`](docs/caller/ACCESS-SETUP.md) (Cloudflare Access, step by
  step) and [`docs/caller/QUICK-START.md`](docs/caller/QUICK-START.md) (one page for callers).
  Screenshots are in `docs/caller/screenshots/`.
- **Code:** `public/caller/` (page), `functions/caller/_middleware.js` (guards the page),
  `functions/api/caller/[[path]].js` → `lib/caller/` (API), `migrations-caller/` (its own D1 database,
  separate from the chat logs).
- **Security:**
  - Cloudflare Access in front, and every request re-checks the Access token (RS256 signature,
    audience, issuer, expiry). It fails closed: with no settings or no database, everyone gets 503.
  - Callers see only their own leads plus the shared do-not-call list. Admins see everything.
  - Every write needs the same origin, a JSON body and an HMAC CSRF token.
  - Rate limits on every endpoint. Parameterized queries only.
  - Notes are redacted with `lib/chat/redact.js`.
  - Strict CSP with no outside assets; noindex; disallowed in robots.txt; not in the sitemap.
  - CSV export is safe from formula injection. Exports, removals, deletions and settings changes go to
    an audit log.
  - Leads untouched for 12 months (configurable) are archived.
  - Each caller's stats, queue, profile and practice scores are scoped to their own id; the admin
    caller detail page is under `/admin/*` (admin role required).
  - Practice mode (`lib/caller/practice.js`) fails closed without `ANTHROPIC_API_KEY`,
    `PRACTICE_DAILY_CAP` and `PRACTICE_MONTHLY_CAP`, counts every model call against both caps before
    making it, redacts all text, and stores only scores and a short summary, never transcripts. The
    transcript travels with each turn under an HMAC seal so it can't be altered.

### Run it locally (local database only)

```bash
cp .dev.vars.example .dev.vars   # then set CALLER_ADMIN_EMAILS / CALLER_DEV_EMAIL to your email
npm run dev:caller               # applies migrations to the LOCAL D1, serves http://localhost:8788/caller/
BASE_URL=http://localhost:8788 node --test tests/e2e/caller.e2e.mjs   # browser + axe tests
```

`CALLER_DEV_EMAIL` stands in for the Access sign-in, and **only** on `localhost`/`127.0.0.1`. The plain
`npm run dev` has no caller database, so the dashboard answers 503 there, and its e2e tests skip.

### Needs you (dashboard-only steps, nothing has been done in production)

1. **Database:** `npx wrangler d1 create gleyde-caller`, then add it to `wrangler.toml`:
   ```toml
   [[d1_databases]]
   binding = "CALLER_DB"
   database_name = "gleyde-caller"
   database_id = "<printed id>"
   migrations_dir = "migrations-caller"
   ```
2. **Apply the schema to production** when you're ready (irreversible-ish: it creates tables):
   `npx wrangler d1 migrations apply gleyde-caller --remote`. This now includes
   `migrations-caller/0002_accounts.sql` (new columns on `callers` and `calls`, plus tables
   `practice_scores`, `ai_usage`, `shoutouts`, `complaints`). It was applied to the **local** database only.
3. **Cloudflare Access app** covering `gleyde.com/caller` **and** `gleyde.com/api/caller`, with an email
   allowlist, one-time PIN or Google login, and an 8-hour session. See `docs/caller/ACCESS-SETUP.md`.
4. **Variables** (Pages → Settings → Variables and Secrets, Production):
   - `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`
   - `CALLER_ADMIN_EMAILS` (e.g. `sammy@gleyde.com`)
   - optional `CALLER_TIMEZONE`
   - and as a **Secret**, `CALLER_CSRF_SECRET` = output of `openssl rand -base64 48`.
   - Never set `CALLER_DEV_EMAIL` in production.
   - For practice mode: `PRACTICE_DAILY_CAP` (suggested `40`) and `PRACTICE_MONTHLY_CAP` (suggested
     `1500`, about $150 worst case a month). It reuses the existing `ANTHROPIC_API_KEY` secret and
     stays off until all three are set.
5. **Add callers** in both places: the Access policy and the dashboard's Admin → Callers.
   Optionally set the **per-audit commission** (Admin → Settings) if callers should see estimated
   earnings, and the **goal limits** callers can choose between.
6. **WAF rule (optional):** add `/api/caller` to the existing rate-limiting rule's paths. The app already
   limits itself, so this is extra.
7. **Privacy page:** done. `privacy.html` now has a "Phone calls and our callers" section (draft, for attorney review).
8. **Deploy workflow:** the parked workflow in `.github/workflows-disabled/` runs `npm run test:e2e`
   without a caller database. That's fine, because the caller e2e suite skips itself there. To run the
   caller browser tests in CI too, it would need `--d1 CALLER_DB=…` on its dev-server step. This was left
   alone because the workflow was not to be changed.

## Command Center (`/command`, private)

The company's private HQ: a lobby with live status, one page per system with runbooks, deploy
status, the sales pipeline, security lab, vault, library, tasks, the launch checklist, risks, a
"What changed" feed, a Cmd/Ctrl+K palette and a printable Break glass page.

- **Setup (nothing done in production yet):** [`docs/command/SETUP.md`](docs/command/SETUP.md).
- **Code:** `public/command/` (page and static content in `js/content/`), `functions/command/_middleware.js`,
  `functions/api/command/[[path]].js` → `lib/command/`, `migrations-command/` (its own D1, `gleyde-command`).
- **Security:** its own Cloudflare Access app (`COMMAND_ACCESS_AUD`, which must differ from the caller
  app's), re-checked on every request, and fails closed. Admins come from `CALLER_ADMIN_EMAILS`;
  everyone else on the Access policy is a team member and can't see the admin pages. Cold callers have no
  access. Secrets are shown as set or not set only, never their values. Admin actions and refusals are
  logged under each person's own sign-in. Active testing is blocked, in the API and in the database,
  until a signed authorization is recorded.
- **Local:** `npm run dev:command`, and `npm run test:command-e2e` for the browser and axe tests.

## Cloudflare setup notes

1. **Create the Pages project**
   - Workers & Pages → Create → Pages → connect the Git repo.
   - Root directory: `gleyde-security`. Build command: *(none)*. Output directory: `public`.
   - Or deploy from your machine: `npx wrangler pages deploy`.
2. **Custom domain**: Pages project → Custom domains → add `yourdomain.com` and `www.yourdomain.com`. Pick one as primary and redirect the other (Rules → Redirect Rules).
3. **KV for rate limiting**
   - Run `npx wrangler kv namespace create RATE_LIMIT_KV`.
   - Paste the id into `wrangler.toml` (uncomment the block). If you configure from the dashboard instead: Settings → Bindings → KV → `RATE_LIMIT_KV`.
4. **Turnstile**: Dashboard → Turnstile → Add widget. Add your domain and use the *Managed* mode. Put the site key and secret key into the environment variables.
5. **Resend**: create an account, verify your domain (it adds DNS records in Cloudflare), and create an API key with *sending access only*.
6. **SSL/TLS**
   - Set the mode to **Full (strict)**.
   - Edge Certificates: turn on **Always Use HTTPS**, set **Minimum TLS 1.2**, and turn on **TLS 1.3**.
   - Leave **HSTS** to `_headers`, which already sends it. Submit to hstspreload.org only once you're sure every subdomain is HTTPS.
7. **WAF rate-limiting rule** (Security → WAF → Rate limiting rules; the free plan includes one rule):
   - If URI Path is in `/api/contact` and `/api/scan` and Method equals `POST`, then **Block** for 10 minutes when one IP makes more than 10 requests in 1 minute.
8. **Bot Fight Mode**: turn it on (Security → Bots).
9. **Turn OFF features that inject inline scripts**, or the CSP will block them:
   - Rocket Loader
   - Email Address Obfuscation (Scrape Shield)
   - Automatic Web Analytics injection. If you want analytics, add `https://static.cloudflareinsights.com` to `script-src` and `https://cloudflareinsights.com` to `connect-src`.
10. **DNSSEC**: DNS → Settings → enable, and add the DS record at your registrar.
11. **Email security DNS**: add SPF, DKIM (from Resend and from your mailbox provider) and a DMARC record, starting with `v=DMARC1; p=quarantine; rua=mailto:you@yourdomain.com`.
12. **Verify after launch**:
    - Check that https://securityheaders.com and https://observatory.mozilla.org grade the site **A or better**.
    - Check that https://www.ssllabs.com/ssltest/ grades it **A or A+**.
    - Submit the contact form once with a real email.
