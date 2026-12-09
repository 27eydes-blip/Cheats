# Phase 1 — Three art directions

Each concept is a working, hand-written page in `docs/design/concepts/` (open the HTML
file in a browser; move the mouse; the A and C scenes animate, A responds to scroll).
Stills (2×, desktop 1440×900 and phone 390×844) are in `docs/design/concepts/stills/`.
Fonts used are all SIL Open Font License and self-hosted.

The scroll story is the same four beats in every concept:
**Exposed → Scanned → Fixed → Protected.**

---

## A. Vault  ← **chosen**

![](concepts/stills/a-vault-desktop.jpg)

**Idea.** Your website is a vault door. Most small-business doors are standing slightly
open and nobody has noticed. We find the open locks, close them, and seal the door.

**Signature moment (the one people screen-record).** A machined steel-and-brass vault
door, rendered live in WebGL, lit by a lamp that follows your cursor (or your phone's
tilt). As you scroll, the three-spoke wheel spins and the eight locking bolts slide home
one by one with a soft brass glint: you physically watch your site get locked.

**Scroll story.**
1. **Exposed** — door slightly ajar, three bolt lights glowing red, a thin line of
   light leaking around the edge. Copy: "Most small-business websites have a door
   open. Nobody notices until someone walks through it."
2. **Scanned** — a brass sweep circles the dial like a combination being read; each
   check ticks past on the ring (encryption, email, headers, files, domain).
3. **Fixed** — bolts slide home one at a time; each red light turns gold as its issue
   name is struck through. "Every fix re-tested. Proof in writing."
4. **Protected** — the wheel spins, the door seats with a final bevel highlight, and
   the $1,000 Full Audit & Fix card rises out of the dial. One button.

**Palette.** Vault black `#0A0A0B`, gunmetal `#1A1B1E`, brass `#C9A86A` (accent and
action), brass highlight `#ECD5A3`, bone `#EFE9DD` (text), warm grey `#A59F93` (secondary),
lock red `#E0543C` (risk only). Plus a **bone paper** `#F3EFE7` surface for anything
that is a document (reports, scopes, FAQs) — borrowed from concept B, so the long
reading parts are not white-on-black.

**Type.** Cormorant Garamond 500 + italic (display) with Inter variable (text and UI).
Already self-hosted on the site; zero new font weight.

**Motion language.** Mechanical and weighted: things *seat*, they don't bounce. Rotation
eases out with a long settle (`--ease-seat`), bolts travel with a quick start and soft
landing (`--ease-bolt`), light moves slowly behind everything (`--ease-drift`). Nothing
linear, nothing elastic.

## B. Light Through Glass

![](concepts/stills/b-glass-desktop.jpg)

**Idea.** Hold your website up to the light. Each layer (website, domain, email, forms)
is a pane of frosted glass; a beam passes through. A cracked pane leaks amber light
where it shouldn't.

**Signature moment.** Real frosted glass (CSS backdrop blur) floating in 3D over a WebGL
light beam that refracts into a spectrum on the floor. When a pane is fixed, the crack
heals and the light leaving the stack turns clean.

**Scroll story.** Exposed (amber light leaking from the Email crack) → Scanned (the beam
sweeps pane by pane, each pane labelled Passed / Needs work / At risk) → Fixed (cracks
heal, panes clear) → Protected (a clean spectrum on the floor; the $1,000 card is the
last pane).

**Palette.** Paper `#F3EFE7`, ink `#16171A`, warm grey `#5F5A52`, gold `#A8813F`, risk
amber `#C86A1E`, fixed green `#2F7A59`.
**Type.** Fraunces (optical-size variable serif) + Inter.
**Motion.** Optical: slow parallax between panes, light that drifts, crisp fades.

## C. Living Shield

![](concepts/stills/c-shield-desktop.jpg)

**Idea.** Your domain name made of thousands of particles. Loose red particles are the
problems; a honeycomb shield knits itself around the name as each one is fixed.

**Signature moment.** Type your own domain and watch it assemble from particles, then
get wrapped in a hexagonal shield, live.

**Scroll story.** Exposed (name breaking apart, red particles drifting) → Scanned (a
scan line passes, a HUD lists findings) → Fixed (red particles are pulled back into
place) → Protected (the lattice closes over the name).

**Palette.** Ink navy `#050912`, panel `#0B1322`, teal `#4FE3CF`, risk coral `#FF6B5A`,
fog `#C9D6EA`. **Type.** Space Grotesk + JetBrains Mono. **Motion.** Digital and
procedural: particles, scan lines, typing.

---

## Decision: A (Vault), with B's paper for documents

Why Vault wins for _these_ buyers:

1. **The metaphor needs no explaining.** A dentist, a lawyer or an accountant already
   knows what a vault means: their clients' private things, kept safe. "Lock the door
   you didn't know was open" lands in one read. Glass (B) needs a second of
   interpretation; particles (C) need a technical audience.
2. **C looks like the IT people they distrust.** Mono fonts, HUDs and neon teal say
   "hacker startup". STRATEGY.md §1: the buyer fears being talked down to by IT people.
   C was the most fun to build and the worst fit.
3. **It keeps the brand Sam already has.** Black, brass and Cormorant are live today and
   already recognised. Vault deepens it instead of replacing it, and costs no new fonts
   (B and C each add ~90–150 KB of type).
4. **The signature moment maps 1:1 onto the offer.** Bolts sliding home = issues
   fixed. The scroll story *is* the Full Audit & Fix.
5. **Performance.** One full-screen shader, paused off-screen, is cheaper on an old
   phone than B's stacked backdrop blurs, and it degrades to a still image cleanly.

What I took from B: the **bone paper surface** for reports, the sample report and the
FAQ, so long reading happens dark-on-light, and the Security Check result feels like a
real document. What I took from C: **the reveal-one-by-one rhythm** for findings on the
Security Check result.

Risk to watch: dark luxury can read as "expensive" to a $1,000 buyer. The copy stays
plain and warm, and the price is shown early and often so nobody wonders.
