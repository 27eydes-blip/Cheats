/* Deploy floor: what is live, the safe merge order, and branches you must never deploy from.
   Facts from git and Cloudflare (read-only) on VERIFIED. The live card on screen is refreshed
   server-side when COMMAND_CF_API_TOKEN is set; this file is the fallback. */
export const VERIFIED = "2026-12-05";

export const LIVE = {
  commit: "26f04b3",
  branch: "claude/caller-dashboard-d1aujd",
  at: "2026-12-04 07:22 UTC",
  how: "Direct upload with wrangler (labelled \"main\" in Cloudflare, uploaded with uncommitted changes). The Pages project is not connected to Git.",
  behind: "14 site commits behind overnight/combined: no /shield page, the old 4-tier prices, and no contact-form failure logging.",
};

export const MERGE_ORDER = [
  {
    step: "Clear the secret-scan alarm",
    branch: "backup/overnight-combined-before-rewrite",
    action: "Delete it (and the duplicate overnight/combined-clean). Until then CI fails on every branch.",
  },
  {
    step: "Base: the cleaned, combined branch",
    branch: "overnight/combined",
    action: "Everything live today plus Shield (launching soon), $1,000 pricing, contact-form logging, chat-mailer review. History already cleaned.",
  },
  {
    step: "Caller dashboard upgrade",
    branch: "claude/caller-upgrade",
    action: "5 commits on top of overnight/combined (pre-call prep, call flow, pipeline). Adds caller migration 0003: apply it only when the caller database exists.",
  },
  {
    step: "Livelier public design",
    branch: "claude/alive-design",
    action: "1 commit on top of overnight/combined (ambient hero, gold shimmer). Visual only. Check the CSS fingerprints after merging.",
  },
  {
    step: "Command Center",
    branch: "claude/gleyde-command-center-opte9b",
    action: "This building. New files only plus small additions to robots.txt, _headers and .dev.vars.example. Its migration is separate (migrations-command/).",
  },
  {
    step: "Point deploys at ONE branch",
    branch: ".github/workflows/gleyde-security.yml",
    action: "Change the push trigger to the branch you merged into, and remove claude/gleyde-cybersecurity-site-cv4rjj from it. Then run npm test and deploy.",
  },
];

export const NEVER_DEPLOY = [
  { branch: "claude/gleyde-cybersecurity-site-cv4rjj", why: "15 commits behind; NO caller dashboard. It is still a push trigger for the production deploy workflow, so a push there replaces the live site with an old one." },
  { branch: "claude/cooler-design", why: "Same commit as the branch above. Removes the dashboard and Shield." },
  { branch: "claude/gleyde-shield", why: "10 commits behind; no caller dashboard isolation fixes. Already merged into overnight/combined." },
  { branch: "claude/caller-dashboard-d1aujd", why: "What's live now, but behind. Redeploying it is a rollback, not an update." },
  { branch: "main", why: "Has no gleyde-security/ folder at all." },
  { branch: "backup/overnight-combined-before-rewrite", why: "Holds the fake test keys in history. Delete, never deploy." },
  { branch: "claude/gleyde-sentinel-phase-1-kerh1s", why: "A different tool (local file scanner), not the website." },
];

export const SAFE_DEPLOY = [
  "Merge in the order above, into one branch.",
  "cd gleyde-security && npm ci && npm test (all green, including the secret scan).",
  "Start it locally (npm run dev) and click through the home page, /security-check, /contact, /shield and /caller (503 is right until Access is set).",
  "Deploy: GitHub → Actions → Gleyde Security → Run workflow → pick that branch. It tests first and deploys only if green.",
  "Within 5 minutes: open gleyde.com in a private window; run a Security Check; send a contact message.",
  "If anything is wrong: Cloudflare → Pages → gleyde-security → Deployments → last good one → Rollback.",
];

export const REPOS = [
  { name: "27eydes-blip/Cheats", note: "Has gleyde-security/ (the site) and the deploy workflow. Most recent work is here." },
  { name: "27eydes-blip/Gleyde-Security-", note: "Second repo. The caller dashboard came from its PR #1. Needs confirming which is the source of truth." },
];
