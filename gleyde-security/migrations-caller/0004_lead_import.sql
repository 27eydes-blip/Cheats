-- Lead import from the prospect lists (Financial / Real estate / Healthcare).
-- Additive only: new nullable columns plus one flag with a default, and two indexes.
-- Apply BEFORE deploying code that reads these columns (see docs/LEAD-IMPORT.md).

-- Which list the lead came from: financial | realestate | healthcare.
ALTER TABLE leads ADD COLUMN list_name TEXT;
-- The niche as written in the list (e.g. "Mortgage Broker", "Dentist").
ALTER TABLE leads ADD COLUMN niche TEXT;
-- Street address as listed (used for dedupe and shown to the caller).
ALTER TABLE leads ADD COLUMN address TEXT;
-- Business email as listed, if any.
ALTER TABLE leads ADD COLUMN email TEXT;
-- The city tab the lead came from and its distance in miles, so callers work the nearest first.
ALTER TABLE leads ADD COLUMN city TEXT;
ALTER TABLE leads ADD COLUMN distance_mi INTEGER;
-- "What I saw on the site" from the list: a note for the caller (cleaned and redacted on import).
ALTER TABLE leads ADD COLUMN site_note TEXT;
-- NULL = normal lead. 'large_firm' = likely not a fit; 'review' = held for an admin to check.
-- Flagged leads are kept but never put in a caller's queue.
ALTER TABLE leads ADD COLUMN fit TEXT;
-- 1 = imported and never called yet. Cleared by the first logged call.
ALTER TABLE leads ADD COLUMN fresh INTEGER NOT NULL DEFAULT 0;
-- Which import added the lead (e.g. "import-20261207-1530"), for the audit trail.
ALTER TABLE leads ADD COLUMN import_id TEXT;

CREATE INDEX IF NOT EXISTS idx_leads_city ON leads(city) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_fresh ON leads(caller_id, fresh, distance_mi) WHERE archived_at IS NULL;
