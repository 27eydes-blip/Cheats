-- Phase 3: Gleyde Command Center (private, login required).

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'caller')),
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  daily_goal INTEGER,                      -- null = CALLER_GOALS.dailyCalls
  payout_key TEXT,                         -- 'sam' or 'tristan': which fixed payout share this admin receives
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,             -- sha256 of the cookie value; the raw token is never stored
  user_id INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  conversation INTEGER NOT NULL DEFAULT 0,  -- 1 when the caller spoke with someone
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS calls_user_time ON calls(user_id, created_at);
CREATE INDEX IF NOT EXISTS calls_lead ON calls(lead_id);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  private INTEGER NOT NULL DEFAULT 0,       -- private: visible to the author and admins only
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_lead ON notes(lead_id);

CREATE TABLE IF NOT EXISTS dnc (
  phone_norm TEXT PRIMARY KEY,
  reason TEXT,
  added_by INTEGER,
  created_at INTEGER NOT NULL
);

-- weekly availability of the presenters (admins), in MEETINGS.timezone
CREATE TABLE IF NOT EXISTS availability (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),  -- 0 = Sunday
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS availability_user ON availability(user_id);

CREATE TABLE IF NOT EXISTS meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL,
  booked_by INTEGER NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  prospect_name TEXT,
  prospect_email TEXT NOT NULL,
  video_link TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'booked',   -- booked | held | no_show | canceled
  email_sent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS meetings_time ON meetings(starts_at);
CREATE UNIQUE INDEX IF NOT EXISTS meetings_one_per_slot ON meetings(starts_at) WHERE status = 'booked';

-- admin only: closed deals and the payout split computed from config.js at the time of closing
CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL,
  meeting_id INTEGER,
  caller_id INTEGER,
  auditor_id INTEGER,
  package TEXT,
  amount_cents INTEGER NOT NULL,
  closed_at INTEGER NOT NULL,
  created_by INTEGER NOT NULL,
  note TEXT
);

CREATE TABLE IF NOT EXISTS payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deal_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  user_id INTEGER,
  label TEXT NOT NULL,
  pct REAL NOT NULL,
  amount_cents INTEGER NOT NULL,
  paid_at INTEGER
);
CREATE INDEX IF NOT EXISTS payouts_deal ON payouts(deal_id);
