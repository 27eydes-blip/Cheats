# Gleyde Marketing

A division of Gleyde Technologies, LLC. It helps local businesses get recommended by ChatGPT, Perplexity, Gemini and Google AI Overviews.

This folder contains:

| Part | Where | What it is |
|---|---|---|
| Public site | `public/`, `src/worker.js` | Landing page, a free AI Visibility Check, a contact form, a privacy page, `llms.txt` and a sitemap |
| Audit engine | `src/audit/`, `src/ssrf.js` | 32 real checks across crawlability, structured data, content, NAP (name, address, phone) and trust, behind an SSRF guard |
| Shareable report | `src/report.js`, `src/pdf.js`, `public/report.css` | `/r/<token>` (printable HTML) and `/r/<token>.pdf`: score, top 5 problems, quick wins, a step-by-step fix plan and the three packages |
| Command Center | `public/cc/`, `src/cc/` | `/team/`, private and login-required. Has a home dashboard (caller day or team overview), a caller screen, leads list, shared calendar and booking, leaderboard, compliance, and for owners only: clients, money, payouts, tax, team management, a visitor count and a backup download |
| Client portal | `public/portal/`, `src/cc/` | `/client/`, a client's own sign-in: progress, work done, what is next and their monthly reports |
| Training pack | `docs/` | `call-script.md` and `objections.md` (written from `src/cc/script.js` by `node scripts/call-script-docs.mjs`), `onboarding.md`, `fulfillment-playbook.md` |

Stack: one Cloudflare Worker with static assets plus D1 (SQLite), the same pattern as `hunt/` in this repo. The front end is plain HTML, CSS and ES modules with no framework. A small esbuild step bundles and hashes it into `public/build/` (see Public site design). Three.js is bundled into the gem's Web Worker; there are no runtime dependencies from a CDN.

## Public site design

The landing page is built to feel premium and alive while staying honest, fast and accessible.

### Front-end build

The page's JavaScript and CSS live in `web/` and are built into `public/build/` by **`npm run build`** (`scripts/build.mjs`, esbuild). The build output is committed, so Cloudflare deploys it as it is, and `npm test` fails if it is out of date. Build after every change in `web/`.

- Every file in `public/build/` has a content hash in its name, so the Worker serves it with `cache-control: public, max-age=31536000, immutable`. HTML is revalidated on each visit (`max-age=0, must-revalidate`, a cheap 304), so a deploy shows up at once (`cacheControl()` in `src/http.js`).
- `web/critical.css` (tokens, nav, hero, buttons) is minified and inlined into `index.html`. Its sha256 goes into `src/csp-hashes.js`, and the CSP allows exactly that one `<style>` block and nothing else inline.
- Only what the first paint needs is inline (about 19 KB): hover, scroll and menu states load with the deferred stylesheet. The build also writes `public/_br/index.html.br`, the home page at maximum Brotli quality (about 12 KB). The Worker sends it to browsers that accept `br` (with `encodeBody: "manual"`, so the runtime does not compress it again), which keeps the page inside a phone's first network round trip; Cloudflare's on-the-fly compression gives about 15.5 KB. Other browsers get the plain file. Note: the Worker module may export only functions (workerd refuses other exports; a test checks this).
- `web/site.css` (everything below the fold) loads without blocking the first paint (`media="print"` until `app.js` switches it on, with a `<noscript>` copy).
- The JavaScript is split. `app.js` (nav, forms, about 5 KB compressed) loads first. Then `fx.js` (effects), `scan.js` (the check takeover), `gem/client.js` and the gem's Web Worker load only when needed. `vitals.js` loads on localhost only.
- `npm run gem:still` (`scripts/gem-still.mjs`) renders the gem's static image with the same Three.js code in headless Chromium and saves it as WebP in `web/img/`. Run it, then `npm run build`, after changing `web/gem/core.js`.
- Cloudflare serves everything over its CDN with Brotli and HTTP/3. Both are on for the gleydemarketing.com zone.

| Source | Loads | What it does |
|---|---|---|
| `web/app.js` | always | Nav, forms, the click ripple, scroll reveals, booking prefill, adaptive quality (`html.lite`) |
| `web/nav.js` | with `app.js` | Floating glass nav: sliding highlight, active section, shrink and progress on scroll, hide on fast scroll down, phone menu |
| `web/ticker.js` | with `app.js` | The one shared `requestAnimationFrame` loop. It sleeps when idle and pauses in hidden tabs. |
| `web/fx.js` | after `app.js`, home page only | Illustrative AI chat, count-up facts, sticky "how it works", magnetic buttons, tilt cards, sparkles, parallax, mobile bottom bar; pauses hero animations off screen |
| `web/gem/*` | when the page is idle, not in light mode or with reduced motion | The live 3D brilliant-cut gem (Three.js, about 138 KB compressed), drawn by a Web Worker on an OffscreenCanvas. It crossfades in over the static WebP. |
| `web/scan.js` | when the check form is near or focused | Fullscreen scan takeover, results view, fix cards, score-card image |
| `public/report.css` | report pages only | Standalone light theme for `/r/<token>` |
| `public/cc/base.css` | Command Center only | The Command Center's own base styles |

### The hero gem

- **Shape:** a round brilliant cut built in code: table, 8 stars, 8 bezels, 16 upper girdle facets, 8 pavilion mains and 16 lower girdle facets (57 facets plus a 16-panel girdle). Every kite facet is exactly flat.
- **Material:** `MeshPhysicalMaterial` with transmission, IOR 2.4, thickness, clearcoat and dispersion.
- **Lighting:** a small studio generated on a canvas (no image download). A patterned backdrop is drawn only into the transmission buffer, which gives the facets their kaleidoscope look while the canvas stays transparent.
- **Motion:** slow spin and float, a spring tilt toward the pointer (device tilt on phones that allow it without asking), a sweeping light, sparkles that each twinkle about once every 3.7 s, a glow that blooms once on load, and a faint reflection on the chat card's glass.
- **Steady frame rate:** the pixel ratio is capped at 2 and steps down automatically when frames run slower than 50 fps.
- **Fallback:** the 3D gem stops when it is off screen or the tab is hidden. Without OffscreenCanvas or WebGL 2, in light mode, or with reduced motion, the static image stays, with a CSS shimmer.

### Rules the design follows

Several of these are checked by `test/site.test.js`.

- **Real proof only.** Every number in the fact strip comes from the code (checks, crawlers, categories, page limit, meeting length). The demo chat says "Illustration". There are no testimonials, logos, customer counts or countdown timers. The "potential score" is worked out on the server with the same scoring and labelled an estimate.
- **Report grades and scan tiers use the same names and cut-offs:** Dominant (85+), Visible (65+), Barely There (40+) and Invisible.
- **Safety.**
  - Nothing flashes faster than 3 times a second: every looping animation lasts at least 1 second.
  - With `prefers-reduced-motion`, the gem stays still with no sparkles, the nav border and shines stop, and other animations become simple fades.
  - `prefers-reduced-data`, Save-Data, a 2G/3G connection, under 4 GB of memory or under 4 CPU cores switch on light mode: static gem, no backdrop blur.
  - Sound is off by default.
- **Speed.**
  - Animations move only `transform` and `opacity`, even the nav's sliding highlight (two caps and a stretched middle) and its travelling border (a rotating layer masked to a ring).
  - Scroll effects use IntersectionObserver, CSS scroll timelines (the nav's progress bar) or one passive listener feeding the shared frame loop.
  - The phone menu is solid glass rather than a full-screen backdrop blur, which was the slowest thing to paint.
  - Metric-matched fallback fonts (Arial or Roboto scaled to Sora's widths) mean the font swap moves nothing.
- **Accessibility.**
  - Skip link first. The menu button has `aria-expanded`. The open menu traps focus, closes with Escape, and makes the page behind it `inert`. The active nav link has `aria-current`. Focus rings are visible.
  - The "Free check" button is white on a gradient that never drops below 4.6:1 contrast.
- **CSP.** No inline scripts or style attributes. The single inline `<style>` is allowed by hash.
- **Font.** Sora (SIL Open Font License), self-hosted at `public/fonts/sora-latin.woff2`, one variable file (weights 600 to 800), preloaded, `font-display: swap`.

### Speed: Lighthouse, mobile (simulated mid-range phone on 4G)

Same machine, same conditions, run alternately: the old site (commit `1488de6`) and the new one, each behind a local stand-in for Cloudflare's edge (light Brotli, or the Worker's pre-compressed page passed through). Five runs each; ranges, then the median.

| | Performance | Accessibility | Best Practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| Before | 100 | 100 | 100 | 100 | 1.1 to 1.2 s | 1.3 to 1.6 s (1.5) | 0 to 20 ms | 0 |
| After | 100 | 100 | 100 | 100 | 1.0 to 1.1 s | 1.1 to 1.5 s (1.4) | 20 to 40 ms | 0 |

The home page document is 13.3 KB on the wire with headers, against 9.3 KB before, but there is no render-blocking stylesheet any more, so the first paint comes sooner. The after page also carries the gem image and the nav (total 89 KB against 63 KB; JavaScript 16 KB against 13 KB). TBT is a little higher because of that JavaScript, and is far below the 200 ms "good" limit.

Live runs (Lighthouse from the build container, 10 Dec 2026): before 99 / 100 / 93 / 100, FCP 1.6 s, LCP 1.6 s, CLS 0; after 99 / 100 / 93 / 100, FCP 1.7 s, LCP 1.7 s, TBT 0 ms, CLS 0. Those runs go through the container's intercepting proxy, which strips the site's compression and applies its own (it reports the page at 16.8 KB; Cloudflare actually sends 12.3 KB), so they overstate the new page's size and are not a fair comparison. Re-check from a normal connection with PageSpeed Insights.

Best Practices 93 on the live site comes from Cloudflare Web Analytics' automatic beacon, which our CSP blocks: it is not part of this code.

Fixed after the first live run: the live page showed CLS 0.015 on slow loads. The Sora headline font sometimes arrived after first paint and re-wrapped the headline (now `font-display: optional`; it is preloaded, so it shows whenever it arrives in time and always from cache). Before the deferred stylesheet loaded, a few below-the-fold elements made the phone page 490 px wide (now clipped in the critical CSS; an e2e step checks the first paint fits 360 px).

Also measured:

- **Smoothness.** No main-thread long tasks while scrolling the whole page and hovering the nav and hero, on a phone with 4× CPU slowdown and on desktop, with the live gem running.
- **Interactions.** Interaction latency on the phone with 4× CPU slowdown: about 60 to 90 ms for the menu button, "Free check" and the hero buttons. Menu links come in about 120 ms after closing; scrolling starts on the next frame.

Tried and reverted, because it made a metric worse: `content-visibility: auto` on the sections below the fold added a small layout shift (CLS 0.015) with no gain in LCP. Lazy-loading the gem image (to keep it off the phone's first requests) delayed the desktop LCP from about 0.25 s to 0.7 to 0.9 s; it now loads eagerly at low priority instead.

To see Core Web Vitals in the console, run the site on `localhost` or `127.0.0.1` (`web/vitals.js`).

## Editable business settings

Everything you are likely to change is in **`src/config.js`**:

- `PACKAGES`: names, setup and monthly prices, and what each tier includes. Reports and the PDF read prices from here.
- `NEW_YEAR_RATE`: the lower monthly prices for clients who sign by its end date. The site, reports and new deals go back to the full price on their own after that date.
- `CALLER_COMMISSION`: what the caller who booked the meeting earns from a client's setup fee and first monthly payments. Owners can set other rates for one caller on the Team page, and a deal keeps the rates it was recorded with. A caller only ever sees their own rate.
- `OWNER_MONEY`: the owners-only Money tab (owner pay, the estimated card fee, expense categories).
- `CALLER_TERMS`: the points every caller ticks "I agree" to. Change `version` when a point changes and everyone is asked again at their next sign-in.
- `CALLER_RULES`: the first-week rule (a first call within so many days of approval). Nothing happens on its own: owners get a list, a reminder button and a link to pause the account.
- `LEAD_AUTOFILL`: the niches (recommended or on hold), how many businesses each caller holds, and which states are handed out to callers.
- `MEETINGS`: team time zone, meeting length, booking window and notice period.
- `REMINDERS`: the reminder emails before a booked meeting, including the morning note to the caller who booked it (`bookerMorningHour: null` turns that one off).
- `CALLER_GOALS`: daily call and conversation goals, weekly meeting goal and the lead lock time.
- `CALLING_HOURS`: the default calling window (8 a.m. to 9 p.m. local) and the per-state overrides (**draft, confirm with counsel**).
- `LIMITS`: rate limits and fetch limits for the audit.
- `TRAFFIC`: the site's own visitor count (see Visitor counting).
- `CLIENT_NUMBERS`: the client's own numbers an owner types in each month (calls, website clicks, direction requests, reviews, enquiries, customers who said an AI app sent them); they open the monthly report. Nothing is fetched or estimated.
- `BRAND`: names and the contact email (info@gleydetechnologies.com).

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

`create-user` prints a temporary password once. You can pass `--password` to set one yourself. Sign in at `/team/` and change it with the **Password** button. Run the command again with the same email to reset a password.

### Tests

```bash
npm test        # unit and integration tests: audit checks, SSRF guard, report/PDF, worker, Command Center, clients, Stripe
npm run e2e     # Playwright: public site, free check, report, PDF, contact, caller flow, compliance, admin flow
```

`npm run e2e` starts `tests/server.mjs`. That server runs the real Worker in Node with an in-memory D1 and a fake "internet" of fixture websites, so it needs no network and no Cloudflare account. To click around a seeded Command Center yourself:

```bash
node tests/server.mjs 8790 --seed
```

Then sign in at http://127.0.0.1:8790/team/ as `sam@gleyde.test`, `tristan@gleyde.test` (admins), or `alex@gleyde.test` or `bo@gleyde.test` (callers). The password is `test-password-123`.

## Environment variables

Set plain variables in `wrangler.jsonc` under `vars`. Set secrets with `npx wrangler secret put NAME` (in production) or in `.dev.vars` (locally). Nothing secret ever reaches the browser.

| Name | Kind | Required | Purpose |
|---|---|---|---|
| `SITE_URL` | var | yes | Public origin used in report links, emails and invites, e.g. `https://gleydemarketing.com` |
| `RESEND_API_KEY` | secret | for email | Sends contact-form, new-lead and meeting emails through [Resend](https://resend.com). Without it, everything is still saved in D1 and shown in Command Center → Messages. |
| `EMAIL_FROM` | var | for email | The sender, e.g. `Gleyde Marketing <hello@example.com>`. The domain must be verified in Resend. |
| `IP_HASH_SALT` | secret | recommended | A salt for hashing IPs in the rate-limit table. Use any long random string. |
| `GOOGLE_PLACES_API_KEY` | secret | optional | Enables the Google Business Profile checks (rating, review count, NAP match). Without it, those checks show "Not run" with a reason. |
| `PAGESPEED_API_KEY` | secret | optional | Enables the PageSpeed Insights check and the client toolkit's speed and mobile check. Without it, that check shows "Not run". |
| `GEMINI_API_KEY` | secret | optional | Client toolkit: asks Gemini the AI questions automatically through Google's **free tier**. Make the key in Google AI Studio on a Google Cloud project with **no billing account**, so Google can never charge (it refuses after its free daily limit). Without it, Gemini answers are pasted by hand. |
| `LEADS_SYNC_TOKEN` | secret | optional | Only for running the leads pull by hand from your own computer (32+ random characters). The monthly GitHub job does not need it: it signs in with GitHub's OIDC token, which the Worker checks against `LEAD_AUTOFILL.github`. |
| `MEETING_VIDEO_URL` | var | optional | A fixed video room (Zoom or Google Meet) for every meeting. Without it, each meeting gets its own Jitsi Meet link. |
| `DISCORD_OWNERS_WEBHOOK` | secret | optional | Webhook URL of the private #owners channel in the team Discord (#owners > Edit Channel > Integrations > Webhooks > New Webhook > Copy URL). Posts an alert when a meeting is booked, someone runs the free check, a Stripe payment comes in, fails or is refunded, a new caller signs up, or the site hits an error (at most one alert per kind of error every 30 minutes). Alerts carry only the business name, city, time, amount and a caller's first name; emails and phone numbers are blanked out. Code: `src/discord.js`. |
| `STRIPE_SECRET_KEY` | secret | for Stripe | A Stripe **restricted** key with write access to Prices, Payment Links and Subscriptions only. Used to make one payment link per closed deal and to start monthly billing. |
| `STRIPE_WEBHOOK_SECRET` | secret | for Stripe | The signing secret (`whsec_...`) of the webhook endpoint `https://gleydemarketing.com/api/stripe/webhook`. |
| `GOOGLE_CLIENT_ID` | secret | for per-meeting Google Meet | OAuth client ID from Google Cloud (see "Google Meet for booked meetings"). |
| `GOOGLE_CLIENT_SECRET` | secret | for per-meeting Google Meet | The same OAuth client's secret. Also the key that encrypts the stored Google refresh token. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | variable, secret | optional | Cloudflare Turnstile on the free check, booking and message forms (`src/turnstile.js`). Off until both are set; then the home page may load Cloudflare's script. |

## Google Meet for booked meetings

Every booked meeting (website, caller or owner) gets its own Google Calendar event on the info@gleydetechnologies.com calendar (`BRAND.meetingHost`), with its own Google Meet link and the business, Tristan and Sam as guests. Google Meet lets invited guests (and anyone signed in on gleydetechnologies.com) straight in; anyone else knocks. Canceling a meeting on the Calendar page deletes its Google event. If Google is not connected or fails, the meeting uses the shared room in `MEETING_VIDEO_URL` and the team email says why. Code: `src/google.js`.

Setup (once):
1. Google Cloud console, signed in as a gleydetechnologies.com user: create a project, enable the **Google Calendar API**.
2. Google Auth Platform > Branding: app name "Gleyde Marketing", Audience: **Internal** (only gleydetechnologies.com accounts; Internal apps need no Google review, and their sign-ins don't expire after 7 days).
3. Clients > Create client > Web application. Authorized redirect URI: `https://gleydemarketing.com/api/cc/google/callback`. Save the client ID and secret with `npx wrangler secret put GOOGLE_CLIENT_ID` and `npx wrangler secret put GOOGLE_CLIENT_SECRET` (or Cloudflare dashboard > Worker > Settings > Variables and Secrets).
4. Command Center > Calendar > **Connect Google**, and sign in as info@gleydetechnologies.com. Any other account is refused.

## Stripe payments

Owners make a payment link for each closed deal on **Payouts**. At checkout the client pays only the setup fee. The monthly subscription is created on hold (a Stripe trial of `STRIPE.holdDays`, 730 days, Stripe's longest) and starts only when an owner presses **Start billing** on Payouts, once the work is delivered. That charges month 1 the same day, and Stripe bills on that date every month after. When Stripe reports a paid invoice, the matching caller commission is marked owed on its own: the checkout invoice is the setup fee, each later one the next month. Links made before Start billing existed (`deal_payments.billing = 'auto'`) charged setup and month 1 together, so their first invoice covers both. Code: `src/stripe.js`.

Setup (once, in the Stripe dashboard):
1. Developers > API keys > Create restricted key. Give it **Write** on Prices, Payment Links and Subscriptions and nothing else. Save it with `npx wrangler secret put STRIPE_SECRET_KEY`.
2. Developers > Webhooks > Add endpoint: `https://gleydemarketing.com/api/stripe/webhook`, events `checkout.session.completed`, `checkout.session.async_payment_failed`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`, `customer.subscription.deleted` (the last one lets the Money tab stop counting a cancelled plan). Save its signing secret with `npx wrangler secret put STRIPE_WEBHOOK_SECRET`.
3. Try it in test mode first (test keys and a test webhook), with card 4242 4242 4242 4242.

Refunds and failed payments show in the Activity log and as an alert in the owners' Discord channel: undo a client payment by hand on Payouts if needed.

**Bank payments (ACH).** To let clients pay from a bank account (a lower fee than a card), turn on "ACH Direct Debit" in Stripe's payment method settings. A bank payment takes a few business days to clear, and nothing is marked paid until Stripe reports `invoice.paid`. If the bank payment fails after checkout, Stripe sends `checkout.session.async_payment_failed`: the owners get an alert, and because a payment link only works once, the next step is to open the client in Stripe and send them the unpaid invoice from there.

**Delete deal** (Payouts, owners only): for a deal recorded by mistake or a test deal. Tick the box and type the business name. It removes the deal, its commission rows, terms and Stripe records, turns its Stripe payment link off, and puts the lead back to Meeting Held. It is refused while any of its commission is marked paid to the caller (undo that first). A subscription the client already started keeps running: cancel it in Stripe.

## Automatic leads

Callers never import lists. Each niche in `LEAD_AUTOFILL` (`src/config.js`) maps to Overture Maps categories (free open map data, [overturemaps.org](https://overturemaps.org); licenses CDLA Permissive 2.0, Apache 2.0 and CC0, which allow storing and business use with credit).

1. **The pull.** `.github/workflows/visibility-leads.yml` runs every day, on the 3rd of each month (a full check after Overture's monthly release), when the workflow or pull script changes on main, or by hand from the Actions tab. It signs in to the Worker with GitHub's own OIDC token (only this repo's workflow on `main` is accepted), so there is no secret to set. `scripts/overture-leads.py` reads the newest Overture release and keeps complete, open businesses (name, phone, website, city, state) anywhere in `LEAD_AUTOFILL.area` (the whole US, about 1.2 million) whose category belongs to a niche, one per phone number. It sends only new or changed ones (it compares fingerprints with what the pool holds) and removes ones the pull no longer lists, unless they already became leads. They wait in the `lead_pool` table.
   - **Staying inside the plan.** The account is on Workers Paid, which includes 50 million D1 row writes a month. The job stays under half of that: it touches at most `LEAD_AUTOFILL.maxPerDay` businesses a UTC day (nearest first; the Worker keeps the count, and the workflow is scheduled four times a day because GitHub sometimes skips a scheduled run), writes at most `maxWritesPerDay` rows a day, and stops once the database passes `maxDbMB`. Once the pool holds `poolCap` businesses the job stops for good: it no longer reads Overture or adds, changes or removes anything. Daily runs reuse the pool list the last run saved (GitHub Actions cache) instead of reading the whole pool; the run on the 3rd reads it again and recounts.
   - **Counts.** "Businesses waiting" comes from `lead_pool_stats`, kept current by the sync and the top-up, so owner pages never count a million rows.
2. **Daily top-up.** The Worker's cron (`triggers` in `wrangler.jsonc`, 8 AM Detroit) gives every active caller whose niche matches a `LEAD_AUTOFILL` name up to `perCaller` "New" leads, nearest to `LEAD_AUTOFILL.area.home` (Detroit) first: in rings of `ringMiles`, best listings first inside each ring. It also runs when an admin sets a niche, after every call a caller logs and whenever a caller opens Leads or Start calling, so a busy caller never runs dry.
   - **Only some states reach callers.** `LEAD_AUTOFILL.handOutStates` lists the states whose businesses are handed out (Michigan and nearby states until the other states' calling rules have been checked). The pool still holds the whole country.
   - **Niches on hold.** A niche with a `hold` line cannot be picked and hands out nothing (set where the listed phone is often a personal cell). Niches marked `recommended` are shown first.
3. **Never called twice.** The top-up skips numbers on the do-not-call list and any number already in the leads table (any status, any caller), and a pool business is only ever handed out once.

Try a pull without sending anything: `node scripts/autofill-config.mjs > /tmp/a.json && python3 scripts/overture-leads.py /tmp/a.json --dry-run` (needs `pip install pyarrow`).

## Visitor counting

The site counts its own visitors (`src/traffic.js`, settings in `TRAFFIC`). There are no cookies and no outside script, and nothing is put in the visitor's browser.

- **What is counted.** One view when a person opens a public page. Known crawlers and other programs, and anyone signed in to `/team`, are left out. Reports opened from a link are counted together, never one by one.
- **What is kept.** One row per day, page and source, with two numbers: views and visitors. To count a person once a day, a one-way hash of the day, the connection and the browser type is kept until the next day's cleanup. The IP address itself is never stored.
- **Where a visitor came from** is a tag on the link (`?utm_source=` or `?src=`), or else the site that linked here.
- **Where owners see it.** Owner > Overview.
- The privacy notice (`public/privacy/index.html`) describes exactly this. Change the notice whenever this changes.

## Do Not Call Registry, follow-ups and paying ahead

- **Registry lists** (`src/cc/registry.js`, settings in `REGISTRY`). An owner downloads the full list for each area code from telemarketing.donotcall.gov and loads it on Owner > Do not call. While a list is current (31 days), new leads come only from the checked area codes and listed numbers are blocked. With no list loaded, leads are handed out as before.
- **After a meeting** (`src/cc/followups.js`, days in `FOLLOW_UPS`). "Needs you" lists calls nobody marked and notes that are due. The Calendar page writes each of the three notes out; an owner sends it from their own email and presses Mark sent. The site never sends one.
- **Paying ahead** (`PAY_AHEAD`). From the end of the New Year rate, a deal can be billed 3 or 12 months at a time at 10% off. `deal_terms.monthly_cents` holds the price after the discount and `pay_months` the months per charge. Refund terms are in section 6.9 of the client agreement.
- **Paid, not yet a client.** Once a setup fee is paid, Home and Clients say so, and the Add button fills in what the lead already holds.

## Backups, alerts and the uptime check

- **Backup.** Owner > Overview > **Download backup** gives an owner one JSON file with every business table, to keep somewhere private outside Cloudflare (`src/cc/backup.js`). Nothing that signs someone in is in the file (password hashes, sessions, sign-in links, the Google connection), and neither is the pool of businesses not handed out yet. It is a copy to read or rebuild from by hand, not a one-press restore. The owners' Home page reminds them when the last download is more than a week old.
- **Weekly copy in Google Drive.** Once a week the daily cron saves the same file to a "Gleyde Marketing backups" folder in the info@ Google Drive (`src/cc/drive-backup.js`). Off until an owner turns on the Google Drive API in the Google Cloud project and presses **Reconnect** on the Calendar page, allowing Drive. The permission is `drive.file`: the site sees only files it made. The newest 12 copies stay; older ones go to Drive's trash. A failed copy shows under "Needs you" and is tried again the next day.
- **Error alerts.** When a request fails on our side, a timed job fails, or the database's daily write limit is reached, the owners' Discord channel gets one alert per kind at most every 30 minutes (`src/discord.js`, needs `DISCORD_OWNERS_WEBHOOK`).
- **Uptime check.** `.github/workflows/visibility-uptime.yml` loads the home page, the team app and `/api/health?deep=1` (which also asks the database) every 15 minutes from outside Cloudflare (`scripts/uptime-check.mjs`). Discord is told once when the site goes down and once when it is back. For that, add `DISCORD_OWNERS_WEBHOOK` as a GitHub Actions secret (Settings > Secrets and variables > Actions); without it the only alarm is GitHub's own email about the failed run. The runs are free while this repository is public. If it is made private, change the schedule to hourly or use a free outside monitor.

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

1. **Custom domain.** In the Cloudflare dashboard, go to Workers & Pages → gleyde-visibility → Settings → Domains & Routes and add `gleydemarketing.com` (or your choice). Update `SITE_URL`, `public/sitemap.xml`, `public/robots.txt`, `public/llms.txt` and the JSON-LD URLs in `public/index.html` to match.
2. **Admin hours.** Each admin opens Calendar → "Your weekly availability" and saves their hours. Booking only offers times when **every** admin with hours entered is free (`MEETINGS.requires`).
3. **Callers.** Admins add callers under Team. Each caller gets a temporary password.
4. **Search engines.** Submit `sitemap.xml` in Google Search Console and Bing Webmaster Tools.

The account is on the Workers **Paid** plan. A full audit fetches up to 8 pages and parses them, which can exceed the Free plan's 10 ms CPU limit on large sites. Merging into `main` deploys the Worker (Cloudflare Workers Builds). CI (`.github/workflows/visibility.yml`) runs the unit tests, the e2e suite and a deploy dry run on every change to `visibility/`.

## Security

- **Headers on every response.** The Worker runs before the static assets, so every response gets these headers:
  - A strict CSP: no inline script or style, `frame-ancestors 'none'`, `form-action 'self'`.
  - HSTS: two years, `includeSubDomains`, `preload`.
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`.
  - Permissions-Policy, COOP and CORP.
  - `/api`, `/r`, `/cc` and the `/team/` page are also `noindex` and `no-store`.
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
  - CSV parsing (src/cc/csv.js, used by tests and the demo seed; there is no CSV upload on the site) guards against formula injection.
  - All output is escaped. The front end only uses `textContent`.
- **Rate limits.** Audits are limited to 3 per day per IP, the contact form to 5 per hour, and logins to 10 per 15 minutes. Counters are keyed on a salted hash of the IP. On top of the per-IP limits (all numbers are `LIMITS` in `src/config.js`):
  - Wrong passwords are also counted per account, from every connection together: 20 in 15 minutes pauses sign-in to that account.
  - Wrong 2-step sign-in codes are counted per account too (below): 5 in 15 minutes or 20 in a day pause sign-in with a code.
  - Site-wide daily caps on what strangers can trigger that sends email from our domain (sign-ups, website bookings, results emails, contact messages), so nobody can use up the email allowance or use the site to send junk.
- **Hardening from the Dec 19 2026 security review** (`test/security.test.js` keeps each one closed):
  - "Create account" with an owner's address never changes an account that already exists. Before, anyone could type an owner's address with their own password, and one click on the emailed link (or a mail scanner opening it) reset that owner's password to theirs.
  - Website links on leads and contact messages are saved only as plain http(s) addresses, and the /team page refuses to make a link from anything else.
  - Names typed into public forms cannot carry links or addresses into the emails we send.
  - A website booking never reopens a client (Closed Won) or a do-not-call lead, and a free check never replaces the contact saved on an existing lead or lands on a different business.
  - Plain http on gleydemarketing.com is redirected to https by the Worker itself, and request bodies are cut off at the size cap even without a content-length.
  - `/.well-known/security.txt` tells researchers where to report a problem.
- **Auth.**
  - Passwords use PBKDF2-SHA256 with 100,000 iterations and must be at least 12 characters.
  - Session tokens are random. Only their SHA-256 hash is stored, and they expire after 12 hours (after 30 days with "Keep me signed in" ticked; both numbers are `SESSIONS` in `src/config.js`).
  - The session cookie is `__Host-`, `HttpOnly`, `Secure` and `SameSite=Strict`.
- **2-step sign-in for owners** (`src/cc/twostep.js`, settings in `TWO_STEP` in `src/config.js`, `test/twostep.test.js`).
  - **Turning it on.** Each owner does it for their own account: **Password** at the top of /team, then **2-step sign-in**. It asks for the password, shows a QR code and a key for an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and others), and is on once a first code from the app is typed. Every other browser signed in to that account is then signed out. Nobody can turn it on or off for someone else, the other owner included.
  - **Signing in.** The password, then a 6-digit code from the app (TOTP, RFC 6238). The page asks for the code only after the password is right, so it never tells a stranger which accounts have it on. A browser that is kept signed in is not asked again until that sign-in ends.
  - **Recovery codes.** Ten one-time codes are shown once at setup, for a lost phone. Only their hashes are stored. A new set can be made at any time with a code from the app, and the old set then stops working.
  - **Wrong codes.** They are counted per account, and only after the password was right. Past the limit, sign-in with a code pauses and the owners' Discord channel is told, because whoever is trying already has the password. A new password ends the pause: always when it is changed while signed in, and once a day through an emailed reset link (so someone who reads the owner's email cannot reset again and again to keep guessing).
  - **A password reset by email does not turn it off.** The new password still needs a code.
  - **What never leaves the server.** After setup, the key, the recovery codes and their hashes are never sent to a browser, and the backup file leaves them out. The QR code is drawn in the browser by our own small encoder (`public/cc/qr.js`), so the key is never handed to a QR service or a third-party library.
  - **Lost phone and no recovery codes.** There is no way back in through the site, on purpose. Whoever holds the Cloudflare account opens the D1 console (Storage & Databases > D1 > `visibility-db` > Console) and runs the line below with that owner's sign-in email in place of the example. The owner then signs in with the password alone and can turn 2-step sign-in on again.
    ```sql
    UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last_step = NULL, totp_on_at = NULL, recovery_codes = NULL WHERE email = 'owner@example.com';
    ```
- **Roles.** Callers never receive financials, payout data, other callers' notes (every note is for its writer and the owners only) or other users' emails. The server enforces this on every API route, and the e2e suite tries the admin URLs as a caller to prove it.
- **Reports.** Each report lives at an unguessable 32-character token and is marked `noindex`.

## Honesty rules built into the product

- Every check is pass, warn, fail or **Not run**, with the reason it could not run. No result is invented.
- The landing page, FAQ, reports, call script and training docs never promise rankings or AI mentions.
- The caller screen only offers "Say this" lines taken from the real check results.
- A caller sees only their own commission rate and what they have earned, never another caller's pay, the owners' pay or the range rates are set from.
- The example on the home page is a made-up business with sample numbers, and says so. Its scores are what the real check gives the made-up website (`scripts/example-site.mjs`), and `node scripts/example-shots.mjs` remakes the pictures.
- The client's own numbers in a monthly report are typed in by an owner from the client's Google listing or from the client. Nothing is estimated, and an empty box is left out.

## Known limits and things to review

- **The tests never touch the internet.** Every check is tested against fixture sites, because the build sandbox blocks outside sites and DNS-over-HTTPS. After a change to a check, run it on a few real websites from `/team`.
- **Google Places data** comes with Google's caching and display terms. Review them before you store or show Places data beyond the audit.
- **Calling hours and the per-state overrides** are a starting point, not legal advice. Have counsel confirm them, along with DNC registry scrubbing and any state registration you need. The internal DNC list does **not** replace the National Do Not Call Registry. Until that review, callers are only given businesses in `LEAD_AUTOFILL.handOutStates`, and the niches where the listed phone is often a personal cell are on hold.
- **The caller terms and the privacy notice** were written in plain words and have not been reviewed by a lawyer.
- **This repository is public.** Never commit a personal email address, a phone number, a client's details or a secret. The team chat invite (`TEAM_CHAT`) and the meeting room (`MEETING_VIDEO_URL`) are in the code, so replace both if the repository is made private.
