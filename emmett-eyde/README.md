# emmetteyde.com: Emmett Eyde athlete site

A one-page athlete profile for **Emmett Eyde**, Class of 2030 point guard. It's a plain static site that runs on Cloudflare Pages, plus one small function for the contact form.

- Pre-rendered HTML (stats and schedule are in the page source, not loaded later by JS)
- Lighthouse (mobile): 100 Performance · 100 Accessibility · 100 Best Practices · 100 SEO
- Page weight ~24 KB HTML + one 24 KB font + responsive AVIF/WebP photo

## What to edit

| To change… | Edit | Then |
|---|---|---|
| Stats | `data/stats.json` (use `null` for anything not tracked yet; also update `"updated"`) | commit/push |
| Schedule / results | `data/schedule.json` (add `"result": "W 64-58"` after games) | commit/push |
| Bio, school, colors, film, social links | `data/site.json` | commit/push |
| Scouting quotes / press | `press` in `data/site.json`: `quote` (exact words) or `headline`, plus `source`, `handle`, `url`, optional `date` | commit/push |
| Photos | `photos/hero.jpg` (top of page), `photos/about.jpg` (About portrait), `photos/gallery-1.jpg`, `gallery-2.jpg`… listed under `gallery` in `data/site.json` with alt text and photo credit. Run `npm install && npm run images` | commit `public/images/` and `data/images.json` |

Every push to GitHub redeploys the site automatically (about a minute).

Anything still in `[BRACKETS]` is a placeholder. `node build.mjs` lists the ones left. Links and videos that still contain a placeholder are hidden automatically, so nothing broken goes live.

**Safety rules built in:**
- The build **refuses to run** if `data/` contains an email address, phone number or street address.
- The parents' email exists only as an encrypted Cloudflare secret, never in the code or the page.
- `npm run images` strips GPS/EXIF data from photos. Original photos in `photos/` are git-ignored.
- The schedule shows only date, opponent and home/away, never times, venues or practices.

### Fill in first
1. `data/site.json`: `school`, `schoolShort`, `mascot`, `city`, `colors.primary` / `colors.secondary` (hex codes), `film`, `links`, `photo.alt`, and the `[SCHOOL]` / `[CITY]` text inside `bio`.
2. `data/schedule.json`: real dates and opponents.
3. Film: YouTube `id` is the part after `watch?v=`. For Hudl, use the **embed** URL from Hudl's Share → Embed (the `src="…"` value, e.g. `https://www.hudl.com/embed/video/3/…`).
4. Colors: after changing `colors.primary`, run `npm run images` again so the favicon matches.

## Local preview

```bash
cd emmett-eyde
npm install
npm run build          # writes dist/
npx serve dist         # or any static server, to view the page
npm run dev            # page + contact function together via Wrangler
```

For `npm run dev`, create `emmett-eyde/.dev.vars` (git-ignored) with Turnstile's test secret so the form works locally:
```
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
RESEND_API_KEY=re_xxx
CONTACT_TO_EMAIL=parents@example.com
CONTACT_FROM_EMAIL=Emmett Eyde Website <contact@emmetteyde.com>
```

---

## Deploy as a Worker (what is live now)

The site is live at **https://emmetteyde.com** as a Cloudflare Worker
(`worker/index.js`). The site files are stored in the R2 bucket `emmett-eyde-site`, and the
same Worker runs the contact form. Headers come from `public/_headers`, as they would on Pages.

To publish changes:

```bash
export CLOUDFLARE_ACCOUNT_ID=<account id>
export CLOUDFLARE_API_TOKEN=<token with Workers Scripts: Edit and Workers R2 Storage: Edit>
npm run deploy:worker
```

Files are stored under a hash of their contents, so only changed files are uploaded; the
videos go up once.

The build takes the address for the canonical link, sitemap and Open Graph tags from `url` in
`data/site.json`. emmetteyde.com and www.emmetteyde.com are attached in `worker/wrangler.toml`;
www and the old emmett-eyde.27eydes.workers.dev address redirect to emmetteyde.com.

To turn on the contact form: in Workers & Pages → emmett-eyde → Settings → Variables and Secrets,
add the same secrets as in step 4 below (`TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`,
`CONTACT_TO_EMAIL`, `CONTACT_FROM_EMAIL`, `SITE_HOSTNAME`), and put the real Turnstile site key
in `data/site.json`.

The free R2 plan covers 10 GB of storage and 10 million reads a month, with no charge for
traffic. (The site first used Workers KV, whose free plan allows only 1,000 writes a day; a few
redeploys used that up, so it moved to R2.)

## Deploy (Cloudflare Pages)

### 1. Domain
Buy **emmetteyde.com** (Cloudflare Registrar is at-cost, about $10/yr). An exact-match domain is the single strongest signal for ranking on "Emmett Eyde". If you use another domain, change `url` in `data/site.json`.

### 2. Turnstile (spam protection)
1. Cloudflare dashboard → **Turnstile** → **Add widget**.
2. Name: `emmetteyde.com`. Hostnames: `emmetteyde.com`, `www.emmetteyde.com`, and your `*.pages.dev` hostname once you have it. Mode: **Managed**.
3. Put the **Site Key** in `data/site.json` → `turnstileSiteKey` (it's public; that's fine).
4. Keep the **Secret Key** for step 5.

### 3. Email sending (Resend)
1. Make a free account at resend.com (3,000 emails/month free).
2. **Domains → Add domain** → `emmetteyde.com`. Add the DNS records it shows in Cloudflare DNS (with the domain on Cloudflare, Resend can add them automatically). Wait for "Verified".
3. **API Keys → Create** with "Sending access" only. Copy it.

### 4. Create the Pages project
1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → pick this repo.
2. Settings:
   - Production branch: `main` (or whichever branch you merge to)
   - Framework preset: **None**
   - **Root directory: `emmett-eyde`**
   - Build command: `npm run build`
   - Build output directory: `dist`
3. Save and deploy.

### 5. Secrets
Pages project → **Settings → Variables and Secrets** → add for **Production** (type **Secret**):

| Name | Value |
|---|---|
| `TURNSTILE_SECRET_KEY` | Turnstile secret key |
| `RESEND_API_KEY` | Resend API key |
| `CONTACT_TO_EMAIL` | your parents' email (comma-separate for both) |
| `CONTACT_FROM_EMAIL` | `Emmett Eyde Website <contact@emmetteyde.com>` |
| `SITE_HOSTNAME` | `emmetteyde.com` (plain text is fine) |

Then **Deployments → Retry deployment** so the function picks them up.

### 6. Custom domain
Pages project → **Custom domains** → add `emmetteyde.com`, then also `www.emmetteyde.com`. Then redirect www to the bare domain: **Rules → Redirect Rules → Create** → "Redirect from WWW to root" template → 301.

### 7. Test
- Open https://emmetteyde.com. Send a test message through the form and check that it arrives and that **Reply** goes to the sender.
- https://search.google.com/test/rich-results → paste the URL → should detect **Profile page** without errors.
- https://pagespeed.web.dev → run mobile.
- Paste the URL into an iMessage/Instagram DM to yourself and confirm the photo preview.

---

## Google Search Console checklist

- [ ] Go to search.google.com/search-console → **Add property** → **Domain** → `emmetteyde.com`.
- [ ] Verify with the DNS TXT record. With the domain on Cloudflare, choose the Cloudflare option and it adds the record for you.
- [ ] **Sitemaps** → submit `https://emmetteyde.com/sitemap.xml` → status "Success".
- [ ] **URL Inspection** → `https://emmetteyde.com/` → **Request indexing**.
- [ ] In URL Inspection → **View tested page**, confirm the screenshot shows the full page and "Profile page" is detected under Enhancements.
- [ ] Check again after 3–7 days: **Pages** report shows the home page as Indexed.
- [ ] Set up Bing too (bing.com/webmasters → **Import from Google Search Console**). It takes two minutes and also feeds DuckDuckGo and Yahoo.
- [ ] Every time stats change, update `"updated"` in `stats.json` (it drives the sitemap date). Resubmitting the sitemap isn't needed.
- [ ] Monthly: **Performance** → filter query "emmett eyde" and watch average position.

## Social bio linking checklist

Each profile that links to the site, and that the site links back to (`sameAs` + `rel="me"`), tells Google these are the same person. That's what earns the name search and the knowledge panel.

- [ ] **Instagram**: Edit profile → Links → add `https://emmetteyde.com`. Name field: **Emmett Eyde** (exact spelling). Bio, e.g.: `PG | Class of 2030 | #5 | [SCHOOL] Varsity`.
- [ ] **YouTube**: Customize channel → Basic info → Links → add `emmetteyde.com`, title "Official site". Channel name **Emmett Eyde**. Put "Emmett Eyde" at the start of every video title and the site link as the first line of every description.
- [ ] **Hudl**: Profile → About/Contact → add website `emmetteyde.com`. Make sure the profile is public.
- [ ] **MaxPreps**: claim the athlete profile (a parent can do this) and add the link if the profile allows it. Ask the coach to keep roster spelling exactly "Emmett Eyde".
- [ ] **X/TikTok** (if he has them): same name, same link. Add each URL to `links` in `site.json` too.
- [ ] Once all are live, put every profile URL into `data/site.json` → `links` and redeploy (this fills `sameAs`).
- [ ] Use the same headshot/action photo and the same one-line bio everywhere. Consistency helps Google connect them.
- [ ] Extra links that help rankings: ask the school athletics page, the local paper, AAU/club team page and any recruiting profile (NCSA, etc.) to link to `emmetteyde.com`.

## Notes on the SEO setup

- `Emmett Eyde` appears in the title, H1, meta description, domain, image filenames/alt text, Open Graph/Twitter tags, section headings and JSON-LD.
- **Structured data:** schema.org has no `SportsAthlete` type, and Google flags unknown types. So the page uses **ProfilePage → Person**, a type Google supports for profile pages. The Person is linked to a **SportsTeam** (`athlete`) and a **HighSchool** (`affiliation`), carries `sameAs` for each social profile, and each YouTube video gets a **VideoObject**. That's the valid way to say "athlete".
- `dist/` and `node_modules/` are git-ignored. Cloudflare builds the site itself on every push.

## Share card (link preview)

The picture shown when the link is texted or posted is `public/images/emmett-eyde-share.jpg`
(1200x630), designed in `scripts/share-card.html` with the site fonts and the EE logo. To change it,
edit that file, open it in a browser at 1200x630 and save a screenshot as the JPG (any headless browser
works, e.g. Playwright). The build adds a version hash to its URL so apps fetch the new card.
