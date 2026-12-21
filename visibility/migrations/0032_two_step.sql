-- 2-step sign-in for owners (Dec 21 2026): a code from an authenticator app on top of the password.
-- totp_secret: the key shared with the owner's authenticator app. Empty means 2-step sign-in is off.
-- totp_pending: a key that is being set up and has not been confirmed with a first code yet.
-- totp_last_step: the newest 30-second code that was used, so one code never works twice.
-- totp_on_at: when it was turned on.
-- recovery_codes: one-time codes for a lost phone, stored only as SHA-256 hashes (a JSON list).
-- None of these is ever sent to a browser after setup, and the backup file leaves the secrets out.
-- (src/cc/api.js ensureSchema adds the same columns at run time, so the site works before this is applied.)
ALTER TABLE users ADD COLUMN totp_secret TEXT;
ALTER TABLE users ADD COLUMN totp_pending TEXT;
ALTER TABLE users ADD COLUMN totp_last_step INTEGER;
ALTER TABLE users ADD COLUMN totp_on_at INTEGER;
ALTER TABLE users ADD COLUMN recovery_codes TEXT;
