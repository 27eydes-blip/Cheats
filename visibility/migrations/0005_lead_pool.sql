-- Automatic leads: businesses pulled from open map data (Overture Maps) wait here, by niche,
-- until the daily top-up moves some of them into a caller's leads. See LEAD_AUTOFILL in src/config.js.
-- Also created by the Worker on first use (ensureSchema in src/cc/api.js).
CREATE TABLE IF NOT EXISTS lead_pool (
  ext_id TEXT PRIMARY KEY,                 -- the source's id for the business (Overture place id)
  source TEXT NOT NULL,                    -- 'overture'
  niche TEXT NOT NULL,                     -- a LEAD_AUTOFILL niche name
  category TEXT,
  business TEXT NOT NULL,
  phone_norm TEXT NOT NULL,
  website TEXT,
  city TEXT,
  state TEXT,
  confidence REAL,
  seen_at INTEGER NOT NULL,                -- last sync that still listed it
  used_at INTEGER,                         -- when it became a lead (never offered twice)
  lead_id INTEGER
);
CREATE INDEX IF NOT EXISTS lead_pool_niche ON lead_pool(niche, used_at);
CREATE INDEX IF NOT EXISTS lead_pool_phone ON lead_pool(phone_norm);
