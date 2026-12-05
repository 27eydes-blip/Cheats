/* "How to fix" runbooks. Static, so they open even when the database is down.
   lastVerified: the date someone last checked these steps against the real systems.
   The Command Center warns when a runbook is older than 30 days. Re-check it, then update the date. */
export const STALE_DAYS = 30;

export const RUNBOOKS = [
  {
    id: "contact-could-not-send",
    title: "Contact form says \"could not send message\"",
    system: "contact",
    symptoms: ["Visitors see \"Sorry, your message didn't go through\".", "Messages don't arrive in the CONTACT_TO_EMAIL inbox."],
    steps: [
      "See the real reason (2 minutes): Cloudflare → Workers & Pages → gleyde-security → Deployments → Production → Functions → Real-time logs → Begin log stream. Submit the form. Find the line with \"event\":\"email_send_failed\" or \"turnstile_failed\". Its hint says what to do.",
      "Status 403 from Resend: open resend.com → Domains → gleyde.com. It must say Verified. If not, copy each record it lists (resend._domainkey, MX and TXT on send) into Cloudflare DNS as DNS only (grey cloud), then click Verify.",
      "Status 401: the key is wrong or revoked. Create a new Resend key with Sending access, then: npx wrangler pages secret put RESEND_API_KEY --project-name gleyde-security",
      "Reason \"config\": RESEND_API_KEY, CONTACT_FROM_EMAIL or CONTACT_TO_EMAIL is missing or badly formatted. CONTACT_FROM_EMAIL must be on the verified domain, e.g. Gleyde <hello@gleyde.com>.",
      "Status 422: Resend refused a field, usually the From address. Status 429: sending quota reached; wait or upgrade.",
      "Secrets only apply to NEW deployments. Redeploy after changing one (Deploy floor → safe deploy).",
    ],
    verify: "Submit the form with your own email. It arrives within a minute, and the log has no *_failed line.",
    escalate: "Full table of 12 causes: gleyde-security/docs/CONTACT-FORM-FIX.md.",
    lastVerified: "2026-12-05",
  },
  {
    id: "turnstile",
    title: "Turnstile failures (\"verification failed\" or the widget never appears)",
    system: "security-check",
    symptoms: ["\"Verification failed. Please try the check again.\"", "\"Please complete the quick verification\" but no widget shows.", "\"Our contact form is being set up\"."],
    steps: [
      "Cloudflare → Turnstile → the widget → Hostnames. It must list gleyde.com AND www.gleyde.com.",
      "The widget's site key must equal TURNSTILE_SITE_KEY and its secret key TURNSTILE_SECRET_KEY. Both must come from the SAME widget.",
      "Log line reason \"rejected\" with codes [\"invalid-input-secret\"]: the secret is wrong. Put the right one: npx wrangler pages secret put TURNSTILE_SECRET_KEY --project-name gleyde-security",
      "Widget missing: TURNSTILE_SITE_KEY isn't set, or a browser extension blocks challenges.cloudflare.com. Try a private window.",
      "Never add 'unsafe-inline' to the CSP to \"fix\" Turnstile. The CSP already allows challenges.cloudflare.com for scripts and frames.",
      "Redeploy after changing a secret.",
    ],
    verify: "Run a Security Check on gleyde.com and submit the contact form. Both pass verification.",
    escalate: "docs/CONTACT-FORM-FIX.md causes 9 to 11.",
    lastVerified: "2026-12-05",
  },
  {
    id: "blank-page",
    title: "Blank page or the site is down",
    system: "public-site",
    symptoms: ["gleyde.com shows a white page, an error, or doesn't load.", "Lobby shows the site as down."],
    steps: [
      "Check from a phone on mobile data too, so it isn't just your network.",
      "Blank page but HTML loads: open the browser console. \"Refused to load … Content Security Policy\" means something injected a script. Turn OFF Rocket Loader, Email Address Obfuscation and automatic Web Analytics in Cloudflare.",
      "Cloudflare error page (52x): check cloudflarestatus.com, then Workers & Pages → gleyde-security → Deployments.",
      "A bad deploy: Deployments → the last good Production deployment → ⋯ → Rollback to this deployment. This is instant and doesn't need GitHub.",
      "\"DNS_PROBE\" or a domain error: Cloudflare → gleyde.com → DNS. The apex and www must point at the Pages project; Pages → Custom domains must show both as Active.",
      "Still down: follow Break glass → Site down.",
    ],
    verify: "gleyde.com, /security-check and /contact load in a private window, and the Security Check runs.",
    escalate: "Cloudflare support (dashboard → Support).",
    lastVerified: "2026-12-05",
  },
  {
    id: "failed-ci",
    title: "Failed CI (the Gleyde Security workflow is red)",
    system: "github",
    symptoms: ["GitHub → Actions → Gleyde Security shows a red X.", "Nothing deploys."],
    steps: [
      "Open the run and the failing step. \"Unit, attack, scanner and secret-scan tests\" or \"Live tests\"?",
      "Secret scan fails naming commit b48aeeb4: that is the old fake test keys. CI checks out every branch's history, so it fails while a branch containing it exists (backup/overnight-combined-before-rewrite, by the 2026-12-04 notes; needs confirming on GitHub). Fix: delete that branch (Setup wizard, step 1).",
      "Shield test fails: a page says monitoring is running, or the pages are out of sync. Run npm run shield:sync, then npm test.",
      "Site lint fails (fingerprint): a CSS or JS file changed without updating its ?v= in the HTML.",
      "Reproduce locally: cd gleyde-security && npm ci && npm test.",
      "Never skip or disable a test to get green. Fix the cause.",
    ],
    verify: "Re-run the workflow (Actions → the run → Re-run failed jobs). It's green.",
    escalate: "Ask in the team chat with the run link.",
    lastVerified: "2026-12-05",
  },
  {
    id: "locked-dashboard",
    title: "Locked out of the caller dashboard or the Command Center",
    system: "access",
    symptoms: ["503 \"Sign-in … isn't set up yet\".", "401 \"Please sign in through Cloudflare Access\".", "403 \"isn't on the … list\"."],
    steps: [
      "503 \"isn't set up yet\": CF_ACCESS_TEAM_DOMAIN or the app's AUD (CF_ACCESS_AUD for /caller, COMMAND_ACCESS_AUD for /command) is missing. For /command, also when COMMAND_ACCESS_AUD equals CF_ACCESS_AUD.",
      "503 \"No Command Center admins are set\": CALLER_ADMIN_EMAILS is empty.",
      "503 \"database isn't connected\": the CALLER_DB binding is missing from wrangler.toml. (The Command Center page itself opens without COMMAND_DB; only its database floors show this.)",
      "401: the AUD tag doesn't match the Access app, the team domain is wrong, or the path isn't covered by the Access app (both the page path and the api/ path are needed).",
      "403 on /caller: the email is in Access but wasn't added under Admin → Callers. 403 on /command: COMMAND_TEAM_EMAILS is set and doesn't include them.",
      "Admin can't see the Admin floor: their email in CALLER_ADMIN_EMAILS is misspelled. Case doesn't matter; spaces after commas are fine.",
      "No PIN arrives: the email isn't in the Access policy (Access sends no code to unlisted emails), or check spam.",
      "Changed a setting? Redeploy. Settings apply only to new deployments.",
    ],
    verify: "Private window: the right person gets in; an unlisted email gets no PIN.",
    escalate: "docs/caller/ACCESS-SETUP.md (\"If something goes wrong\") and docs/command/SETUP.md.",
    lastVerified: "2026-12-05",
  },
  {
    id: "chat-unavailable",
    title: "AI chat says it isn't available",
    system: "ai-chat",
    symptoms: ["The chat answers \"The chat isn't available right now\" (no ANTHROPIC_API_KEY), \"The assistant is taking a break for today\" (daily cap reached), \"The assistant is busy right now\" (429/529 from Anthropic) or \"Something went wrong on our side\" (any other model error)."],
    steps: [
      "Admin → Secrets status: ANTHROPIC_API_KEY must be set.",
      "Anthropic console → Billing: is the credit balance used up or the monthly spending cap reached? The site has no way to see this.",
      "The site's own daily cap (CHAT_DAILY_CAP, default 500 messages) is a fixed 24-hour window that resets at 00:00 UTC. Without RATE_LIMIT_KV it counts per Cloudflare server, not site-wide.",
      "Real-time logs: \"chat model error\" with a status: 401 = bad key, 5xx = Anthropic outage. Rate limits (429) and overload (529) are not logged; the visitor sees \"busy\".",
    ],
    verify: "Ask the chat a question on gleyde.com.",
    escalate: "Anthropic status page.",
    lastVerified: "2026-12-05",
  },
  {
    id: "chat-mailer",
    title: "Chat transcripts aren't emailed, or old chats aren't deleted",
    system: "chat-mailer",
    symptoms: ["No transcript emails.", "Chats older than 30 days still exist."],
    steps: [
      "Is the Worker deployed? As of the last check it is NOT. Deploy it: docs/CHAT-MAILER-DEPLOY.md.",
      "npx wrangler tail gleyde-chat-mailer. \"reason\":\"config\" means RESEND_API_KEY, OWNER_EMAIL or MAIL_FROM is missing (Worker secrets, not Pages; MAIL_FROM is in the Worker's wrangler.toml).",
      "403 from Resend: gleyde.com isn't Verified in Resend (see the contact form runbook).",
    ],
    verify: "Send a chat message; within 30 minutes the tail shows \"emailed 1 failed 0\".",
    escalate: "docs/CHAT-MAILER-DEPLOY.md.",
    lastVerified: "2026-12-05",
  },
];

/* Days since `date` (YYYY-MM-DD), at `now`. */
export function ageDays(date, now = Date.now()) {
  const t = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(t) ? Infinity : Math.floor((now - t) / 86400_000);
}
export const isStale = (date, now = Date.now()) => ageDays(date, now) > STALE_DAYS;
