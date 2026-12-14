-- Stripe payments: one payment link per closed deal, the paid invoices, and the events already handled.
-- Paid invoices mark the matching caller commission rows as owed (commissions.client_paid_at).
-- The Worker also creates these at runtime (ensureStripeSchema in src/stripe.js).
CREATE TABLE IF NOT EXISTS deal_payments (deal_id INTEGER PRIMARY KEY, link_id TEXT NOT NULL, url TEXT NOT NULL, subscription_id TEXT, customer_email TEXT, created_by INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS stripe_invoices (invoice_id TEXT PRIMARY KEY, deal_id INTEGER NOT NULL, months TEXT NOT NULL, amount_cents INTEGER NOT NULL, paid_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, type TEXT NOT NULL, created_at INTEGER NOT NULL);
