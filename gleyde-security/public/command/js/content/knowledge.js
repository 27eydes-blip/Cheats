/* Security lab, Vault and Library content. Static. Facts from the repo on VERIFIED. */
export const VERIFIED = "2026-12-05";

/* ------------------------------------------------------------ Security lab */
export const LAB = {
  intro: "The free Security Check reads only public information, the same way a browser or email provider does. It never logs in, submits forms, sends attack payloads or scans ports. Owner consent first; active testing only after a signed authorization.",
  scoring: {
    how: "A pass earns the check's full points, a warning half, a fail none. Score = points earned ÷ points possible × 100, rounded. Checks that couldn't run, and informational ones, are left out of both sides. If sensitive files are exposed or the site is on a malware/phishing blocklist, the score is capped at 40.",
    grades: [["A", "90 to 100"], ["B", "80 to 89"], ["C", "70 to 79"], ["D", "60 to 69"], ["F", "below 60"]],
    checks: [
      ["HTTPS & encryption", [["HTTPS encryption", 15], ["HTTP to HTTPS redirect", 8], ["HSTS", 10], ["Certificate expiry", 6]]],
      ["Browser security headers", [["Content Security Policy", 10], ["Clickjacking protection", 7], ["MIME-sniffing protection", 5], ["Referrer policy", 4], ["Permissions policy", 3], ["Software version hidden", 4]]],
      ["Software & page content", [["Outdated software", 12], ["Cookie security", 5], ["Mixed content", 5], ["Secure forms", 6], ["Third-party scripts", 0]]],
      ["Email protection", [["SPF", 9], ["DKIM", 8], ["DMARC", 10], ["MTA-STS", 0]]],
      ["Domain & DNS", [["Domain renewal", 6], ["Domain transfer lock", 3], ["DNSSEC", 4], ["CAA", 0], ["Malware & phishing blocklists", 10]]],
      ["Exposed files", [["Sensitive files exposed", 15], ["security.txt contact", 0]]],
      ["Owner-verified only", [["Login pages", 6], ["WordPress user list (count only)", 8], ["XML-RPC", 4], ["Folder listings", 8], ["More exposed files", 12], ["WordPress readme", 0]]],
    ],
    note: "0-point checks are informational: shown, never scored. Source: lib/scanner.js and lib/scan/checks.js.",
  },
  email: [
    "SPF (9 points): exactly one v=spf1 record that ends in ~all or -all (a warning without it; a fail for +all, no record, two records, or more than 10 DNS lookups counted by following include: records).",
    "DKIM (8 points): looks for the signing key under the selectors your provider uses (detected from MX: Google, Microsoft, Zoho, or common defaults). Missing on Google Workspace or Microsoft 365 fails; elsewhere it is only informational, since it may use a custom name.",
    "DMARC (10 points): a _dmarc record with p=quarantine or p=reject scores full; p=none scores partial, because it only watches.",
    "MTA-STS (informational): whether mail servers are told to always use encrypted delivery.",
    "Fixes are written for the detected provider (Google Workspace or Microsoft 365).",
  ],
  audit: [
    "1. Free check (passive). Talk through the results honestly. No scare tactics.",
    "2. Book the Full Audit & Fix ($1,000 flat per website).",
    "3. Client signs the agreement and its scope (Exhibit A). An admin records it here. Until then the pipeline blocks Active testing.",
    "4. Active testing inside the signed scope and window only: hands-on testing for common web vulnerabilities (OWASP Top 10), configuration review (TLS, headers, DNS, email authentication), outdated plugins and software, and authenticated testing only with test accounts the client provides.",
    "5. Never: denial-of-service or load testing, phishing staff, physical testing, changing production data, or touching customer data beyond the minimum to show a finding.",
    "6. Plain-English findings report, ranked by risk, with evidence and fixes.",
    "7. Approved fixes, then one re-check to confirm each fix.",
    "8. Walkthrough call. Invoice. Store the report securely (never as a plain email attachment).",
  ],
};

/* ------------------------------------------------------------------- Vault */
export const VAULT = [
  {
    title: "Website Security Audit & Services Agreement",
    status: "Draft. Needs attorney review.",
    file: "gleyde-security/docs/client-authorization-agreement-template.md",
    detail: "Needs confirming: the repo's template is titled \"Security Testing Authorization & Scope Agreement\". No document named \"Website Security Audit & Services Agreement\" is in the repo. Sections: purpose, authority of signer, scope, prohibited activities, testing window, client duties, confidentiality, deliverables, fees, liability, signatures.",
  },
  {
    title: "Exhibit A: signed authorization (scope)",
    status: "Draft. Needs attorney review.",
    file: "gleyde-security/docs/client-authorization-agreement-template.md (section 3)",
    detail: "Needs confirming: there is no separate Exhibit A in the repo. The scope (in-scope systems, out of scope, methods, prohibited activities) is section 3 of the template. The Sales floor records the signed date, signer and where the signed copy is filed; never the file itself.",
  },
  {
    title: "Legal review notes",
    status: "Draft for the attorney and insurance broker.",
    file: "gleyde-security/docs/legal-notes.md",
    detail: "Covers the agreement, absolute website claims (\"every risk found and fixed\"), warranty language, phone outreach (TCPA, do-not-call, calling hours, caller agreements), the privacy page and insurance.",
  },
  {
    title: "Privacy page",
    status: "Draft for legal review. Missing effective date and mailing address (TODO-EDIT).",
    file: "gleyde-security/public/privacy.html",
    detail: "Promises chats are deleted after 30 days. That isn't happening until the chat-mailer Worker is deployed.",
  },
  {
    title: "Insurance",
    status: "NOT in place.",
    file: "gleyde-security/docs/legal-notes.md (section 6)",
    detail: "Needed: Tech E&O / professional liability, cyber liability, general liability. Ask whether hardening work is covered.",
  },
  {
    title: "No guarantees",
    status: "Rule.",
    file: "",
    detail: "We never promise a site is secure or \"unhackable\". The agreement says no assessment can find every vulnerability. Disclaimers are drafts until an attorney signs off.",
  },
];

/* ----------------------------------------------------------------- Library */
export const LIBRARY = {
  training: [
    "Lead with the free Website Security Check. Offer the $1,000 Full Audit & Fix only after the owner agrees. Gleyde Shield is not live: never promise monitoring.",
    "Say who you are and why you're calling, straight away.",
    "Ask permission before every step, and accept \"no\" the first time.",
    "Never claim or imply they've been hacked. Never use invented numbers.",
    "Run the free check only after a clear yes from the owner (the dashboard records who said yes and when).",
    "Read the check's talking points exactly. Don't make them sound worse.",
    "Do-not-call: if they ask, add the number to the shared list immediately. It can't be removed in the app.",
    "No autodialers or prerecorded messages. Respect calling hours (see legal notes).",
    "Practice mode lets callers rehearse with an AI role-play; scores are kept, transcripts are not.",
  ],
  pricing: [
    { name: "Free Website Security Check", price: "Free", detail: "Passive scan of public information. Our lead tool." },
    { name: "Full Audit & Fix", price: "$1,000 flat per website", detail: "Written scope and authorization, hands-on testing, fixes for what we find, one re-check, plain-English report, walkthrough call." },
    { name: "Gleyde Shield Essentials", price: "$200 / month (early access)", detail: "Launching soon. Not live." },
    { name: "Gleyde Shield Business", price: "$300 / month (early access)", detail: "Launching soon. Not live." },
    { name: "Gleyde Shield Pro", price: "$500 / month (early access)", detail: "Launching soon. Not live." },
  ],
  pricingNote: "Matches public/services.html and lib/shield.js on overnight/combined. The LIVE site still shows the old prices until the next deploy. docs/services-pricing-summary.html still has TODO-EDIT prices.",
  brand: [
    { name: "Public site palette", detail: "Near-black #0b0b0c, ivory text #f2ede4, gold accent #c9a86a used sparingly (hairlines, one button). Tokens: public/assets/css/site.css." },
    { name: "Public site fonts", detail: "Cormorant Garamond (headings) and Inter (text), self-hosted in public/assets/fonts/." },
    { name: "Command Center", detail: "Frozen-glass control room: frost background (#EEF3F8), navy sidebar (#0F1F3A), ice-blue accent (#7FB4E6), grayish-blue secondaries, no gold or warm colours. Dark mode uses the same navy and ice-blue family. Geist and Geist Mono, self-hosted." },
    { name: "Logo / favicon", detail: "public/assets/img/favicon.svg." },
    { name: "Pricing one-pager", detail: "docs/services-pricing-summary.html and .pdf (has TODO-EDIT placeholders)." },
  ],
};
