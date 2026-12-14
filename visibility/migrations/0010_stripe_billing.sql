-- "Start billing": new payment links charge only the setup fee at checkout; the monthly subscription waits
-- until an owner presses Start billing on Payouts. Old links keep billing = 'auto' (setup + month 1 at checkout).
-- The Worker also adds these columns at runtime (ensureStripeSchema in src/stripe.js).
ALTER TABLE deal_payments ADD COLUMN billing TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE deal_payments ADD COLUMN billing_started_at INTEGER;
ALTER TABLE deal_payments ADD COLUMN billing_started_by INTEGER;
