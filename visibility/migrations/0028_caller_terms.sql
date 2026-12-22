-- Caller terms and the first-week rule (Dec 21 2026).
-- terms_version / terms_at: which version of the caller terms (CALLER_TERMS in src/config.js) this person
--   agreed to, and when. Empty for someone who has not agreed yet: they are asked at their next sign-in.
-- approved_at: when an owner approved the account. The first-week rule counts from here.
-- nudged_at: when an owner last sent this caller the "make your first calls" reminder.
-- (src/cc/api.js ensureSchema adds the same columns at run time, so the site works before this is applied.)
ALTER TABLE users ADD COLUMN terms_version TEXT;
ALTER TABLE users ADD COLUMN terms_at INTEGER;
ALTER TABLE users ADD COLUMN approved_at INTEGER;
ALTER TABLE users ADD COLUMN nudged_at INTEGER;
