-- National Do Not Call Registry check (Dec 22 2026, src/cc/registry.js).
-- dnc.source: NULL = a person asked not to be called (or an owner added the number); 'registry' = found on
--   the national registry, so it can come off when a newer list no longer has it.
-- dnc_registry: one row per area code + prefix (313555), one bit for each of its 10,000 numbers, base64.
-- dnc_registry_areas: which area codes are loaded and when each list was downloaded (good for 31 days).
-- (src/cc/registry.js ensureRegistry makes the same changes at run time, so the site works before this is applied.)
ALTER TABLE dnc ADD COLUMN source TEXT;
CREATE TABLE IF NOT EXISTS dnc_registry (prefix TEXT PRIMARY KEY, bits TEXT NOT NULL, batch TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dnc_registry_areas (area_code TEXT PRIMARY KEY, numbers INTEGER NOT NULL, downloaded_at INTEGER NOT NULL, loaded_at INTEGER NOT NULL, loaded_by INTEGER);
