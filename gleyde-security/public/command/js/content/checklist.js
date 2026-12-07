/* Setup wizard (the launch checklist): every step left before the private tools work, in ONE safe
   order. Ticks are stored in COMMAND_DB (checklist_state) by admins; this file is the list itself,
   so it shows even with no database. Each step has:
     do      the exact click path or command (names only, never values)
     verify  how to prove it worked
     sets    the settings or bindings it creates: the Preflight page shows whether each is present
     since   when the step was first written down (git history), for the Lobby's "oldest step"
   "known" is what was true when this file was last verified (VERIFIED). */
export const VERIFIED = "2026-12-05";

export const PHASES = [
  { id: "clean", title: "Clean up the repository", blurb: "Two minutes. Stops CI's secret scan from failing on every branch." },
  { id: "access", title: "Sign-in: Cloudflare Access", blurb: "Two separate Access apps, one-time PIN, email allowlists." },
  { id: "settings", title: "Settings (names only)", blurb: "Workers & Pages → gleyde-security → Settings → Variables and Secrets → Production. Values go there, never into the repo or chat." },
  { id: "databases", title: "Databases (D1) and bindings", blurb: "Create each database, then add its binding to wrangler.toml in one reviewed commit." },
  { id: "migrations", title: "Migrations (last)", blurb: "Creates the tables. Additive only: nothing existing is changed or deleted." },
  { id: "deploy", title: "Deploy and test", blurb: "One deploy of the combined branch, then prove the locks work." },
  { id: "other", title: "Other launch items", blurb: "Not needed to sign in, but needed before launch." },
];

const CF = "dash.cloudflare.com";
const VARS = "Workers & Pages → gleyde-security → Settings → Variables and Secrets → Production";

export const CHECKLIST = [
  {
    id: "secret-scan-backup", phase: "clean", since: "2026-12-04",
    title: "Delete the two branches that hold the old history",
    why: "CI's secret scan reads every branch's history. backup/overnight-combined-before-rewrite still holds the fake test keys, so the scan fails everywhere while it exists.",
    do: [
      "Confirm nothing else is needed from backup/overnight-combined-before-rewrite.",
      "GitHub → 27eydes-blip/Cheats → Branches → delete backup/overnight-combined-before-rewrite.",
      "Delete overnight/combined-clean too (same files as overnight/combined, old history).",
    ],
    verify: ["GitHub → Actions → Gleyde Security: the next run's \"Unit, attack, scanner and secret-scan tests\" step is green."],
    sets: [],
    known: "Not done: both branches still exist.",
  },
  {
    id: "zero-trust", phase: "access", since: "2026-12-04",
    title: "Turn on Zero Trust and choose the team name",
    why: "The team name decides the team domain (<team>.cloudflareaccess.com) that both tools verify sign-ins against.",
    do: [
      `${CF} → Zero Trust. First time only: pick a team name (for example gleyde) and the Free plan (up to 50 users).`,
      "Zero Trust → Settings → Authentication → Login methods: make sure One-time PIN is listed.",
    ],
    verify: ["https://<team>.cloudflareaccess.com opens a Cloudflare sign-in page.", "Write the team domain down for the CF_ACCESS_TEAM_DOMAIN step."],
    sets: [],
    known: "Not done: the team name has not been chosen.",
  },
  {
    id: "access-caller", phase: "access", since: "2026-12-04",
    title: "Access app for the caller dashboard (Gleyde Caller)",
    why: "Without it /caller and /api/caller answer 503 to everyone (fail closed).",
    do: [
      "Zero Trust → Access → Applications → Add an application → Self-hosted.",
      "Name: Gleyde Caller. Session duration: 8 hours.",
      "Public hostnames: gleyde.com, www.gleyde.com and gleyde-security.pages.dev, each with paths caller AND api/caller.",
      "Login methods: One-time PIN (docs/caller/ACCESS-SETUP.md also allows Google). Policy \"Callers\": Allow, Include → Emails → each caller and each admin. Never \"Everyone\".",
      "Save, then Overview → copy the Application Audience (AUD) Tag for the next phase.",
    ],
    verify: ["In a private window, open https://gleyde.com/caller/: Cloudflare asks for an email.", "An email that isn't on the policy gets no PIN."],
    sets: [],
    known: "Not done: the account has no Access applications.",
  },
  {
    id: "access-command", phase: "access", since: "2026-12-05",
    title: "Access app for the Command Center (Gleyde Command Center)",
    why: "A separate app with its own audience tag, so a caller's sign-in can never open /command.",
    do: [
      "Zero Trust → Access → Applications → Add an application → Self-hosted. A NEW app: don't add paths to the caller app.",
      "Name: Gleyde Command Center. Session duration: 8 hours.",
      "Public hostnames: gleyde.com, www.gleyde.com and gleyde-security.pages.dev, each with paths command AND api/command.",
      "Login methods: One-time PIN only. Policy \"Command Center team\": Allow, Include → Emails → the four team emails only. No callers.",
      "Save, then Overview → copy its Application Audience (AUD) Tag.",
    ],
    verify: ["In a private window, open https://gleyde.com/command/: Cloudflare asks for an email.", "A caller's email gets no PIN."],
    sets: [],
    known: "Not done.",
  },
  {
    id: "settings-access", phase: "settings", since: "2026-12-04",
    title: "CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD and COMMAND_ACCESS_AUD",
    why: "Every request's Access token is checked against these. Missing values mean everyone is refused.",
    do: [
      `${CF} → ${VARS} → Add.`,
      "CF_ACCESS_TEAM_DOMAIN = your team domain (<team>.cloudflareaccess.com).",
      "CF_ACCESS_AUD = the Gleyde Caller app's AUD tag. COMMAND_ACCESS_AUD = the Command Center app's AUD tag. They must differ: if they match, the Command Center refuses everyone.",
      "If the dashboard shows variables as managed by wrangler.toml (read-only), add these as type Secret instead. Needs confirming.",
    ],
    verify: ["Preflight shows Yes for all three and \"Command Center audience differs from the caller app's\".", "Settings apply to new deployments only: they take effect at the deploy step."],
    sets: ["CF_ACCESS_TEAM_DOMAIN", "CF_ACCESS_AUD", "COMMAND_ACCESS_AUD"],
    known: "Not done: none of the three is set in production.",
  },
  {
    id: "settings-people", phase: "settings", since: "2026-12-05",
    title: "Admin and team emails: CALLER_ADMIN_EMAILS and COMMAND_TEAM_EMAILS",
    why: "CALLER_ADMIN_EMAILS makes people admins here AND in the caller dashboard. COMMAND_TEAM_EMAILS is the second lock: anyone else who passes Access is refused.",
    do: [
      `${CF} → ${VARS}.`,
      "CALLER_ADMIN_EMAILS: both admins' emails, comma-separated (Sammy Eyde and Tristan Kerr).",
      "COMMAND_TEAM_EMAILS: the two callers' emails, comma-separated (Pierce Habayeb and Mateo Juncaj). Nobody else.",
      "Type the emails only into Cloudflare. Never into the repo, chat or a task note.",
    ],
    verify: ["Preflight shows CALLER_ADMIN_EMAILS with 2 entries and COMMAND_TEAM_EMAILS set.", "After deploy: a team member sees no Admin section, and /command/#/admin/leads says \"Admins only\"."],
    sets: ["CALLER_ADMIN_EMAILS", "COMMAND_TEAM_EMAILS"],
    known: "CALLER_ADMIN_EMAILS is set (production settings list, 2026-12-04). COMMAND_TEAM_EMAILS is not.",
  },
  {
    id: "settings-csrf", phase: "settings", since: "2026-12-04",
    title: "CALLER_CSRF_SECRET (shared by both tools)",
    why: "Signs the anti-forgery token on every write. Both tools use it, each under its own label.",
    do: [
      "Already listed as set in production (2026-12-04). If Preflight says No:",
      "Run openssl rand -base64 48 on your own computer, then add CALLER_CSRF_SECRET as type Secret. Never paste the value anywhere else.",
    ],
    verify: ["Preflight shows CALLER_CSRF_SECRET: Yes."],
    sets: ["CALLER_CSRF_SECRET"],
    known: "Set in production (settings list, 2026-12-04).",
  },
  {
    id: "caller-db", phase: "databases", since: "2026-12-04",
    title: "Caller database gleyde-caller and the CALLER_DB binding",
    why: "The caller dashboard answers 503 until its database is bound.",
    do: [
      "In gleyde-security/: npx wrangler d1 create gleyde-caller",
      "Add to wrangler.toml (an id is not a secret): [[d1_databases]] binding = \"CALLER_DB\", database_name = \"gleyde-caller\", database_id = \"<printed id>\", migrations_dir = \"migrations-caller\".",
      "Commit that change on overnight/combined.",
    ],
    verify: ["npx wrangler d1 list shows gleyde-caller.", "After deploy: Preflight shows CALLER_DB: Yes."],
    sets: ["CALLER_DB"],
    known: "Not done: production has no CALLER_DB binding.",
  },
  {
    id: "command-db", phase: "databases", since: "2026-12-05",
    title: "Command Center database gleyde-command and the COMMAND_DB binding",
    why: "Tasks, clients, checklist ticks and the admin log live here. Runbooks and Break glass work without it.",
    do: [
      "In gleyde-security/: npx wrangler d1 create gleyde-command",
      "Add to wrangler.toml: [[d1_databases]] binding = \"COMMAND_DB\", database_name = \"gleyde-command\", database_id = \"<printed id>\", migrations_dir = \"migrations-command\".",
      "Commit that change on overnight/combined.",
    ],
    verify: ["npx wrangler d1 list shows gleyde-command.", "After deploy: the top bar says \"Database on\" and Preflight shows COMMAND_DB: Yes."],
    sets: ["COMMAND_DB"],
    known: "Database created; binding committed in wrangler.toml on claude/gleyde-command-center-excellent (2026-12-07). Not deployed yet.",
  },
  {
    id: "caller-migrations", phase: "migrations", since: "2026-12-04",
    title: "Apply the caller migrations (0001, 0002, 0003)",
    why: "Creates the caller tables. 0003 adds the call-flow columns and is additive.",
    do: ["In gleyde-security/: npx wrangler d1 migrations apply gleyde-caller --remote", "Read the list it shows before typing y."],
    verify: ["npx wrangler d1 migrations list gleyde-caller --remote says there are no migrations to apply.", "After deploy: Preflight shows all three caller migrations applied."],
    sets: ["migrations:caller"],
    known: "Not done.",
  },
  {
    id: "command-migrations", phase: "migrations", since: "2026-12-05",
    title: "Apply the Command Center migration (0001)",
    why: "Creates tasks, clients, checklist_state, admin_log and presence. The clients table itself refuses testing stages without a signed authorization.",
    do: ["In gleyde-security/: npx wrangler d1 migrations apply gleyde-command --remote", "Read the list it shows before typing y."],
    verify: ["npx wrangler d1 migrations list gleyde-command --remote says there are no migrations to apply.", "After deploy: Preflight shows the Command Center migration applied, and Tasks loads."],
    sets: ["migrations:command"],
    known: "Not done.",
  },
  {
    id: "deploy-combined", phase: "deploy", since: "2026-12-05",
    title: "Deploy the combined branch once",
    why: "Production is an older upload (26f04b3). The combined branch has everything, already tested together.",
    do: [
      "Follow the Deploy floor's safe merge order: fast-forward overnight/combined, point the workflow at it, run the tests.",
      "GitHub → Actions → Gleyde Security → Run workflow → Branch: overnight/combined.",
    ],
    verify: ["The Lobby's \"Live branch\" shows the new commit.", "gleyde.com, /security-check and /contact work; /shield says \"Launching soon\"."],
    sets: [],
    known: "Not done.",
  },
  {
    id: "test-locks", phase: "deploy", since: "2026-12-05",
    title: "Prove the locks: admin, team member, caller, outsider",
    why: "The tools must let in exactly the right people.",
    do: [
      "Private window, an admin's email: /command opens with the Admin section.",
      "A team member's email: /command opens without Admin; #/admin/leads says \"Admins only\".",
      "A caller's email on /command: no PIN. An unlisted email anywhere: no PIN.",
    ],
    verify: ["Admin → Admin log shows the team member's refused attempt under their own email."],
    sets: [],
    known: "Not done.",
  },
  {
    id: "chat-mailer", phase: "other", since: "2026-12-04",
    title: "Deploy the chat-mailer Worker (transcripts + 30-day purge)",
    why: "The privacy page promises chats are deleted after 30 days. Until this Worker runs, nothing deletes them.",
    do: ["Follow gleyde-security/docs/CHAT-MAILER-DEPLOY.md.", "Then add its two Worker secrets: RESEND_API_KEY and OWNER_EMAIL."],
    verify: ["npx wrangler tail gleyde-chat-mailer shows a run every 15 minutes."],
    sets: [],
    known: "Not done: no gleyde-chat-mailer Worker exists in the account.",
  },
  {
    id: "kv", phase: "other", since: "2026-12-04",
    title: "KV namespace RATE_LIMIT_KV",
    why: "Rate limits and the 15-minute Security Check cache work across Cloudflare's servers only with KV.",
    do: ["In gleyde-security/: npx wrangler kv namespace create RATE_LIMIT_KV", "Uncomment the [[kv_namespaces]] block in wrangler.toml and paste the id."],
    verify: ["After deploy: Preflight shows RATE_LIMIT_KV: Yes."],
    sets: ["RATE_LIMIT_KV"],
    known: "Not done: production has no KV binding.",
  },
  {
    id: "waf", phase: "other", since: "2026-12-04",
    title: "Firewall rate-limit rule (Gleyde API)",
    why: "The hard limit across all of Cloudflare. The code's own limits are per server.",
    do: ["gleyde.com → Security → WAF → Rate limiting rules (docs/MORNING-CHECKLIST.md step 7). The free plan allows one rule.", "Follow the paths in that step. Adding /api/caller and /api/command to the same rule is a suggestion here, not in the doc: needs confirming it fits the one-rule limit."],
    verify: ["The rule is listed as Active."],
    sets: [],
    known: "Not verified (rules can't be read with the access used for this check).",
  },
  {
    id: "contact-email", phase: "other", since: "2026-12-04",
    title: "Diagnose contact-form email delivery",
    why: "The form showed \"couldn't send\". The code now logs the exact failing step.",
    do: ["Follow the \"Contact form could not send\" runbook (Operations → Contact form).", "Check gleyde.com is Verified in Resend."],
    verify: ["A test message from /contact arrives within a minute."],
    sets: [],
    known: "Open.",
  },
  {
    id: "todo-edit", phase: "other", since: "2026-12-04",
    title: "Replace the TODO-EDIT placeholders",
    why: "Bios, company story, privacy details and the pricing one-pager still have placeholders.",
    do: ["Search the repo for TODO-EDIT (list in docs/MORNING-CHECKLIST.md)."],
    verify: ["Searching gleyde-security/public for TODO-EDIT finds nothing."],
    sets: [],
    known: "Open.",
  },
  {
    id: "attorney", phase: "other", since: "2026-12-04",
    title: "Attorney review: agreement, scope, privacy page, disclaimers",
    why: "All legal wording is a draft. See Vault.",
    do: ["Send docs/client-authorization-agreement-template.md, docs/legal-notes.md and public/privacy.html to an attorney."],
    verify: ["The attorney's sign-off is filed, and the Vault entries are updated."],
    sets: [],
    known: "Open.",
  },
  {
    id: "insurance", phase: "other", since: "2026-12-04",
    title: "Cyber liability and tech E&O insurance",
    why: "Not in place. Get it before any active testing for clients.",
    do: ["Talk to an insurance broker (docs/legal-notes.md section 6)."],
    verify: ["Policies are in place and filed."],
    sets: [],
    known: "Open.",
  },
  {
    id: "status-tokens", phase: "other", since: "2026-12-05", optional: true,
    title: "Optional: read-only status tokens for the Lobby and Deploy floors",
    why: "Lets the Lobby show the live deployment and CI without GitHub's anonymous rate limit. Without them the Lobby shows what was read by hand, and the Deploy floor says Cloudflare deploys are not connected. GitHub status still works without a token, within GitHub's anonymous limit.",
    do: [
      "COMMAND_GITHUB_TOKEN: a fine-grained GitHub token for 27eydes-blip/Cheats only, Actions: read and Contents: read.",
      "COMMAND_CF_API_TOKEN: a Cloudflare token with only Account → Cloudflare Pages → Read, plus COMMAND_CF_ACCOUNT_ID (text).",
      `Add the tokens as type Secret in ${VARS}. Never paste them in chat.`,
    ],
    verify: ["The Lobby's Live branch card says \"Read from Cloudflare just now.\"", "Preflight shows all three as Yes."],
    sets: ["COMMAND_GITHUB_TOKEN", "COMMAND_CF_API_TOKEN", "COMMAND_CF_ACCOUNT_ID"],
    known: "Not set.",
  },
];

export const CHECKLIST_IDS = CHECKLIST.map((c) => c.id);

/* Migrations each database should have, for Preflight. tests/command-content.test.js keeps this
   in step with the migrations-* folders. */
export const MIGRATIONS = {
  caller: ["0001_caller.sql", "0002_accounts.sql", "0003_call_flow.sql", "0004_lead_import.sql"],
  command: ["0001_command.sql"],
};

/* Days since the oldest unfinished (non-optional) step was first written down. */
export function oldestOpen(doneIds, now = Date.now()) {
  const open = CHECKLIST.filter((c) => !c.optional && !doneIds.has(c.id));
  if (!open.length) return null;
  const oldest = open.reduce((a, b) => (a.since <= b.since ? a : b));
  return { id: oldest.id, title: oldest.title, since: oldest.since, days: Math.max(0, Math.floor((now - Date.parse(`${oldest.since}T00:00:00Z`)) / 86_400_000)), open: open.length };
}
