-- Each caller owns one niche (an industry). Leads whose industry matches go to that caller only.
-- Kept in its own table (CREATE TABLE IF NOT EXISTS) so the Worker can also create it on first use
-- if this migration has not been applied to production yet (see ensureSchema in src/cc/api.js).
CREATE TABLE IF NOT EXISTS caller_niches (
  user_id INTEGER PRIMARY KEY,
  niche TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS leads_assigned ON leads(assigned_to);
