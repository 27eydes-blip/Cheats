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

## Decisions (and why)
- Designs build on the merged release, not the old ultra-design tip (see above).

## For Sam to verify
(Collected from every phase; also marked **VERIFY** in STRATEGY.md.)
1. What "fixes for every issue we find" covers inside $1,000 (rebuilds, host moves,
   paid licences?). The new copy says we quote anything bigger first.
2. "We reply within one business day" — can you keep it?
3. "Data we encounter is deleted when the work ends" — is it practised?
4. HIPAA / FTC Safeguards wording — have counsel glance at it.
5. A public phone number: none on the site today.
6. Mid-Michigan as the stated service area (the site never said where you are).

## Still to do
Phases 1–5 (see below as they complete).
