/* Risks and fixes. severity: high | medium | low. Verified on VERIFIED. */
export const VERIFIED = "2026-12-05";

export const RISKS = [
  {
    id: "old-site-live", severity: "high", title: "Production is 14 commits behind overnight/combined",
    detail: "gleyde.com runs 26f04b3. Live /services shows old prices ($750, $1,200, $4,500, $149) instead of the $1,000 Full Audit & Fix; /shield is 404; contact-form failure logging isn't live.",
    fix: "Follow the Deploy floor's merge order, then one gated deploy.",
  },
  {
    id: "wrong-branch-deploy", severity: "high", title: "Until the workflow fix reaches overnight/combined, old triggers still apply",
    detail: "The fixed workflow (deploy only from overnight/combined, manual runs elsewhere never deploy) is committed on the release branch. The copy that GitHub uses for pushes to main or claude/gleyde-cybersecurity-site-cv4rjj, and for manual runs on those branches, is the old one in those branches, which still deploys.",
    fix: "Don't push to main or claude/gleyde-cybersecurity-site-cv4rjj, and don't start manual runs there. For a hard lock, add a GitHub environment that only overnight/combined may use.",
  },
  {
    id: "ci-secret-scan", severity: "high", title: "Fake test keys still in one branch's history",
    detail: "The fake keys were removed from overnight/combined's history, but backup/overnight-combined-before-rewrite still holds commit b48aeeb4. CI's secret scan reads every branch, so it fails everywhere until that branch is deleted.",
    fix: "Delete backup/overnight-combined-before-rewrite and overnight/combined-clean. The keys were never real; no rotation needed.",
  },
  {
    id: "privacy-purge", severity: "high", title: "Privacy page promises a 30-day chat deletion that isn't running",
    detail: "The chat-mailer Worker isn't deployed, so nothing deletes chats.",
    fix: "Deploy it (docs/CHAT-MAILER-DEPLOY.md), or change the privacy page until it is.",
  },
  {
    id: "insurance", severity: "high", title: "No cyber or tech E&O insurance",
    detail: "Active testing can cause or be blamed for an outage.",
    fix: "Get quotes from a broker before the first paid audit (docs/legal-notes.md section 6).",
  },
  {
    id: "contract-review", severity: "high", title: "Agreement, Exhibit A and disclaimers not lawyer-reviewed",
    detail: "The repo's template is titled \"Security Testing Authorization & Scope Agreement\". The \"Website Security Audit & Services Agreement\" and \"Exhibit A\" named in the brief are not in the repo (needs confirming). The site's \"every risk found and fixed\" contradicts the agreement's \"no guarantee\".",
    fix: "Attorney review of the agreement, Exhibit A, privacy page and website wording.",
  },
  {
    id: "contact-email", severity: "medium", title: "Contact-form email delivery unconfirmed",
    detail: "Visitors saw \"couldn't send\". Likely cause: gleyde.com not Verified in Resend after the DNS problem.",
    fix: "Runbook: Contact form could not send.",
  },
  {
    id: "caller-locked", severity: "medium", title: "Caller dashboard sign-in not set up",
    detail: "No Access app, no CF_ACCESS_TEAM_DOMAIN / CF_ACCESS_AUD, no gleyde-caller database binding, migrations not applied.",
    fix: "Setup wizard: Access app, settings, caller database.",
  },
  {
    id: "shield-sentinel", severity: "medium", title: "Shield isn't live, and Sentinel's briefing promises more than its code",
    detail: "Nothing monitors client sites yet. Sentinel Phase 1.5 scans, quarantines and watches decoys, and exports reports on demand. Newer branches (phase-2a to phase-3d) add code for alerts, monthly reports, two-factor login, signed updates and a fleet view, but none of it is reviewed, merged or installed anywhere. It isn't code-signed and its real-world catch rate isn't measured.",
    fix: "Keep SHIELD_STATUS = \"soon\". Describe Sentinel only by what the Operations floor lists as built, and always with its honest limits.",
  },
  {
    id: "kv-waf", severity: "medium", title: "No KV namespace and no firewall rate-limit rule",
    detail: "Rate limits only count per server, and the Security Check result cache is off.",
    fix: "Setup wizard: KV namespace and firewall rule.",
  },
  {
    id: "source-of-truth", severity: "medium", title: "Two repos, no agreed source of truth",
    detail: "Cheats and Gleyde-Security- both hold site code.",
    fix: "Pick one; archive or mark the other read-only.",
  },
  {
    id: "todo-edit", severity: "low", title: "TODO-EDIT placeholders remain",
    detail: "Bios, company story, privacy mailing address and effective date, and the pricing one-pager (prices and a www.example.com link).",
    fix: "Search for TODO-EDIT; list in docs/MORNING-CHECKLIST.md.",
  },
  {
    id: "unknown-worker", severity: "low", title: "Unexplained Worker \"gleyde-crm\" in the account",
    detail: "It isn't in this repo. Needs confirming what it is and who owns it.",
    fix: "Check it, then delete it if nobody uses it.",
  },
];
