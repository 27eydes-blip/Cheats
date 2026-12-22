-- Which permissions the info@ Google sign-in gave: calendar events, and (Dec 22 2026) the site's own files
-- in Google Drive for the weekly backup copy. (src/google.js adds the same column at run time.)
CREATE TABLE IF NOT EXISTS google_auth (id INTEGER PRIMARY KEY CHECK (id = 1), email TEXT NOT NULL, token_enc TEXT NOT NULL, connected_by INTEGER, connected_at INTEGER NOT NULL);
ALTER TABLE google_auth ADD COLUMN scopes TEXT;
