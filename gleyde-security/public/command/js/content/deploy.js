/* Deploy floor: what is live, the safe merge order, and branches you must never deploy from.
   Facts from git and Cloudflare (read-only) on VERIFIED. The live card on screen is refreshed
   server-side when COMMAND_CF_API_TOKEN is set; this file is the fallback. */
export const VERIFIED = "2026-12-07";

export const LIVE = {
  commit: "a6fc0b97",
  branch: "claude/gleyde-cybersecurity-site-cv4rjj",
  at: "2026-12-07 08:12 UTC",
  how: "Direct upload with wrangler (labelled \"main\" in Cloudflare, uploaded with uncommitted changes). The Pages project is not connected to Git.",
  behind: "14 site commits behind overnight/combined: no /shield page, the old 4-tier prices, and no contact-form failure logging.",
};

/* ONE safe order. Everything below is already merged, conflict-free and tested together on
   claude/gleyde-command-center-excellent, so the merges are fast-forwards. */
export const MERGE_ORDER = [
  {
    step: "Clear the secret-scan alarm",
    branch: "backup/overnight-combined-before-rewrite",
    action: "Delete it, plus overnight/combined-clean (identical files, old history). Until then CI's secret scan fails on every branch.",
  },
  {
    step: "Fast-forward the base to the combined branch",
    branch: "claude/gleyde-command-center-excellent → overnight/combined",
    action: "Contains overnight/combined, claude/caller-upgrade, claude/alive-design, the Command Center and what is live today (claude/caller-dashboard-d1aujd). A fast-forward: no merge commit, nothing to resolve.",
  },
  {
    step: "Point the deploy workflow at that one branch",
    branch: ".github/workflows/gleyde-security.yml",
    action: "Done in one commit: push branches are [overnight/combined] only, and the deploy job refuses any other branch, so manual runs elsewhere test but never deploy. Other branches keep their own old copy of the workflow, so still never push to main or claude/gleyde-cybersecurity-site-cv4rjj.",
  },
  {
    step: "Test the exact commit you will deploy",
    branch: "overnight/combined",
    action: "cd gleyde-security && npm ci && npm test, then the browser suites (scripts/e2e-all.mjs). All green, secret scan included.",
  },
  {
    step: "Deploy once",
    branch: "overnight/combined",
    action: "Fast-forwarding overnight/combined to the release commit deploys it (a push there is the trigger). Or: GitHub → Actions → Gleyde Security → Run workflow → Branch: overnight/combined. Runs from other branches no longer deploy.",
  },
  {
    step: "Check, then set up the locked tools",
    branch: "gleyde.com",
    action: "Home, /security-check, /contact, /shield (\"Launching soon\"). /caller and /command should answer 503 \"isn't set up yet\": correct until Access, settings and databases exist (Setup wizard). Migrations last: caller 0001 to 0003, then command 0001.",
  },
];

export const NEVER_DEPLOY = [
  { branch: "claude/gleyde-cybersecurity-site-cv4rjj", why: "Behind; its own copy of the old workflow still deploys on a push there. Its one newer commit (a6fc0b97, the CALLER_DB binding) is what is live now." },
  { branch: "claude/cooler-design", why: "Same commit as the branch above. Removes the dashboard and Shield." },
  { branch: "claude/gleyde-shield", why: "10 commits behind; no caller dashboard isolation fixes. Already merged into overnight/combined." },
  { branch: "claude/caller-dashboard-d1aujd", why: "What's live now, but behind. Redeploying it is a rollback, not an update." },
  { branch: "main", why: "Has no gleyde-security/ folder at all." },
  { branch: "backup/overnight-combined-before-rewrite", why: "Holds the fake test keys in history. Delete, never deploy." },
  { branch: "claude/gleyde-sentinel-phase-1-kerh1s", why: "A different tool (Sentinel, the computer agent), not the website." },
  { branch: "overnight/combined-clean", why: "Same files as overnight/combined with the old, pre-rewrite history. Delete." },
  { branch: "claude/overnight-combined-duplicate", why: "An older variant of combined (3 commits, 38 files differ, including the caller fonts and chat-mailer). Not part of the plan. Needs confirming before deleting." },
];

export const SAFE_DEPLOY = [
  "Merge in the order above: it is one fast-forward into overnight/combined.",
  "cd gleyde-security && npm ci && npm test (all green, including the secret scan).",
  "Start it locally (npm run dev) and click through the home page, /security-check, /contact, /shield and /caller (503 is right until Access is set).",
  "Deploy: GitHub → Actions → Gleyde Security → Run workflow → Branch: overnight/combined. It tests first and deploys only if green.",
  "Within 5 minutes: open gleyde.com in a private window; run a Security Check; send a contact message.",
  "If anything is wrong: Cloudflare → Pages → gleyde-security → Deployments → last good one → Rollback.",
];

export const REPOS = [
  { name: "27eydes-blip/Cheats", note: "Has gleyde-security/ (the site) and the deploy workflow. Most recent work is here." },
  { name: "27eydes-blip/Gleyde-Security-", note: "Second repo. The caller dashboard came from its PR #1. Needs confirming which is the source of truth." },
];
