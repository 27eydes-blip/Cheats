-- Nationwide lead pool (about 1.2M businesses): hand out nearest to LEAD_AUTOFILL.area.home first.
-- miles: distance from home; rank: ring of LEAD_AUTOFILL.ringMiles, then best listing (lower = sooner);
-- h: fingerprint of the business as last sent, so the monthly job only rewrites what changed.
-- The Worker also adds these on first use (ensurePool in src/cc/autofill.js).
ALTER TABLE lead_pool ADD COLUMN miles INTEGER;
ALTER TABLE lead_pool ADD COLUMN rank INTEGER NOT NULL DEFAULT 999999999;
ALTER TABLE lead_pool ADD COLUMN h TEXT;
DROP INDEX IF EXISTS lead_pool_niche;
CREATE INDEX IF NOT EXISTS lead_pool_open ON lead_pool(used_at, niche, rank);
-- businesses waiting per niche, kept up to date by the sync and the top-up (counting 1M rows on every
-- owner page view would cost a million row reads each time)
CREATE TABLE IF NOT EXISTS lead_pool_stats (niche TEXT PRIMARY KEY, waiting INTEGER NOT NULL, updated_at INTEGER NOT NULL);
