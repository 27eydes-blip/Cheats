# Chat mailer Worker: review notes and deploy commands

`workers/chat-mailer` is a small, separate Cloudflare Worker with no web address (`workers_dev = false`,
no routes). It runs on two schedules:

| Schedule | What it does |
|---|---|
| Every 15 minutes (`*/15 * * * *`) | Finds chats idle for 15+ minutes that haven't been emailed. Sends one transcript email per chat to `OWNER_EMAIL` through Resend, then marks the chat emailed. If a send fails, the chat stays unmarked and the next run retries it. |
| Daily at 04:23 UTC (`23 4 * * *`) | Deletes chats **older than 30 days**, unless the visitor shared contact details **and** asked for a follow-up. |

## Review result (2026-12-04): ready to deploy

- **The 30-day purge works and matches the privacy page.** The privacy page says "chats are deleted
  automatically after 30 days, unless you shared your contact details and asked us to follow up." The
  Worker deletes on exactly that rule. Tests cover the boundary (exactly 30 days is kept, a moment
  older is deleted), a chat with contact details but no follow-up request (deleted), and a follow-up
  lead (kept). A test also fails if the privacy wording and the code ever disagree.
- It uses the **same database** as the live chat (`gleyde-chat`, binding `CHAT_DB`). The tables and
  columns it needs (`emailed_at`, `follow_up`) are in `migrations/0001_chat.sql`, which production
  already uses. **There's no new migration.**
- Visitor text in emails is HTML-escaped. Subjects can't contain line breaks. The API key lives only
  in Worker secrets.
- **Changed tonight:** a failed send now logs one JSON line with the cause and fix, the same as the
  contact form. Keys and addresses are masked, and transcripts are never logged.
- `npx wrangler deploy --dry-run` builds it cleanly (8 KB).
- Follow-up chats are kept with no time limit ("until we have finished helping you"). Consider
  deleting them by hand once a lead is closed, or ask for a cap, such as one year, plus a matching
  privacy-page change.

## Commands (run on your computer, from the `gleyde-security` folder)

```bash
cd Cheats/gleyde-security
npx wrangler login                     # if not already signed in

# 0. Optional, read-only: confirm the chat database has its table.
npx wrangler d1 migrations list gleyde-chat --remote

# 1. Deploy the Worker (creates "gleyde-chat-mailer" with its two schedules).
npx wrangler deploy --config workers/chat-mailer/wrangler.toml

# 2. Add its two secrets (paste each value when asked; never put them in a file).
npx wrangler secret put RESEND_API_KEY --config workers/chat-mailer/wrangler.toml
npx wrangler secret put OWNER_EMAIL    --config workers/chat-mailer/wrangler.toml   # e.g. sammy@gleyde.com (comma-separate several)
```

- The sender is `MAIL_FROM = "Gleyde Chat <chat@gleyde.com>"` in `workers/chat-mailer/wrangler.toml`.
  It isn't a secret.
- gleyde.com must be **Verified** in Resend (see CONTACT-FORM-FIX.md step 2), or every send fails
  with a 403 in the log.
- Until step 2 is done, each run logs `"reason":"config"` and sends nothing. That's harmless.

## Check that it works

```bash
npx wrangler tail gleyde-chat-mailer
```

1. Open the chat on gleyde.com and send a message.
2. Wait about 15 to 30 minutes. The tail shows `emailed 1 failed 0`, and the transcript arrives at
   `OWNER_EMAIL`.
3. A line with `"event":"email_send_failed"` has a `hint` saying what to fix.

## Turn it off

```bash
npx wrangler delete --config workers/chat-mailer/wrangler.toml
```

This stops both the emails and the 30-day purge. While it's off, the privacy page's 30-day promise
isn't being kept automatically.
