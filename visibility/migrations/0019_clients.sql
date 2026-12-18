-- Client toolkit (owners only, /team > Clients; src/cc/clients.js). The free version: paying clients,
-- AI answers pasted in by an owner and scored by the server, site checks, a listings checklist,
-- review request emails and a monthly report. CREATE TABLE IF NOT EXISTS so the Worker can also
-- create the tables on first use (src/cc/clients.js ensureClientSchema).
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business TEXT NOT NULL,
  website TEXT,
  city TEXT,
  state TEXT,
  niche TEXT,
  address TEXT,
  phone TEXT,
  hours TEXT,
  contact_name TEXT,
  contact_email TEXT,
  review_url TEXT,
  competitors TEXT NOT NULL DEFAULT '[]',
  questions TEXT NOT NULL DEFAULT '[]',
  apps TEXT NOT NULL DEFAULT '[]',
  listings TEXT NOT NULL DEFAULT '{}',
  baseline_token TEXT,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- one pasted answer per client, month (YYYY-MM, Eastern), AI app and question number
CREATE TABLE IF NOT EXISTS client_answers (
  client_id INTEGER NOT NULL,
  month TEXT NOT NULL,
  app TEXT NOT NULL,
  qi INTEGER NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  named INTEGER NOT NULL,
  rivals TEXT NOT NULL DEFAULT '[]',
  user_id INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (client_id, month, app, qi)
);
-- site checks run for a client (the report itself is in audits)
CREATE TABLE IF NOT EXISTS client_audits (
  client_id INTEGER NOT NULL,
  token TEXT NOT NULL,
  score INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (client_id, token)
);
-- the client's own customers, for review request emails. token: the unsubscribe link.
CREATE TABLE IF NOT EXISTS client_customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  name TEXT,
  email TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  added_at INTEGER NOT NULL,
  requested_at INTEGER,
  unsubscribed_at INTEGER,
  UNIQUE (client_id, email)
);
CREATE INDEX IF NOT EXISTS client_customers_requested ON client_customers (requested_at);
-- the monthly report link for each client and month, and when it was emailed
CREATE TABLE IF NOT EXISTS client_reports (
  client_id INTEGER NOT NULL,
  month TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  sent_to TEXT,
  sent_at INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (client_id, month)
);
