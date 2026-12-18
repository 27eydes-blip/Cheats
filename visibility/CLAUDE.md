# Gleyde Marketing: notes for Claude Code

Gleyde Marketing is a division of Gleyde Technologies, LLC. Sam Eyde III is CEO and founder; Tristan Kerr is COO and CFO. Both are admins of the Command Center. Read `README.md` for setup, deploy and security details, and `TRISTAN-START-HERE.md` for how the team works.

## Stack and layout
- One Cloudflare Worker (`src/worker.js`) with static assets (`public/`) and D1 (`migrations/`).
- Plain HTML, CSS and ES modules, no framework. Page JS and CSS live in `web/` and are bundled into `public/build/` (hashed names) by `npm run build`: run it after any change in `web/` and commit the output (`npm test` checks it is current). Do not load anything from a CDN; libraries (only Three.js so far, in the gem worker) are bundled at build time.
- `run_worker_first` is on, so every response gets the security headers from `src/http.js`.
- Business settings (prices, payout split, goals, calling hours, limits) live only in `src/config.js`. Never hardcode them anywhere else.
- Training docs live in `visibility/docs/`. The repo root `docs/` folder belongs to another project.

## Commands (run from `visibility/`)
- `npm test`: unit and integration tests. Must pass.
- `npm run e2e`: Playwright test of the whole app. Must pass.
- `node tests/server.mjs 8790 --seed`: demo with fake data and fake websites. Every seeded login uses the password `test-password-123`.
- `npm run dev`: wrangler dev. Run `npm run db:migrate:local` and `npm run create-user` first.
- `npx wrangler deploy --dry-run`: checks the production build.

## Rules
- **Content security policy.** The CSP forbids inline `<script>` and `style=` attributes. Use classes, external files, or CSSOM in JavaScript. The one inline `<style>` (the home page's critical CSS) is allowed by a hash that the build writes to `src/csp-hashes.js`; never hand-edit that block in `index.html`.
- **Escaping output.** Front-end code uses `textContent` (and the `el()` helper in `public/cc/cc.js`), never `innerHTML` with data. Server HTML goes through `escapeHtml`.
- **Server-side checks.** Validate every input on the server. Command Center routes must check the user's role on the server. Callers must never receive financials, payouts, other users' emails or other callers' notes (every note is for its writer and the owners only).
- **SSRF guard.** Outbound fetches of user-supplied URLs must go through `safeFetch` in `src/ssrf.js`.
- **Honesty.** Never promise rankings or AI mentions. Never invent audit data: a check that cannot run returns `skip`, with the reason. Scripts must not be deceptive. The payout split stays labelled draft until the partner agreement is signed.
- **Secrets.** Secrets go in `wrangler secret` or `.dev.vars`, never in the repo or the client.
- **Database changes.** Add a new numbered file in `migrations/`. Never edit an applied one.
- **Testing.** Add or update tests with every change, and run both suites before committing.
- **Branches.** Work on a personal branch (for example `tristan/<topic>`) and open pull requests into `claude/gleyde-visibility-phase-1-5zjen0` unless told otherwise.
