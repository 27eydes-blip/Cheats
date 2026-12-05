# Legal review notes

> **DRAFT, NOT LEGAL ADVICE.** This list was prepared by an AI assistant to help you brief a
> lawyer. It flags what to ask about; it doesn't decide anything. Have a licensed attorney in
> Michigan (and any state you call into) review every item before relying on it.

Prepared 2026-12-04 for Gleyde Technologies, LLC (gleyde.com).

## 1. Client authorization agreement (most important)

File: `docs/client-authorization-agreement-template.md`. You only test with a signed agreement.
Ask the lawyer to review:

- **Authority of signer (section 2):** how to confirm the signer really owns or controls the site,
  including hosting companies, agencies and franchise sites where someone else owns the server.
  Third-party permission (the web host's terms) may also be needed.
- **Scope and prohibited activities (sections 3, 3.4):** that the wording protects you under the
  federal Computer Fraud and Abuse Act and Michigan's computer crime law (MCL 752.791 et seq.)
  if a test touches something out of scope.
- **"Security Hardening" (Schedule A):** you change client systems. Ask about responsibility if a
  change breaks something, about backups before changes, and about who approves each change.
- **Ongoing Monitoring (Schedule B):** Shield isn't live. The template shouldn't promise
  monitoring until it is.
- **Confidentiality and data handling (section 6):** what you may see during an audit (customer
  data, patient data). Ask about HIPAA business-associate agreements for dental and medical
  clients, and the FTC Safeguards Rule for tax preparers.
- **Fees (section 8):** the $1,000 flat fee, what happens if the client won't fix or won't let you
  fix something, and refunds.
- **Limitation of liability and acknowledgment of risk (sections 9 and 10, marked ⚖️):**
  enforceability, a cap (for example, fees paid), exclusions for gross negligence, governing law
  and venue.

## 2. Website wording: disclaimers and promises

The site makes some absolute claims. A lawyer may want them softened or paired with a disclaimer:

| Wording | Where |
|---|---|
| "every risk found and fixed" | Footer of every page |
| "Every risk found. Every risk fixed." | `/services` heading |
| "We find every risk on your website, fix it, and prove it's closed." | Home page, meta description |
| "finds and fixes every risk" | `/shield` closing (mirrors the above) |

Questions to ask:

- Can "every risk" be read as a **warranty** that a site is secure? The chat assistant is told
  never to promise that a business is "fully secure" or "unhackable", which is the safer line.
  Consider "every issue in scope" or "every risk our audit finds".
- Is "prove it's closed" a guarantee? It's really a re-test of the issues found.
- Is the free **Website Security Check's** disclaimer (it checks public information only and isn't
  a full audit) enough, and should it say no warranty is given?
- Should the scan reports and emails carry a "no warranty / for information only" line?
- The **Gleyde Shield** early-access page shows prices and planned features. Is "early-access
  pricing" plus "nothing is billed until Shield is live" enough so that it isn't an offer you
  must honor? Should the early-access list have its own short terms?

## 3. Warranty language to have drafted

The agreement template already says (section 9) that "no assessment can find every vulnerability or
guarantee that systems are secure". That **contradicts the website's "every risk found and fixed"**
(see section 2). Point this out to the lawyer. The template has no workmanship warranty and no
express disclaimer of implied warranties, and the website has no terms. Ask for:

- A **workmanship warranty**, if you want one. Example: you re-test and fix your own changes free
  for 30 days.
- An **express disclaimer** of implied warranties (merchantability, fitness for a particular
  purpose) to the extent Michigan law allows. Ask how it must be worded and displayed.
- Clear words that security work **reduces risk but can't guarantee** no future breach.
- Short **Terms of Service** for the website and the free check (there are none today), linked in
  the footer next to Privacy.

## 4. Phone outreach (the caller dashboard)

- The **Telephone Consumer Protection Act** and the national Do Not Call Registry. Business-to-
  business calls have different rules, but sole proprietors and cell phones can be covered. Ask
  whether you must scrub lists against the national registry, and how. The dashboard keeps an
  internal do-not-call list and forbids autodialers and prerecorded messages.
- Michigan and other states' telemarketing and calling-hours rules, and whether callers need
  registration or scripts with required disclosures.
- **Calling-hours warnings in the dashboard** (`lib/caller/calltime.js`) use the federal 8 am-9 pm
  window in the business's time zone, with stricter windows for FL, OK, MD and WA (8 am-8 pm) and
  TX (9 am-9 pm, noon on Sundays), plus a Sunday caution everywhere. Ask the lawyer to confirm or
  correct that table, and whether any state you call needs a hard block instead of a warning.
- **Caller agreements:** callers paid per audit may be independent contractors. Ask for a short
  agreement covering conduct (no scare tactics, honesty), confidentiality, ownership of leads,
  commission, and contractor-versus-employee classification.
- The **privacy page** now has a "Phone calls and our callers" section (also marked draft). Ask
  whether it's adequate and whether callers need their own privacy notice.

## 5. Privacy page

`public/privacy.html` is marked "Draft for legal review" and still needs an **effective date** and a
**mailing address** (`TODO-EDIT` on line 55). Ask also about Michigan and other state privacy laws as
you grow, and about the AI chat (Anthropic processes messages).

## 6. Insurance (talk to an insurance broker, not just a lawyer)

Security work can cause or be blamed for an outage or a breach. Ask a broker who handles technology
businesses about:

- **Technology Errors & Omissions (Tech E&O) / professional liability:** covers claims that your
  advice or work was wrong or caused a loss. Often required by clients. Ask whether penetration
  testing and "making changes" (hardening) are covered, and about the policy's definition of
  "professional services".
- **Cyber liability (first- and third-party):** covers your own breach (for example, someone
  steals client reports or caller data) and claims from others. Often bundled with Tech E&O.
- **General liability:** usually required alongside, but it doesn't cover professional mistakes.
- Coverage limits that match what your agreement's liability cap promises, and whether the
  insurer must approve your contract terms.
- Whether independent-contractor callers are covered, or need their own coverage.

---

*Draft, not legal advice. Prepared to help you brief an attorney and an insurance broker.*
