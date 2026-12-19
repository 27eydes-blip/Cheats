-- Client toolkit, more free features (src/cc/client-extras.js, src/cc/client-portal.js): speed checks,
-- tasks, content helpers, the monthly automatic re-check, the Gemini free tier count and the client login.
-- CREATE TABLE IF NOT EXISTS so the Worker can also create them on first use (ensureClientSchema).

-- Google PageSpeed results (mobile and desktop) for a client's homepage, as JSON
CREATE TABLE IF NOT EXISTS client_speed (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  mobile TEXT NOT NULL,
  desktop TEXT NOT NULL,
  auto INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS client_speed_client ON client_speed (client_id, created_at);

-- what we have done for a client and what is next; show_client = 1 puts it on the report and the client login
CREATE TABLE IF NOT EXISTS client_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  detail TEXT,
  done_at INTEGER,
  show_client INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS client_tasks_client ON client_tasks (client_id);

-- per-client extras: the FAQ drafts (JSON [{q, a}]) and whether the client login is on
CREATE TABLE IF NOT EXISTS client_extras (
  client_id INTEGER PRIMARY KEY,
  faqs TEXT,
  portal_on INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

-- each automatic monthly re-check (ok = 1 when nothing broke; problems is JSON)
CREATE TABLE IF NOT EXISTS client_rechecks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  score INTEGER,
  problems TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS client_rechecks_client ON client_rechecks (client_id, created_at);

-- Gemini free tier calls per day (Eastern), kept well under Google's free daily limit
CREATE TABLE IF NOT EXISTS client_gemini_usage (
  day TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);

-- client login: one-time sign-in links (15 minutes) and sessions; tokens are stored only as SHA-256 hashes
CREATE TABLE IF NOT EXISTS client_login_links (
  token_hash TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS client_sessions (
  token_hash TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
