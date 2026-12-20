-- Client agreement at Stripe checkout (Tristan, Dec 20 2026): the client ticks "I agree" to the Client
-- Service Agreement before paying. Records which version the link used, when they accepted, and the
-- business legal name they typed. The Worker also adds these at runtime (src/stripe.js).
ALTER TABLE deal_payments ADD COLUMN agreement_version TEXT;
ALTER TABLE deal_payments ADD COLUMN terms_accepted_at INTEGER;
ALTER TABLE deal_payments ADD COLUMN client_legal_name TEXT;
