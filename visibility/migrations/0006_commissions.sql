-- Caller commission (Tristan, Dec 2026): by default 25% of the setup fee plus 25% of each of the
-- client's first 3 monthly payments. Owners can set different rates for one caller.
-- Also created by the Worker on first use (ensureCommissionSchema in src/cc/commission.js).
CREATE TABLE IF NOT EXISTS caller_commission (
  user_id INTEGER PRIMARY KEY,
  setup_pct REAL NOT NULL,
  monthly_pct REAL NOT NULL,
  months INTEGER NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL
);
-- what the client agreed to pay on a deal
CREATE TABLE IF NOT EXISTS deal_terms (
  deal_id INTEGER PRIMARY KEY,
  setup_cents INTEGER NOT NULL,
  monthly_cents INTEGER NOT NULL
);
-- one row per commission payment: month 0 = setup fee, 1..n = monthly payments.
-- client_paid_at: the client's matching payment came in (Stripe can set this later); then it is owed.
CREATE TABLE IF NOT EXISTS commissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deal_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  month INTEGER NOT NULL,
  pct REAL NOT NULL,
  base_cents INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL,
  client_paid_at INTEGER,
  paid_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS commissions_user ON commissions(user_id);
CREATE INDEX IF NOT EXISTS commissions_deal ON commissions(deal_id);
