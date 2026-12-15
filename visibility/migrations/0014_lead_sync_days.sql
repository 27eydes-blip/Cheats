-- How many businesses the leads job added, changed or removed per UTC day, so it stays under
-- LEAD_AUTOFILL.maxPerDay (Cloudflare free plan: 100,000 D1 row writes a day). Also created by the Worker.
CREATE TABLE IF NOT EXISTS lead_sync_days (day TEXT PRIMARY KEY, n INTEGER NOT NULL);
