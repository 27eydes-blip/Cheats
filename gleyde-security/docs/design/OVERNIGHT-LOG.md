# Overnight log — gleyde.com design engagement

Branch: `claude/ultra-design`. Rules for the night: no deploys, no merges, no workflow
runs, no pushes to `overnight/combined` or `main`; `/caller`, `/command`, `/api`,
databases, Cloudflare settings and secrets untouched; no fake proof; self-hosted
hand-written code only; CSP unchanged. Every push is gated on the full suite
(`npm test` + `node scripts/e2e-all.mjs`, the same commands CI runs).

## Start state
- `claude/ultra-design` was fast-forwarded to `b6a56e5` (the merge of the ultra design
  into the live release, already on `overnight/combined`). **Why:** the old
  `ultra-design` tip lacked 21 live commits (Command Center, caller upgrade, team).
  Designing on top of it would have guaranteed painful merges later. Fast-forward only,
  no history rewritten; pushing this branch triggers no workflow (CI listens only to
  `overnight/combined` and pull requests).
- A deploy of `b6a56e5` that you approved before going to sleep was already running in
  CI when this job started. I did not touch it. **Result: success.** Production is
  `96e6c9bc-de98-40eb-bd0f-509fe071e1ba` (commit `b6a56e5`); settings attached; D1
  bindings CALLER_DB, CHAT_DB, COMMAND_DB. Rollback target: `22e4c8c1-8c2f-402d-afd9-f74075436a45`.
- Test gate: the repo's local `.dev.vars` was stale, which silently skipped the caller
  and Command Center browser suites (129 tests instead of 288). Every gate tonight runs
  in a clean scratch checkout with a fresh `.dev.vars` from the example file, like CI.
  Gate for this commit: 766 unit + 288 browser, 0 skipped.

## Log

### Phase 0 — Strategy
- Wrote `docs/design/STRATEGY.md`: buyers, fears, beliefs, what makes them say yes;
  positioning line ("finds what's wrong… fixes it for one flat price, and proves it's
  fixed, in plain English" / short form "Found. Fixed. Proven."); three pillars;
  conversion rules; copy audit.
- **Bug fixed:** the Security Check page printed `{ICON['lock']}` as literal text
  (a template placeholder leaked into the HTML). Replaced with a real lock icon.

### Phase 1 — Concepts
- Built three working concept pages (`docs/design/concepts/*.html`), each with a real,
  hand-written animated hero: **A Vault** (WebGL machined vault door, cursor-lit),
  **B Light Through Glass** (CSS frosted-glass panes over a WebGL light beam),
  **C Living Shield** (Canvas particles forming your domain inside a honeycomb shield).
- Rendered 2× stills, desktop and phone, to `docs/design/concepts/stills/` (JPEG q90 to
  keep the repo light: 2.2 MB total instead of 17 MB of PNG).
- **Chose A, Vault**, with concept B's paper surface for documents. Full reasoning in
  `docs/design/CONCEPTS.md`. Short version: the metaphor needs no explaining for a
  dentist or lawyer, C looks like the IT people the buyer distrusts, A keeps the brand
  you already have, and the bolts-sliding-home moment is literally the offer.
- Commit gate for this step: unit suite only. Docs-only change (nothing under
  `public/`, `functions/` or `lib/`), so the browser suites can't be affected.

### Phase 2 — Brand system
- `public/assets/css/tokens.css` is the one tokens file: raw palette (vault steel,
  bone, brass, lock-red, amber, sage), role colours, type scale, spacing, grid, radii,
  shadows, named easings (`seat`, `bolt`, `press`, `drift`, `exit`, none linear or
  bouncy) and durations (instant 90 / quick 160 / base 240 / settle 560 / scene 900 ms).
  Every text/background pair was measured: all pass WCAG AA, and the comments give the
  actual ratios. A `.paper` scope flips the roles for the light "document" surface.
- `site.css` was rebuilt on those tokens: header/nav, brass buttons, vault story,
  cards, paper documents with grade rings and stamps, Shield plans, FAQ, footer.
- Mobile menu now *shuts at once* (a bolt, not a fade) and opens with the seat easing.

### Phase 3 — Pages (first pass)
- New `scripts/build-pages.mjs` (`npm run build:pages`) builds `public/*.html` from
  `pages/*.html` so the header, footer, meta tags and fingerprints are identical
  everywhere. **Edit `pages/`, not `public/`, then run the builder.**
- Home: a scroll-scrubbed WebGL vault (`vault.js`): door ajar and exposed, scanned,
  bolts slide home as each fix lands, then it seals, ending on the $1,000 offer with
  one CTA. It loads after the headline, pauses off-screen and in hidden tabs, and falls back to an
  SVG door with no WebGL, reduced motion or a software renderer.
- New pages: Who we help (`/industries`), Dental, Medical, Law, Accounting, and a
  **Sample** report for a fictional "Maple Street Dental", labelled Sample throughout.
- About: the live security headers of this very page are shown (fetched from itself).
- 404: "This door doesn't open."
- Hero-gl.js (the old hero) deleted.
- Tests: two e2e tests were updated for intentional design changes only (the nav no
  longer has a "Home" link; the menu closes instantly). Gate: 808 unit + 288 browser, all green.

### Phase 3 — Security Check result
- The result screen is now a staged reveal: a brass scan line sweeps the head, the ring
  fills while the score counts up, the grade letter stamps in, the three biggest risks
  are dealt one at a time with a red flash, then the close lands: **"Fix all of this for
  $1,000."** with the real counts ("11 at risk and 5 that need work on …") and a button to
  `/contact?website=…&score=…`. If nothing is open, it says so honestly and offers the
  inside check instead.
- The full list is never hidden: sections animate only as they scroll into view, and
  reduced motion and print get the final state. The e2e test's expected button text was updated.
- Bug found and fixed on the way: the document grade-ring style painted over the scan
  ring's letter. Gate: 808 unit + 288 browser, green.

### Phase 4/5 — Polish and SEO (first pass)
- Desktop cursor: a brass ring that eases after the pointer, grows on anything clickable,
  becomes a caret over text fields and fills on press. Soft cursor-following light on
  the background. Fine pointers only, and off with reduced motion. The loop sleeps when the pointer is still.
- Offline notice: "You're offline. Anything you've typed stays on this page." Then
  "Back online." It's a polite status message.
- Privacy page shows a **live** count of requests this page made to other sites
  (measured in the visitor's browser with the Performance API; it reads 0).
- Structured data as microdata: the business (ProfessionalService) in the footer,
  FAQPage on every FAQ, and Service + Offer ($1,000 USD) on Services. There's no
  `areaServed` or address until you confirm them.
- A designed OG image for every page (`public/assets/og/*.jpg`, ~50 KB each), rendered
  by `npm run build:og` from self-hosted fonts and a hand-drawn SVG vault door.
  **The Shield card says "Launching soon"**: re-render it when Shield goes live.
- Gate: 808 unit + 288 browser, green.

### Phase 5 — Engineering and QA
- Lighthouse mobile, real runs on a local Cloudflare dev server: every page scores 95+ in all four
  categories (table in MORNING-SUMMARY.md). Fixes along the way: preloaded the italic serif (the 404 CLS
  went from 0.146 to 0), reserved the privacy tracker line, underlined breadcrumb links (link-in-text-block).
- axe caught the scan reveal fading text mid-animation, so reveals now use clip-path wipes.
- QA at 390 / 768 / 1440 on all 15 pages: no horizontal overflow and no JS errors. Fixed: phone hero copy
  sitting over the door (a vertical scrim, door raised), the story rail on phones (hidden), a stray
  cursor ring, the sample-report label overlap, and grade-ring score overlap.
- `docs/design/BRAND.md` written. Hidden, clearly marked proof slots on Home and Services.

### Follow-up — keep the gold silk
- Sam asked to keep the live site's liquid-gold silk background. It's now drawn inside
  the vault shader as the backdrop around the door (same code and colours as the old
  `hero-gl.js`, still following the pointer). It's one WebGL canvas, not two, so it gets the same
  pausing, adaptive quality and fallbacks. The scrims were eased so the silk shows behind the copy.

### Follow-up — molten gold, "real, 4K, ultra gooey"
- Rebuilt the silk as a liquid-metal shader: a slow domain-warped height field (thick
  rolling folds), quintic noise (no grid seams in reflections), a reflected studio
  (warm dome, key softbox nudged by the pointer, two strip lights, warm floor bounce),
  gold Fresnel, occluded valleys and an ACES filmic tone map.
- Resolution: native screen density up to 3×, with a budget of ~8.3 MP (4K) on desktop and
  3.2 MP on phones. Adaptive quality still steps down if frames run long.
- On tall (phone) screens the gold fills more of the background; phone scrim lightened.
- Can't measure frame rate on real GPUs from here: **check it on your phone and laptop**.

### Follow-up — door removed
- Sam: "Scrap the safe." The vault door is gone; the molten gold is now the whole
  background of the home story. The story still has an arc: the gold churns at "Exposed"
  and settles slower and brighter by "Protected". The no-WebGL fallback is now a still warm glow.
- Phones: copy moved back up (it no longer sits under a door) over an even veil, with
  a soft text shadow so small text holds up over bright highlights.
- Still vault-themed elsewhere (flag if you want these changed too): the headline "Lock the
  door you didn't know was open", the engraved dials on inner-page heroes, the 404 dial,
  and the door drawing in the share (OG) images.

## Handoff
See `docs/design/MORNING-SUMMARY.md`.

## Decisions (and why)
- Designs build on the merged release, not the old ultra-design tip (see above).
- Removed "Home" from the nav: the logo is the home link, and the slot went to
  "Who we help", which is what the buyer actually looks for.
- Structured data will be microdata, not JSON-LD: the CSP lint forbids inline scripts.
- "Tilt" on phones is touch-driven: our Permissions-Policy blocks motion sensors,
  and I didn't change headers.

## For Sam to verify
(Collected from every phase; also marked **VERIFY** in STRATEGY.md.)
1. What "fixes for every issue we find" covers inside $1,000 (rebuilds, host moves,
   paid licences?). The new copy says we quote anything bigger first.
2. "We reply within one business day" — can you keep it?
3. "Data we encounter is deleted when the work ends" — is it practised?
4. HIPAA / FTC Safeguards wording — have counsel glance at it.
5. A public phone number: none on the site today.
6. Mid-Michigan as the stated service area (the site never said where you are).
7. Industry pages mention HIPAA, ABA Model Rule 1.6(c), the FTC Safeguards Rule and IRS
   guidance for tax pros. Each says we don't certify compliance; check the wording.
8. The sample report's findings are invented for a fictional business. Make sure
   they match what your real audit actually checks.

## Still to do
- Contact form: designed loading and "stamped" success states.
- Industry pages: a right-column visual at desktop.
- Lighthouse on a deployed preview (Turnstile is blocked in the sandbox).
- Real testimonials, then remove `hidden` on the proof slots.
