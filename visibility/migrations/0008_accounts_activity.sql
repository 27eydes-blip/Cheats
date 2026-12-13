-- Deactivated vs waiting-for-approval accounts, forced change of a temporary password,
-- forgot-password links (stored only as SHA-256 hashes) and the owners' activity log.
-- The Worker also creates these at runtime (ensureSchema), since production D1 does not auto-apply migrations.
ALTER TABLE users ADD COLUMN deactivated_at INTEGER;
ALTER TABLE users ADD COLUMN must_change_pw INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS activity_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, target TEXT, detail TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS activity_log_time ON activity_log (created_at);
