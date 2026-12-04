-- Caller dashboard (Cloudflare D1, database "gleyde-caller", binding CALLER_DB).
-- Kept in its own database so sales data never mixes with the public chat logs.
-- Times are unix milliseconds (UTC). Phone numbers are stored normalized (+1XXXXXXXXXX).
-- No passwords, keys or client credentials are ever stored; notes are redacted on write.

-- Who may use the dashboard. Cloudflare Access is the first gate (email allowlist);
-- this table is the second. Admins come from the CALLER_ADMIN_EMAILS setting, not from here.
CREATE TABLE IF NOT EXISTS callers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL UNIQUE,          -- lowercase
  first_name  TEXT NOT NULL,                 -- the only name shown to teammates
  active      INTEGER NOT NULL DEFAULT 1,    -- 0 = removed by an admin
  created_at  INTEGER NOT NULL,
  removed_at  INTEGER
);

CREATE TABLE IF NOT EXISTS leads (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  caller_id     INTEGER NOT NULL REFERENCES callers(id),
  business      TEXT NOT NULL,
  contact_name  TEXT,
  phone         TEXT NOT NULL,               -- normalized, unique among live leads (dedupe)
  website       TEXT,                        -- bare hostname
  industry      TEXT,
  grade         TEXT CHECK (grade IS NULL OR grade IN ('A','B','C','D','F')),
  outcome       TEXT NOT NULL CHECK (outcome IN ('no_answer','not_interested','interested','check_run','audit_booked','do_not_call')),
  notes         TEXT,                        -- redacted before it is written
  next_step     TEXT,
  follow_up_on  TEXT,                        -- YYYY-MM-DD in the team's time zone
  follow_up_at  TEXT,                        -- optional HH:MM
  priority      INTEGER NOT NULL DEFAULT 2 CHECK (priority IN (1,2,3)), -- 1 high, 2 normal, 3 low
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  archived_at   INTEGER                      -- set by the retention sweep; hidden from callers
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_phone_live ON leads(phone) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_caller ON leads(caller_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_leads_followup ON leads(caller_id, follow_up_on);

-- One row per logged call (the "calls" and "conversations" counters).
CREATE TABLE IF NOT EXISTS calls (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  caller_id    INTEGER NOT NULL REFERENCES callers(id),
  lead_id      INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  outcome      TEXT NOT NULL,
  industry     TEXT,                         -- copied so the shared wins feed never needs the lead
  duration_sec INTEGER,
  day          TEXT NOT NULL,                -- YYYY-MM-DD in the team's time zone
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calls_day ON calls(day, caller_id);
CREATE INDEX IF NOT EXISTS idx_calls_caller ON calls(caller_id, day);

-- Shared and permanent: there is deliberately no way to remove a number in the app.
CREATE TABLE IF NOT EXISTS dnc (
  phone      TEXT PRIMARY KEY,
  added_by   INTEGER REFERENCES callers(id),
  added_at   INTEGER NOT NULL
);

-- Every Security Check run from the dashboard, with the owner's permission on record.
CREATE TABLE IF NOT EXISTS checks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  caller_id     INTEGER NOT NULL REFERENCES callers(id),
  lead_id       INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  domain        TEXT NOT NULL,
  consent_by    INTEGER NOT NULL REFERENCES callers(id), -- who ticked "the owner said yes"
  consent_at    INTEGER NOT NULL,                        -- when (server time)
  grade         TEXT,
  score         INTEGER,
  result_json   TEXT,                                    -- grade, headline and top findings only
  day           TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checks_domain ON checks(domain, created_at);
CREATE INDEX IF NOT EXISTS idx_checks_caller ON checks(caller_id, day);

-- Admin actions (exports, caller changes, lead deletion, settings) and note deletions.
CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          INTEGER NOT NULL,
  actor_email TEXT NOT NULL,
  action      TEXT NOT NULL,
  target      TEXT,
  detail      TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT OR IGNORE INTO settings (key, value) VALUES ('retention_months', '12'), ('daily_goal', '10');

-- Exact per-caller rate-limit counters (D1 is a single writer, so increments don't race).
CREATE TABLE IF NOT EXISTS rate_limits (
  key        TEXT PRIMARY KEY,
  count      INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
