-- Where a caller heard about us (Tristan, Dec 21 2026): /team/?src=<tag> on a recruiting link is saved with the
-- sign-up, so recruiting plays can be compared. The Worker also adds this at runtime (src/cc/api.js ensureSchema).
ALTER TABLE users ADD COLUMN signup_source TEXT;
