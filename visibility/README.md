# Gleyde AI Visibility

A division of Gleyde Technologies, LLC. It helps local businesses get recommended by ChatGPT, Perplexity, Gemini and Google AI Overviews.

This folder contains:

| Part | Where | What it is |
|---|---|---|
| Public site | `public/`, `src/worker.js` | Landing page, a free AI Visibility Check, a contact form, a privacy page, `llms.txt` and a sitemap |
| Audit engine | `src/audit/`, `src/ssrf.js` | 32 real checks across crawlability, structured data, content, NAP (name, address, phone) and trust, behind an SSRF guard |
| Shareable report | `src/report.js`, `src/pdf.js`, `public/report.css` | `/r/<token>` (printable HTML) and `/r/<token>.pdf`: score, top 5 problems, quick wins, a 30/60/90 day plan and the three packages |
| Command Center | `public/cc/`, `src/cc/` | `/cc/`, private and login-required. Has a caller screen, pipeline, CSV import, shared calendar and booking, leaderboard, compliance, draft payouts and team management |
| Training pack | `docs/` | `call-script.md`, `objections.md`, `onboarding.md`, `fulfillment-playbook.md` |

Stack: one Cloudflare Worker with static assets plus D1 (SQLite), the same pattern as `hunt/` in this repo. The front end is plain HTML, CSS and ES modules, with no framework and no build step. The only runtime dependency is the Worker itself.

## Public site design

The landing page is built to feel like a game launch while staying honest, fast and accessible.

| File | Loads | What it does |
|---|---|---|
| `public/app.js` | always | Forms, the click ripple, scroll reveals, and the booking prefill after a check |
| `public/fx.js` | after `app.js`, home page only | Illustrative AI chat, count-up facts, sticky "how it works", cursor glow, magnetic buttons, tilt cards, grid ripple, sparkles, parallax, mobile bottom bar |
| `public/crystal.js` | when the browser is idle | The CSS 3D crystal in the hero (no WebGL, no library) |
| `public/scan.js` | when the check form is near or focused | Fullscreen scan takeover (3-2-1 countdown, levels, score reveal, confetti), the results view, fix cards and the shareable score-card image |
| `public/report.css` | report pages only | Standalone light theme for `/r/<token>`, so landing-page effects never touch a customer's report |
| `public/cc/base.css` | Command Center only | The Command Center's own base styles, kept separate from the landing page |

Rules the design follows, several of them checked by `test/site.test.js`:

- **Real proof only.** Every number in the fact strip comes from the code (checks, crawlers, categories, page limit, meeting length). The demo chat says "Illustration". There are no testimonials, logos, customer counts or countdown timers. The "potential score" is worked out on the server with the same scoring and labelled an estimate.
- **Report grades and scan tiers use the same names and cut-offs:** Dominant (85+), Visible (65+), Barely There (40+) and Invisible.
- **Safety.** Nothing flashes faster than 3 times a second: every looping animation lasts at least 1 second. With `prefers-reduced-motion`, the page uses simple fades and has no shake, parallax, confetti or cursor effects. Sound is off by default; the choice is saved in `localStorage` (`gv-sound`). Phones get short vibrations where supported.
- **Speed.** Animations move only `transform` and `opacity`. Effects are fine-pointer only where it makes sense, and heavy parts load late. Mobile Lighthouse on the local build: Performance 99, Accessibility 100, Best Practices 100, SEO 100 (LCP 2.0 s, CLS 0, TBT 0 ms).
- **CSP.** No inline styles or scripts. Per-element values are set through CSSOM, and the score card is drawn on a canvas.
- **Font.** Sora (SIL Open Font License), self-hosted at `public/fonts/sora-latin.woff2`.

## Editable business settings

Everything you are likely to change is in **`src/config.js`**:

- `PACKAGES`: names, setup and monthly prices, and what each tier includes. Reports and the PDF read prices from here.
- `PAYOUT_SPLIT`: the **draft** split (30% auditor, 20% caller, 25% Sam, 25% Tristan). It must add up to 100. It is labelled as a draft everywhere it appears.
- `MEETINGS`: team time zone, meeting length, booking window and notice period.
- `CALLER_GOALS`: daily call and conversation goals, weekly meeting goal and the lead lock time.
- `CALLING_HOURS`: the default calling window (8 a.m. to 9 p.m. local) and the per-state overrides (**draft, confirm with counsel**).
- `LIMITS`: rate limits and fetch limits for the audit.
- `BRAND`: names and the contact email (gleydetech@gmail.com).

## Run it locally

Requirements: Node 22+.

```bash
cd visibility
npm install
cp .dev.vars.example .dev.vars          # local secrets file, gitignored
npm run db:migrate:local                # creates the local D1 tables
npm run create-user -- --email you@example.com --name "Your Name" --role admin --payout sam
npm run dev                             # http://127.0.0.1:8788
```

`create-user` prints a temporary password once. You can pass `--password` to set one yourself. Sign in at `/cc/` and change it with the **Password** button. Run the command again with the same email to reset a password.

### Tests

```bash
npm test        # 47 unit and integration tests: audit checks, SSRF guard, report/PDF, worker, Command Center
npm run e2e     # Playwright: public site, free check, report, PDF, contact, caller flow, compliance, admin flow
```

`npm run e2e` starts `tests/server.mjs`. That server runs the real Worker in Node with an in-memory D1 and a fake "internet" of fixture websites, so it needs no network and no Cloudflare account. To click around a seeded Command Center yourself:

```bash
node tests/server.mjs 8790 --seed
```

Then sign in at http://127.0.0.1:8790/cc/ as `sam@gleyde.test`, `tristan@gleyde.test` (admins), or `alex@gleyde.test` or `bo@gleyde.test` (callers). The password is `test-password-123`.

## Environment variables

Set plain variables in `wrangler.jsonc` under `vars`. Set secrets with `npx wrangler secret put NAME` (in production) or in `.dev.vars` (locally). Nothing secret ever reaches the browser.

| Name | Kind | Required | Purpose |
|---|---|---|---|
| `SITE_URL` | var | yes | Public origin used in report links, emails and invites, e.g. `https://visibility.gleyde.com` |
| `RESEND_API_KEY` | secret | for email | Sends contact-form, new-lead and meeting emails through [Resend](https://resend.com). Without it, everything is still saved in D1 and shown in Command Center → Messages. |
| `EMAIL_FROM` | var | for email | The sender, e.g. `Gleyde AI Visibility <hello@gleyde.com>`. The domain must be verified in Resend. |
| `IP_HASH_SALT` | secret | recommended | A salt for hashing IPs in the rate-limit table. Use any long random string. |
| `GOOGLE_PLACES_API_KEY` | secret | optional | Enables the Google Business Profile checks (rating, review count, NAP match). Without it, those checks show "Not run" with a reason. |
| `PAGESPEED_API_KEY` | secret | optional | Enables the PageSpeed Insights check. Without it, that check shows "Not run". |
| `MEETING_VIDEO_URL` | var | optional | A fixed video room (Zoom or Google Meet) for every meeting. Without it, each meeting gets its own Jitsi Meet link. |

## Deploy to Cloudflare

```bash
cd visibility
npx wrangler login
npx wrangler d1 create visibility-db
#   copy the printed database_id into wrangler.jsonc → d1_databases[0].database_id
npm run db:migrate:remote
npx wrangler secret put RESEND_API_KEY        # and IP_HASH_SALT, plus optional keys
#   set EMAIL_FROM (and SITE_URL if different) under "vars" in wrangler.jsonc
npm run deploy
npm run create-user -- --remote --email sam@... --name "Sam Eyde III" --role admin --payout sam
npm run create-user -- --remote --email tristan@... --name "Tristan Kerr" --role admin --payout tristan
```

Then:

1. **Custom domain.** In the Cloudflare dashboard, go to Workers & Pages → gleyde-visibility → Settings → Domains & Routes and add `visibility.gleyde.com` (or your choice). Update `SITE_URL`, `public/sitemap.xml`, `public/robots.txt`, `public/llms.txt` and the JSON-LD URLs in `public/index.html` to match.
2. **Admin hours.** Each admin opens Calendar → "Your weekly availability" and saves their hours. Booking only offers times when **every** admin with hours entered is free (`MEETINGS.requires`).
3. **Callers.** Admins add callers under Team. Each caller gets a temporary password.
4. **Search engines.** Submit `sitemap.xml` in Google Search Console and Bing Webmaster Tools.

The Workers **Paid** plan is recommended. A full audit fetches up to 8 pages and parses them, which can exceed the Free plan's 10 ms CPU limit on large sites. CI (`.github/workflows/visibility.yml`) runs the unit tests, the e2e suite and a deploy dry run on every change to `visibility/`.

## Security

- **Headers on every response.** The Worker runs before the static assets, so every response gets these headers:
  - A strict CSP: no inline script or style, `frame-ancestors 'none'`, `form-action 'self'`.
  - HSTS: two years, `includeSubDomains`, `preload`.
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`.
  - Permissions-Policy, COOP and CORP.
  - `/api`, `/r` and `/cc` are also `noindex` and `no-store`.
- **SSRF guard (`src/ssrf.js`).**
  - http/https only, ports 80 and 443, and no credentials in URLs.
  - Hostnames are canonicalized, so decimal, hex and octal IPs are caught.
  - Every DNS answer (from DNS-over-HTTPS) must be a public address. Private, loopback, link-local, CGNAT, multicast and reserved ranges in IPv4 and IPv6 are blocked, including IPv4-mapped, NAT64 and 6to4 forms.
  - Each redirect is followed by hand and re-checked, up to 5 hops.
  - Each fetch has a timeout and a byte cap.
  - Residual risk: DNS rebinding between our lookup and Cloudflare's own lookup. Workers cannot reach your private network, so the impact is limited to public hosts.
- **Input handling.**
  - Every field is length-checked and validated on the server.
  - Request bodies must be JSON and size-capped.
  - `/api` POSTs require a same-origin check.
  - The forms carry a honeypot field.
  - CSV imports guard against formula injection.
  - All output is escaped. The front end only uses `textContent`.
- **Rate limits.** Audits are limited to 5 per 10 minutes and 25 per day per IP, the contact form to 5 per hour, and logins to 10 per 15 minutes. Counters are keyed on a salted hash of the IP.
- **Auth.**
  - Passwords use PBKDF2-SHA256 with 100,000 iterations and must be at least 12 characters.
  - Session tokens are random. Only their SHA-256 hash is stored, and they expire after 12 hours.
  - The session cookie is `__Host-`, `HttpOnly`, `Secure` and `SameSite=Strict`.
- **Roles.** Callers never receive financials, payout data, other callers' private notes or other users' emails. The server enforces this on every API route, and the e2e suite tries the admin URLs as a caller to prove it.
- **Reports.** Each report lives at an unguessable 32-character token and is marked `noindex`.

## Honesty rules built into the product

- Every check is pass, warn, fail or **Not run**, with the reason it could not run. No result is invented.
- The landing page, FAQ, reports, call script and training docs never promise rankings or AI mentions.
- The caller screen only offers "Say this" lines taken from the real check results.
- Payout figures are labelled draft everywhere until the written partner agreement exists.

## Known limits and things to review

- **Live audits were not run from the build sandbox** because its network blocks outside sites and DNS-over-HTTPS. Every check is tested against fixture sites. Run a few real audits after deploying.
- **Google Places data** comes with Google's caching and display terms. Review them before you store or show Places data beyond the audit.
- **Calling hours and the per-state overrides** are a starting point, not legal advice. Have counsel confirm them, along with DNC registry scrubbing and any state registration you need. The internal DNC list does **not** replace the National Do Not Call Registry.
- **The domain** `visibility.gleyde.com` is an assumption. Change it in the places listed under Deploy.
