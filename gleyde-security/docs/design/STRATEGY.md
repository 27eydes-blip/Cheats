# Gleyde — Strategy (Phase 0)

_Written overnight, 9–10 Dec 2026, on `claude/ultra-design`. Everything here is a
recommendation for Sam to check. Lines marked **VERIFY** are claims or facts only
Sam can confirm._

## 1. Who buys

**Owners and office managers of small practices in mid-Michigan:** dental, medical,
law, accounting, real estate and finance (lenders, advisers, insurance). Usually 3–40
staff. One website, often built years ago by a nephew, a former employee or a
template agency. Email on Google Workspace or Microsoft 365, sometimes GoDaddy.
Decision-maker is the owner; the office manager often does the research and makes
the first call.

### What they fear (in their words, not ours)
1. **"Someone sends an email pretending to be us."** A fake invoice to a client, a
   wire-fraud email to a home buyer, a "please update your payment details" to a
   patient. This is the most concrete fear and the easiest to show.
2. **"We get hacked and it's our fault."** Liability, a letter to every patient or
   client, a regulator, a bar complaint, an insurer that won't pay.
3. **"The site goes down / gets defaced and we look amateur."** Reputation in a
   small town travels fast.
4. **"An IT person will make me feel stupid, then send a bill I don't understand."**
5. **"They'll break something that works."** The site is held together with tape and
   they know it.

### What they believe about IT and security people
- Security is either a scare-tactic upsell or a big-company thing that doesn't apply
  to a 9-person office.
- IT people talk in acronyms and bill by the hour with no ceiling.
- "My web person / my host handles that." (Usually nobody does.)
- A padlock in the browser means the site is secure.

### What makes them say yes
- **A concrete, personal finding about _their_ site** ("anyone can send email that
  looks like it came from yourpractice.com"), shown in plain English. The free check
  is the hook for exactly this.
- **A fixed price agreed in writing** before work starts. No meter running.
- **Someone local and named** they can call. A face, a phone number, a person.
- **Proof of carefulness:** written permission, no changes without approval, a
  re-test that shows it's fixed.
- **Low effort for them:** "you don't need to know anything technical; we do it and
  show you."
- A peer recommendation (we have none to show yet; see §6, real slots only).

## 2. Positioning

> **Gleyde finds what's wrong with your small-business website and email, fixes it
> for one flat price, and proves it's fixed, in plain English.**

Short form for headers: **Found. Fixed. Proven.**

Why this line: it promises an outcome (fixed), not a service (an audit); it names
the price model (flat); it answers the trust question (proven); and it removes the
"IT person" fear (plain English). It does not promise "every risk", "100% secure",
"hack-proof" or compliance, none of which anyone can honestly promise.

## 3. Three message pillars (every page ladders up to one of these)

| Pillar | Promise | Proof we can show today |
|---|---|---|
| **1. We find it.** | A real look at your site and email the way an attacker would, not a generic checklist. | The free check (20+ public checks, real results in about a minute). A labelled sample report. |
| **2. We fix it, for one price.** | $1,000 flat per website: audit, the fixes, a re-test. Agreed in writing first. | The written scope. The flat price on every page. FAQ on what "fix" covers. |
| **3. We prove it, in plain English.** | You get before-and-after evidence and a report you can read, plus a walkthrough call. | Sample before/after in the sample report. This site itself (strict security headers, no trackers). |

Supporting promise under all three: **careful and permission-first.** Nothing is
tested without a signed scope; nothing is changed without your OK.

## 4. Conversion goal

Two doors, in this order of value:

1. **Book the $1,000 Full Audit & Fix** → `/contact` (form) or phone (**VERIFY**:
   there is no public phone number on the site; a click-to-call number would lift
   bookings from phone users more than any animation).
2. **Run the free security check** → `/security-check`, pre-filled from any domain
   box on the site, ends on "Fix all of this for $1,000".

Rules for every page:
- One primary action visible on first screen (phone included).
- Domain box → result → "fix it for $1,000" → contact form pre-filled with the domain
  and the grade. Target: **3 steps from landing to a booked call.**
- No page ends without a next step.

## 5. Copy audit (current site, before this job)

### Untrue or over-claimed (fix first)
| Where | Current | Problem | Proposed |
|---|---|---|---|
| Services H1, home | "Every risk found. Every risk fixed." | Nobody can promise _every_ risk. An absolute like this is the kind of claim a lawyer or an unhappy client quotes back. | "Found. Fixed. Proven." / "We find the weak spots and fix them." |
| Services list | "Fixes for every issue we find" (inside $1,000) | **VERIFY.** True only if every fix fits the flat fee. What about a site that needs a rebuild, a host move, or a paid plugin licence? Needs a stated limit. | "Fixes for the issues we find, within the scope we agree. If something needs more (a rebuild, a paid licence), we tell you the cost first and you decide." |
| Home (dental/medical) | "help you work toward HIPAA expectations" | Edges toward a compliance claim. | Keep, but never say "HIPAA compliant". Website work is one part of HIPAA. **VERIFY** wording with counsel. |
| Home (accounting) | "Tax preparers are often covered by the FTC Safeguards Rule" | Broadly true (tax preparers are financial institutions under GLBA), but it's a legal statement. | Keep with "often"; **VERIFY**. Never say we make anyone compliant. |
| How it works | "Prioritized fixes with effort estimates" | Public report deliberately hides fixes/effort; full report has them. OK only for the paid report. | Keep on the paid deliverable list only. |
| How it works | "Data we encounter is deleted when the work ends." | **VERIFY** this is actually practised and documented. | Keep if true. |
| Contact | "We reply within one business day." | **VERIFY** you can keep this promise during cold-calling weeks. | Keep if true. |
| About | "Hundreds of automated security and accessibility checks" | True (766 unit + 288 browser tests today). | Keep. |
| Security Check page | `{ICON['lock']}` printed literally before "Read-only checks." | A template placeholder leaked into the live page. Looks broken. | Fixed in this job. |

### Vague
- "Big-company security, built for Main Street" — nice, but says nothing about what
  you get. Use it as a secondary line, not the H1.
- "One service. Done properly." — "properly" is filler. → "One service. One price. Done."
- "Your business runs on trust. So should your website." — good feeling, no promise.
  Keep as brand voice, but the first screen also needs the concrete offer.
- "Watched, alerted, reported." (Shield) — fine as a triad, but every line under it
  must stay future tense because Shield isn't running.

### Jargon to translate or move below the fold
OWASP Top 10, HSTS, CSP, SPF/DKIM/DMARC, DNSSEC, clickjacking, mixed content.
Rule: **say the consequence first, the acronym second, in small type.**
- DMARC → "Stops fake emails that look like they're from you (DMARC)".
- HSTS → "Makes browsers always use the secure version of your site (HSTS)".
- Clickjacking → "Stops other sites from hiding your pages inside theirs".
- OWASP Top 10 → "Hands-on testing against the most common website attacks (the
  OWASP Top 10 list)".

### Inconsistent
- Home targets dental / medical / law / accounting; Services says "Built for real
  estate, lending and local service businesses"; the check's industry list has real
  estate, lending, legal, healthcare, home services, retail. → One list everywhere:
  **dental, medical, law, accounting, real estate, lending & finance.**
- "Gleyde Technologies" (aria labels, footer) vs "Gleyde Cybersecurity" (logo). →
  Logo: Gleyde Cybersecurity. Legal line: "A division of Gleyde Technologies, LLC".

## 6. Trust without fake proof

We have no published testimonials, client logos or client counts. We will **not**
invent any. Instead:
- **Process proof:** the written scope, the permission rule, the re-test.
- **Artifact proof:** a sample report for a fictional business, clearly labelled
  "Sample — fictional business".
- **Self proof:** this site's own security score and headers ("check us first").
- **People proof:** named founders with roles (photos when Sam supplies them).
- **Clearly marked empty slots** (HTML comments + a dashed design slot in the
  pattern library, never rendered as fake content) for: testimonials, client logos,
  "practices protected" count, Google review rating. **Sam fills these with real
  ones or leaves them off.**

## 7. Voice

Plain, calm, specific, local. Short sentences. Numbers where we have them.
No: "cutting-edge", "robust", "solutions", "peace of mind", "military-grade",
"hackers are coming", "100%", "guaranteed secure", exclamation marks.
Yes: what we check, what we change, what it costs, what you'll see at the end.
