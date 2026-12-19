-- Owners' Tax page (/tax): the tax profile, W-9s on file, tax payments made, deadlines ticked off.
-- The Worker also creates these at runtime (ensureTaxSchema in src/cc/tax.js).
-- Never store a full Social Security number or taxpayer id: only the last 4 digits.
CREATE TABLE IF NOT EXISTS tax_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,      -- JSON
  updated_by INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tax_w9 (
  user_id INTEGER PRIMARY KEY,
  received_at INTEGER NOT NULL,
  entity_type TEXT,
  tin_last4 TEXT,           -- last 4 digits only
  kept_at TEXT,             -- where the W-9 file is stored (a folder name, never the file)
  created_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tax_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL,     -- whose tax it is (a name)
  tax_year INTEGER NOT NULL,
  quarter INTEGER,          -- 1-4 for estimated tax, NULL for a year-end payment
  kind TEXT NOT NULL,       -- federal | michigan | city
  amount_cents INTEGER NOT NULL,
  paid_at INTEGER NOT NULL,
  confirmation TEXT,
  from_business INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tax_payments_year ON tax_payments (tax_year);
CREATE TABLE IF NOT EXISTS tax_deadlines_done (
  key TEXT PRIMARY KEY,     -- deadline id, e.g. 2027-1099nec
  done_at INTEGER NOT NULL,
  done_by INTEGER,
  note TEXT
);
