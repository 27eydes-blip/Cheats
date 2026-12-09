# Gleyde brand system: "Vault"

There is one source of truth: `public/assets/css/tokens.css`. Change a value there and it
changes everywhere. This file explains how to use the tokens.

## Idea
The website is a vault door. The visitor's business starts **exposed** (door ajar), gets
**scanned**, has each problem **fixed** (a bolt slides home per fix), and ends
**protected** (sealed). Machined steel and brass for the brand; warm paper for
anything that's a *document* (reports, scope, letters, policy). Sales pages are dark
steel; proof is paper.

## Logo
- The mark is a brass diamond inside a diamond outline: a keyhole seen straight on,
  drawn in SVG in `scripts/build-pages.mjs` (`MARK`).
- The wordmark: **GLEYDE** in the serif with wide tracking, then **CYBERSECURITY** in
  small spaced sans.
- Keep clear space of at least the mark's width on all sides. Never put it on brass.

## Color (roles, not hex)
| Role | Use |
|---|---|
| `--bg`, `--bg-alt`, `--surface`, `--raised` | steel, from darkest to lightest |
| `--ivory`, `--muted`, `--dim` | text: primary, secondary, tertiary (all AA on every surface) |
| `--gold`, `--gold-soft` | brass: one primary action per view, eyebrows, accents |
| `--pass`, `--warn`, `--fail`, `--fail-fill` | results only. Never decorative. |
| `--line`, `--line-strong`, `--hairline` | rules and borders |

`.paper` flips every role for the bone document surface, so components work on either.
All text/background pairs were measured; the ratios are in tokens.css comments.

## Type
- **Cormorant Garamond 500** (+ italic): headlines. The italic half of a headline is in
  brass and carries the turn ("Lock the door *you didn't know was open.*").
- **Inter** (variable): everything else.
- Scale: `--t-mega`, `--t-display`, `--t-h1`, `--t-h2`, `--t-h3`, `--t-lede`, `--t-body`,
  `--t-small`, `--t-micro`. All fluid with `clamp()`. Eyebrows are micro, uppercase,
  with wide tracking and a 44px brass rule before them.
- Self-hosted woff2 files, all three preloaded, with `font-display: swap`.

## Space and grid
- 4px base: `--s1` 4 · `--s2` 8 · `--s3` 12 · `--s4` 16 · `--s5` 24 · `--s6` 32 · `--s7` 48 ·
  `--s8` 64 · `--s9` 96 · `--s10` 128.
- `--wrap` is 1200px and `--wrap-narrow` 760px. `--gutter` is 20px on phones and 40px from 720px.
- Layout helpers: `.cols-2/3/4`, `.split` (copy | visual), `.split-r`.

## Motion
Nothing linear and nothing bouncy. Each easing has a name and a job:

| Token | Curve | Job |
|---|---|---|
| `--ease-seat` | (.16, 1, .3, 1) | long settle: reveals, the ring filling, panels |
| `--ease-bolt` | (.2, .8, .2, 1) | state changes: menus, toggles |
| `--ease-press` | (.3, .7, .4, 1) | hover and press |
| `--ease-drift` | (.45, .05, .55, .95) | ambient loops, scan sweep |
| `--ease-exit` | (.7, 0, .84, 0) | leaving |

Durations: instant 90 · quick 160 · base 240 · settle 560 · scene 900 ms · ambient 14 s.

Rules:
1. Motion explains state (scanned, fixed, sealed); it's never decoration for its own sake.
2. Content is never hidden waiting for an animation. Reveals use clip-path wipes or
   transforms, not opacity, wherever text contrast matters.
3. `prefers-reduced-motion` gives the final state at once.
4. Heavy scenes start after the headline paints, and pause off-screen and in hidden tabs.

## Components (class: what it's for)
- `.btn-gold`: the one primary action (brass gradient + sheen). `.btn-line`: secondary.
  `.link`: inline action with an arrow. `.is-loading` on any button shows a spinner state.
- `.story` / `.story-stage` / `.scene`: the scroll-scrubbed vault (home only).
- `.vault-card`, `.offer`, `.price`: the $1,000 offer.
- `.card` (with a cursor spotlight), `.practices`: industry tiles.
- `.paper-doc`, `.doc-label`, `.doc-head`, `.grade-ring`, `.finding`, `.before-after`,
  `.stamp`: documents (sample report, scope, letters).
- `.report-*`, `.top-fixes`, `.risk-alert`, `.check`: the Security Check result.
- `.faq` (details/summary), `.steps`, `.flow`, `.plans`/`.plan` (Shield).
- `.page-hero`: inner-page title with the engraved dial behind it.
- `.proof-slot`: **an empty, clearly marked place for real testimonials, logos or
  numbers.** Never fill it with invented ones.
- `.net-note`, `.cursor-ring`, `.tracker-count`: polish layer (site.js).

## Iconography
1.5px strokes, square caps, drawn in SVG on a 24px grid, `currentColor`. The diamond
replaces bullets (`.scene-list`, `.ticks`).

## Pages are generated
Edit `pages/*.html`, then run `npm run build:pages`. It writes `public/*.html` with the
shared header, footer, meta tags, microdata, fingerprints and sitemap. Run `npm run build:og`
after changing a page's share-card text (in `scripts/render-og.mjs`).

## Proof slots
The home and Services pages each contain a `<section class="proof-slot" hidden>` with
placeholder quotes, marked in a comment. It stays hidden, so the live site never shows
an empty or fake slot. To use it: put in real words from a real client who has agreed to
be quoted (name, role, business, town), then remove `hidden`. Same rule for logos, ratings
and counts: real or nothing.
