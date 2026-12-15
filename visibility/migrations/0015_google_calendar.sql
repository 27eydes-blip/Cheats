-- Google Calendar: each booked meeting gets its own Google event + Meet link on the info@ calendar (src/google.js).
-- The Worker also creates these at runtime (ensureGoogleSchema), so this file only keeps a fresh database in step.
CREATE TABLE IF NOT EXISTS google_auth (id INTEGER PRIMARY KEY CHECK (id = 1), email TEXT NOT NULL, token_enc TEXT NOT NULL, connected_by INTEGER, connected_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS google_states (state TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
ALTER TABLE meetings ADD COLUMN google_event_id TEXT;
