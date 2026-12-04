# Contact form: why it can say "couldn't send", and how to fix it

The contact form (`/contact` → `functions/api/contact.js`) sends email through **Resend**. If anything
in the chain fails, the visitor now sees a friendly message ("Sorry, your message didn't go through.
That's a problem on our side…") and the server writes **one log line** saying exactly which step
failed and the most likely fix. Logs never contain the API key, the visitor's message, or full email
addresses (they're masked like `j***@example.com`).

## The settings the code reads (exact names)

Set in **Cloudflare → Workers & Pages → gleyde-security → Settings → Variables and Secrets →
Production**. All are already present in production as of 2026-12-04, but their *values* can't be
checked from here.

| Name | What it must be |
|---|---|
| `RESEND_API_KEY` | A Resend API key with **Sending access**. Starts with `re_`. |
| `CONTACT_FROM_EMAIL` | The sender, on a domain **verified in Resend**: `hello@gleyde.com` or `Gleyde <hello@gleyde.com>`. Not a Gmail/Outlook address. |
| `CONTACT_TO_EMAIL` | Where inquiries go. Several are allowed, comma-separated. |
| `TURNSTILE_SITE_KEY` | The Turnstile widget's **site key** (public). |
| `TURNSTILE_SECRET_KEY` | The **secret key of the same widget**. |
| `RATE_LIMIT_SALT` | Any long random string. |
| `ALLOWED_ORIGINS` | Optional. Extra origins, comma-separated. Not needed for gleyde.com or www.gleyde.com. |
| `RATE_LIMIT_KV` (binding) | Optional KV namespace for rate limits that persist (see MORNING-CHECKLIST). |

## Every reason a message can fail

| # | Cause | Visitor sees | Log line (`event`, `reason`) |
|---|---|---|---|
| 1 | `RESEND_API_KEY`, `CONTACT_FROM_EMAIL` or `CONTACT_TO_EMAIL` missing | Friendly "didn't go through" | `email_send_failed`, `config`, names the setting |
| 2 | `CONTACT_FROM_EMAIL` badly formatted (e.g. missing `<>`), or `CONTACT_TO_EMAIL` has a typo | same | `email_send_failed`, `config` |
| 3 | `RESEND_API_KEY` wrong, revoked, or from another Resend account (Resend **401**) | same | `resend_rejected`, `status: 401` |
| 4 | **gleyde.com not verified in Resend**, or its DNS records were removed (Resend **403**). *Most likely cause*: today's DNS problem (gleyde.com's own records were missing) may also have removed Resend's records. | same | `resend_rejected`, `status: 403` |
| 5 | Sending from `onboarding@resend.dev` (Resend's test sender) to anyone but your own Resend login (Resend **403**) | same | `resend_rejected`, `status: 403` |
| 6 | Resend refuses a field, usually the From address (Resend **422**) | same | `resend_rejected`, `status: 422` |
| 7 | Resend rate limit or the plan's daily sending quota (Resend **429**) | same | `resend_rejected`, `status: 429` |
| 8 | Resend outage or network blip | same | `resend_rejected` (5xx) or `network` |
| 9 | `TURNSTILE_SECRET_KEY` wrong or from a different widget | "Verification failed. Please try the check again." | `turnstile_failed`, `rejected`, `invalid-input-secret` |
| 10 | Turnstile widget doesn't list the hostname (e.g. **www.gleyde.com** missing) so it never loads | "Please complete the quick verification…" | `turnstile_failed`, `no_token` |
| 11 | `TURNSTILE_SITE_KEY` not set: the widget can't render | "Our contact form is being set up…" | none (browser only) |
| 12 | Visitor sent 5 messages in an hour from one IP | "You have sent several messages recently…" | none (by design) |

Before today, causes 3 to 8 all looked the same: one bare `Resend error 403 …` line.

## Fix steps, in order

1. **See the real reason (2 minutes).**
   - Cloudflare → Workers & Pages → gleyde-security → **Deployments** → the Production deployment →
     **Functions** → **Real-time logs** → **Begin log stream**.
   - Submit the contact form on gleyde.com, then find the line with `"event":"email_send_failed"` or
     `"event":"turnstile_failed"`. Its `hint` says what to do.
   - From a terminal instead: `npx wrangler pages deployment tail --project-name gleyde-security`
     (pick the production deployment).
2. **Check the domain in Resend** (fixes causes 4 and 6).
   - resend.com → **Domains** → `gleyde.com` must say **Verified**.
   - If it says *Not started*, *Pending* or *Failed*: open it, copy each DNS record it lists (the
     DKIM record `resend._domainkey`, plus MX and TXT on `send`). Add each in Cloudflare →
     gleyde.com → **DNS → Records**, set to **DNS only** (grey cloud).
   - Click **Verify** in Resend. It usually goes green within minutes.
3. **Check the sender.**
   - `CONTACT_FROM_EMAIL` must use the verified domain, e.g. `Gleyde <hello@gleyde.com>`.
   - If you change it: `npx wrangler pages secret put CONTACT_FROM_EMAIL --project-name gleyde-security`.
4. **Check the key** (fixes cause 3).
   - resend.com → **API Keys**. If unsure, create a new key with *Sending access* restricted to
     gleyde.com.
   - Then run `npx wrangler pages secret put RESEND_API_KEY --project-name gleyde-security` and paste
     the key.
5. **Check Turnstile** (fixes causes 9 to 11).
   - Cloudflare → **Turnstile** → the widget → **Hostnames**. It must list both `gleyde.com` and
     `www.gleyde.com`.
   - The widget's site key and secret key must match `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
6. **Redeploy if you changed any secret.** Secrets only apply to new deployments. Use the GATED
   deploy in MORNING-CHECKLIST.md, or run the "Gleyde Security" workflow again from GitHub Actions.
7. **Test.** Submit the form with your own email. You should get the email in `CONTACT_TO_EMAIL`'s
   inbox within a minute, and the log should show no `*_failed` line.

The old one-off workflow `.github/workflows/gleyde-contact-diagnose.yml` can be deleted once this
works. Its log step crashed in November ("Missing deployment"). The structured log lines above
replace it.
