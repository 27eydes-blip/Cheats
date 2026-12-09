# Morning summary: gleyde.com "Vault" redesign

Branch: **`claude/ultra-design`**, pushed. Nothing was deployed, merged or run in CI, and
`overnight/combined` and `main` are untouched. `/caller`, `/command`, `/api`, the databases,
Cloudflare settings, secrets and the CSP were not changed.
Every push passed the full suite: **808 unit + 288 browser tests**, including axe WCAG 2.2 AA,
keyboard, overflow at 4 widths, reduced motion and no outside requests.

## What's done
- **Strategy** (`STRATEGY.md`): buyers, positioning ("Found. Fixed. Proven."), pillars, copy audit.
- **3 concepts** with desktop + phone stills; **Vault** chosen (`CONCEPTS.md`).
- **Brand system** (`BRAND.md`, `public/assets/css/tokens.css`): palette with measured AA
  contrast, type scale, 4px spacing, grid, five named easings and six durations, component catalogue.
- **Every page rebuilt** from `pages/` with a generator (`npm run build:pages`): Home (a WebGL vault
  you scroll through from Exposed → Scanned → Fixed → Protected, ending on the $1,000 offer), Services,
  Shield (still "launching soon"), Security Check, How It Works, About (shows this site's own live
  security headers), Contact, Privacy (live count of requests to other sites: 0), 404 ("This door doesn't open.").
- **New pages:** Who we help, Dental, Medical, Law, Accounting, and a **Sample report** for a fictional
  "Maple Street Dental", labelled Sample.
- **Security Check result:** a scan sweep, the score counting up as the ring fills, the grade stamping in,
  the biggest risks shown one at a time, then "**Fix all of this for $1,000.**" with the real counts.
- **Polish:** a brass cursor ring and light (desktop), touch-following light on the vault, film grain,
  view transitions (Chrome/Edge), a first-load intro that doesn't hold back content, an offline notice,
  and a mobile menu that snaps shut.
- **SEO:** unique titles and descriptions, microdata (business, FAQPage, Service + $1,000 Offer),
  a sitemap, and a designed OG image per page (`npm run build:og`).
- **Proof slots:** hidden, clearly marked testimonial sections on Home and Services, ready for real quotes.

## Lighthouse (mobile, measured on a local Cloudflare dev server: real runs)
| Page | Perf | A11y | Best practices | SEO |
|---|---|---|---|---|
| Home | 99 | 100 | 100 | 100 |
| Services, Shield, How It Works, Who we help, Dental, Medical, Law, Accounting, Sample report | 100 | 100 | 100 | 100 |
| About | 99 | 100 | 100 | 100 |
| Privacy | 98 | 100 | 100 | 100 |
| Security Check, Contact | 99 | 100 | **96** | 100 |
| 404 (static server; Lighthouse won't score a 404 status) | 99 | 100 | 100 | 100 |

The 96s are Turnstile's script failing to load inside my sandbox (its network blocks Cloudflare's
challenge host). That should be 100 in production, but **re-run Lighthouse on a preview to confirm.**
Every page is 95+ in all four categories.

## Top 5 to review
1. **Claims and copy** (full list in OVERNIGHT-LOG "For Sam to verify"): what $1,000 covers, "reply within
   one business day", the data-deletion promise, HIPAA / ABA 1.6(c) / FTC Safeguards / IRS wording on the
   industry pages, and mid-Michigan.
2. **Home on your own phone:** scroll the vault story top to bottom. It's the signature moment.
3. **Security Check result:** run a real scan on a preview deploy and watch the reveal and the $1,000 close.
4. **Sample report:** the findings are invented for a fictional practice; make sure they match what
   your real audit checks and delivers.
5. **Nav change:** "Home" was removed (the logo goes home) and "Who we help" was added.

## What still looks cheap or generic, and how to fix it
1. **No proof.** No testimonials, logos or numbers (correctly, since none are real yet). This is the biggest
   credibility gap. Fix: get 2–3 permissioned quotes from early clients and turn on the proof slots.
2. **Industry pages are empty on the right at desktop** (just the faint dial). Fix: a per-industry paper
   card ("What we check for a dental practice") or a small, industry-specific vault illustration.
3. **Every inner-page hero uses the same engraved dial.** It's consistent, but repetitive by page five.
   Fix: give each page its own dial state (Services: bolts home; Contact: dial turning; Privacy: closed shutter).
4. **About has no faces.** The team cards are type only. Fix: real, consistently lit portraits (one shoot).
5. **Contact form states are plain.** The submit uses text changes, not a designed loading → "stamped"
   success state. Fix: a brass seal-stamp success animation (planned, not built).
6. **The vault falls back to a flat SVG** on devices without hardware WebGL. Fine, but less striking.
   Fix: a pre-rendered image sequence fallback.
7. **Page transitions only work in Chromium browsers** (Safari and Firefox get a normal page load).
8. **All OG images share one layout.** They're good, but samey in a feed. Fix: vary the door state per page.

## Not done
- Designed loading and success states for the contact form (see 5 above).
- Tilt on phones: motion sensors are blocked by your Permissions-Policy (I didn't change headers),
  so phone interaction is touch-follow light only.
- Lighthouse on a real deployed preview (needs a deploy, which you didn't authorise).
