-- The person the caller spoke with: their role (owner, manager, front desk...). Name and email use
-- the existing leads.owner and leads.email columns. Also added by the Worker on first use
-- (ensureSchema in src/cc/api.js), since production D1 does not auto-apply migrations.
ALTER TABLE leads ADD COLUMN contact_role TEXT;
