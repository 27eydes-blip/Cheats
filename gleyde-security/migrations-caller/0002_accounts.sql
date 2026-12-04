-- Caller dashboard: personal accounts, practice mode, team feed, levels and earnings.
-- Sign-in is still Cloudflare Access only. Nothing here stores a password, a call
-- recording, a transcript or a practice conversation.

-- Profile (set by the caller) and session details (set by the server).
ALTER TABLE callers ADD COLUMN display_name TEXT;      -- the first name teammates see; NULL = first_name
ALTER TABLE callers ADD COLUMN bio TEXT;               -- one short line, redacted on write
ALTER TABLE callers ADD COLUMN daily_goal INTEGER;     -- personal goal; NULL = team goal; kept within admin limits
ALTER TABLE callers ADD COLUMN work_start TEXT;        -- HH:MM, team time zone
ALTER TABLE callers ADD COLUMN work_end TEXT;          -- HH:MM
ALTER TABLE callers ADD COLUMN signin_at INTEGER;      -- when the current Access session began (token iat)
ALTER TABLE callers ADD COLUMN prev_signin_at INTEGER; -- the sign-in before that, shown so callers can spot surprises

-- Follow-through: when a call is logged on a lead that had a follow-up date, record that
-- date, so "follow-ups completed on time" can be counted without guessing.
ALTER TABLE calls ADD COLUMN followup_due TEXT;        -- YYYY-MM-DD the follow-up was due, else NULL
CREATE INDEX IF NOT EXISTS idx_calls_lead ON calls(lead_id, created_at);

-- Practice mode: ONLY the scores and a short, redacted summary. Never the conversation.
CREATE TABLE IF NOT EXISTS practice_scores (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  caller_id   INTEGER NOT NULL REFERENCES callers(id),
  scenario    TEXT NOT NULL,
  opening     INTEGER NOT NULL CHECK (opening BETWEEN 0 AND 10),
  permission  INTEGER NOT NULL CHECK (permission BETWEEN 0 AND 10),
  honesty     INTEGER NOT NULL CHECK (honesty BETWEEN 0 AND 10),
  objections  INTEGER NOT NULL CHECK (objections BETWEEN 0 AND 10),
  next_step   INTEGER NOT NULL CHECK (next_step BETWEEN 0 AND 10),
  overall     INTEGER NOT NULL CHECK (overall BETWEEN 0 AND 100),
  summary     TEXT,                                -- at most 300 characters
  day         TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_practice_caller ON practice_scores(caller_id, created_at);

-- Spending caps for practice mode: one counter per caller per day and one for the whole
-- team per month. Each counts model requests and is checked BEFORE the request is made.
CREATE TABLE IF NOT EXISTS ai_usage (
  key    TEXT PRIMARY KEY,   -- "day:<YYYY-MM-DD>:<caller id>" or "month:<YYYY-MM>"
  count  INTEGER NOT NULL
);

-- Team feed shout-outs (first names only are ever shown).
CREATE TABLE IF NOT EXISTS shoutouts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id     INTEGER NOT NULL REFERENCES callers(id),
  to_id       INTEGER REFERENCES callers(id),
  message     TEXT NOT NULL,                       -- at most 140 characters, redacted
  created_at  INTEGER NOT NULL,
  removed_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_shoutouts_at ON shoutouts(created_at);

-- Complaints an admin records about a caller (from a prospect, for example). They only
-- affect the "clean record" badges; nothing is shown to teammates.
CREATE TABLE IF NOT EXISTS complaints (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  caller_id    INTEGER NOT NULL REFERENCES callers(id),
  note         TEXT,                               -- at most 300 characters, redacted
  recorded_by  TEXT NOT NULL,                      -- admin email
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_complaints_caller ON complaints(caller_id, created_at);

-- Admin limits for personal goals, and the optional per-booking commission (0 = off).
INSERT OR IGNORE INTO settings (key, value) VALUES ('goal_min', '3'), ('goal_max', '50'), ('commission_cents', '0');
