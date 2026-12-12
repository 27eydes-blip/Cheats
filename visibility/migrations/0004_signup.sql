-- "Create account" on the Command Center sign-in page.
-- Founders (BRAND.presenterEmails) confirm their address by email and become admins; everyone else
-- becomes an inactive caller until an admin activates them on the Team page.
-- CREATE TABLE IF NOT EXISTS so the Worker can also create it on first use (see ensureSchema).
CREATE TABLE IF NOT EXISTS signup_tokens (
  token_hash TEXT PRIMARY KEY,             -- sha256 of the emailed token; the raw token is never stored
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  expires INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
