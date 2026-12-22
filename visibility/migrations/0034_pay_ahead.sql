-- Paying ahead (Tristan, Dec 22 2026): from February 1, 2027 a client can pay 3 or 12 months at a time for
-- 10% off (PAY_AHEAD in config.js). deal_terms.monthly_cents is the price of one month AFTER the discount;
-- pay_months is how many months each Stripe charge covers (1 = every month).
-- (src/cc/commission.js adds the same column at run time.)
ALTER TABLE deal_terms ADD COLUMN pay_months INTEGER NOT NULL DEFAULT 1;
