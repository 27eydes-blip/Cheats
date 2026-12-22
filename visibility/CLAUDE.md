# Gleyde Marketing: notes for Claude Code

Gleyde Marketing is a division of Gleyde Technologies, LLC. Sam Eyde III is CEO and founder; Tristan Kerr is COO and CFO. Both are admins of the Command Center. Read `README.md` for setup, deploy and security details, and `TRISTAN-START-HERE.md` for how the team works. The site is live at gleydemarketing.com.

## Stack and layout
- One Cloudflare Worker (`src/worker.js`) with static assets (`public/`) and D1 (`migrations/`).
- Plain HTML, CSS and ES modules, no framework. Page JS and CSS live in `web/` and are bundled into `public/build/` (hashed names) by `npm run build`: run it after any change in `web/` and commit the output (`npm test` checks it is current). Do not load anything from a CDN; libraries (only Three.js so far, in the gem worker) are bundled at build time. The one exception is Cloudflare Turnstile on the public forms (`src/turnstile.js`), which cannot be bundled: it loads only after an owner has set its two keys.
- `run_worker_first` is on, so every response gets the security headers from `src/http.js`.
- Business settings (prices, caller commission, goals, calling hours, niches, limits) live only in `src/config.js`. Never hardcode them anywhere else.
- Training docs live in `visibility/docs/`. `call-script.md` and `objections.md` are written from `src/cc/script.js` by `node scripts/call-script-docs.mjs`; never edit them by hand. The repo root `docs/` folder belongs to another project.

## Commands (run from `visibility/`)
- `npm test`: unit and integration tests. Must pass.
- `npm run e2e`: Playwright test of the whole app, then the first client's whole path (`tests/e2e-client1.mjs`, with a pretend Stripe and Google). Must pass.
- `node tests/server.mjs 8790 --seed`: demo with fake data and fake websites. Every seeded login uses the password `test-password-123`.
- `npm run dev`: wrangler dev. Run `npm run db:migrate:local` and `npm run create-user` first.
- `npx wrangler deploy --dry-run`: checks the production build.

## Rules
- **Content security policy.** The CSP forbids inline `<script>` and `style=` attributes. Use classes, external files, or CSSOM in JavaScript. The one inline `<style>` (the home page's critical CSS) is allowed by a hash that the build writes to `src/csp-hashes.js`; never hand-edit that block in `index.html`.
- **Escaping output.** Front-end code uses `textContent` (and the `el()` helper in `public/cc/cc.js`), never `innerHTML` with data. Server HTML goes through `escapeHtml`.
- **Server-side checks.** Validate every input on the server. Command Center routes must check the user's role on the server. Callers must never receive financials, payouts, other users' emails or other callers' notes (every note is for its writer and the owners only). A caller sees only their own commission rate: never another rate, the owners' pay or the range rates are set from. Callers never say a price, a plan or a deal, and never name the owners ("our team").
- **SSRF guard.** Outbound fetches of user-supplied URLs must go through `safeFetch` in `src/ssrf.js`.
- **2-step sign-in.** An owner can add a code from an authenticator app to their own sign-in (`src/cc/twostep.js`, `TWO_STEP` in `src/config.js`). The key and the recovery codes are shown once at setup and never sent to a browser again, and no account can turn it on or off for another. `currentUser()` in `src/cc/auth.js` must not read the 2-step columns: it runs on public pages before those columns are sure to exist.
- **Honesty.** Never promise rankings or AI mentions. Never invent audit data: a check that cannot run returns `skip`, with the reason. Scripts must not be deceptive. The home page example is a made-up business and says so; its numbers come from the real check (`scripts/example-site.mjs`).
- **Secrets and personal details.** Secrets go in `wrangler secret` or `.dev.vars`, never in the repo or the client. This repository is public: never commit a personal email address, a phone number, a home address or a client's details.
- **Database changes.** Add a new numbered file in `migrations/`. Never edit an applied one. Production gets new tables and columns from the code that creates them when first needed (the `ensure` functions), not from `wrangler d1 migrations`, so every schema change needs both the migration file (the tests build their database from these) and the matching ensure code.
- **Testing.** Add or update tests with every change, and run both suites before committing.
- **Branches.** Work on your own branch and open a draft pull request into `main`. Merging into `main` deploys to gleydemarketing.com (Cloudflare Workers Builds), so merge only what an owner has approved and only with both test suites passing.
- **Nothing sends on its own.** No report is sent on a timer: every report is run by hand. The only timed emails are reminders for a meeting someone booked. The weekly backup copy (`src/cc/drive-backup.js`) goes to the company's own Google Drive, only after an owner has allowed it. Any new button on `/team` that does something asks first (`askFirst`, `askTick` or `askChange` in `public/cc/cc.js`), never the browser's `confirm()`.
