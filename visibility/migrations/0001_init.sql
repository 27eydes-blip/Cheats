-- Gleyde AI Visibility: public site (Phase 1) and shareable reports (Phase 2).

-- Every audit run. `token` is the unguessable report link (/r/<token>).
CREATE TABLE IF NOT EXISTS audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'public',   -- public | caller
  business_name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT,
  industry TEXT NOT NULL,
  website TEXT NOT NULL,
  final_url TEXT,
  gbp_url TEXT,
  score INTEGER,                           -- null when too few checks could run
  result_json TEXT NOT NULL,
  lead_id INTEGER,                         -- pipeline lead this audit belongs to, if any
  run_by INTEGER,                          -- users.id when run from the Command Center
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS audits_lead ON audits(lead_id);
CREATE INDEX IF NOT EXISTS audits_created ON audits(created_at);

-- Lead pipeline. Website visitors who tick the consent box land here as status "New" (source website);
-- callers' CSV imports land here too (source import).
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'import',   -- import | website | manual
  business TEXT NOT NULL,
  owner TEXT,
  phone TEXT,
  phone_norm TEXT,
  email TEXT,
  website TEXT,
  city TEXT,
  state TEXT,
  timezone TEXT,
  industry TEXT,
  status TEXT NOT NULL DEFAULT 'New',
  assigned_to INTEGER,
  callback_at INTEGER,
  last_called_at INTEGER,
  call_count INTEGER NOT NULL DEFAULT 0,
  locked_by INTEGER,
  locked_until INTEGER,
  audit_token TEXT,
  consent_at INTEGER                        -- when a website visitor agreed to be contacted
);
CREATE INDEX IF NOT EXISTS leads_status ON leads(status);
CREATE INDEX IF NOT EXISTS leads_phone ON leads(phone_norm);
CREATE INDEX IF NOT EXISTS leads_callback ON leads(callback_at);

CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  business TEXT,
  website TEXT,
  message TEXT NOT NULL,
  emailed INTEGER NOT NULL DEFAULT 0,
  handled INTEGER NOT NULL DEFAULT 0
);

-- Fixed-window rate limit counters. k = purpose + hashed IP (never the raw IP).
CREATE TABLE IF NOT EXISTS rate_limits (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  reset INTEGER NOT NULL
);
