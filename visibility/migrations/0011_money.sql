-- Owners' Money tab: business expenses the owners enter by hand (one-time or every month), and
-- cancelled Stripe subscriptions (so monthly revenue stops counting them).
-- The Worker also creates these at runtime (src/cc/money.js and src/stripe.js).
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  monthly INTEGER NOT NULL DEFAULT 0, -- 1 = charged every month from spent_at until ended_at
  spent_at INTEGER NOT NULL,          -- one-time: the day it was paid; monthly: the first charge
  ended_at INTEGER,                   -- monthly only: no charges after this
  created_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS expenses_spent ON expenses (spent_at);
ALTER TABLE deal_payments ADD COLUMN canceled_at INTEGER;
